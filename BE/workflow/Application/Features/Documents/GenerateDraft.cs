using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Domain.Exceptions;
using Caps.Workflow.Domain.Workspace;
using static Caps.Workflow.Application.Features.Documents.DTOs.DocumentDtos;
using TemplateErrors = Caps.Workflow.Domain.WorkflowErrors;

namespace Caps.Workflow.Application.Features.Documents;

/// <summary>Creates a draft from confirmed inputs and the released template.</summary>
public static class GenerateDraft
{
    private static readonly ConcurrentDictionary<Guid, byte> InFlightDocuments = new();
    private static readonly TimeSpan DuplicateCooldown = TimeSpan.FromSeconds(30);
    private static readonly string[] CitationParts =
    [
        "document_number",
        "article",
        "clause",
        "point",
    ];

    private static readonly JsonWriterOptions CanonicalWriterOptions = new()
    {
        Indented = false,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    /// <summary>Command to generate a new AI draft version for a document.</summary>
    public sealed record GenerateDraftCommand(
        Guid DocumentId,
        Guid UserId,
        Guid? SnapshotId,
        Guid? TemplateVersionId,
        string? Citations
    );

    /// <summary>Handles duplicate protection, optional billing credit hold, AI draft generation, and persistence.</summary>
    public sealed class GenerateDraftHandler(
        IDocumentRepository documentRepository,
        IInputSnapshotRepository inputSnapshotRepository,
        IDocumentVersionRepository documentVersionRepository,
        Abstractions.ITemplateRepository templateRepository,
        IAiDraftingClient aiDraftingClient,
        AiCreditChargeService aiCreditChargeService,
        IUnitOfWork unitOfWork,
        TimeProvider timeProvider
    ) : ICommandHandler<GenerateDraftCommand, DocumentVersionDetailDto>
    {
        public async Task<DocumentVersionDetailDto> HandleAsync(
            GenerateDraftCommand command,
            CancellationToken ct
        )
        {
            var document = await documentRepository.GetByIdAsync(command.DocumentId, ct);
            if (document is null)
            {
                throw WorkflowErrors.DocumentNotFound(command.DocumentId);
            }

            if (document.OwnerUserId != command.UserId)
            {
                throw WorkflowErrors.DocumentAccessDenied();
            }

            var now = timeProvider.GetUtcNow();

            // 1. Resolve snapshot
            InputSnapshot? snapshot;
            if (command.SnapshotId.HasValue)
            {
                snapshot = await inputSnapshotRepository.GetByIdAsync(command.SnapshotId.Value, ct);
                if (snapshot is null || snapshot.DocumentId != document.Id)
                {
                    throw WorkflowErrors.SnapshotNotFound(command.SnapshotId.Value);
                }
            }
            else
            {
                snapshot = await inputSnapshotRepository.GetLatestByDocumentIdAsync(
                    document.Id,
                    ct
                );
                if (snapshot is null)
                {
                    throw WorkflowErrors.SnapshotRequired();
                }
            }

            // 2. Guard against rapid duplicate draft calls on the same document
            var existingVersions = await documentVersionRepository.GetByDocumentIdAsync(
                document.Id,
                ct
            );
            var latestAiDraft = existingVersions.FirstOrDefault(v => v.VersionType == "AI_DRAFT");
            if (
                latestAiDraft is not null
                && latestAiDraft.InputSnapshotId == snapshot.Id
                && now - latestAiDraft.CreatedAt < DuplicateCooldown
            )
            {
                throw WorkflowErrors.DraftCooldownActive();
            }

            if (!InFlightDocuments.TryAdd(document.Id, 0))
            {
                throw WorkflowErrors.DraftInProgress();
            }

            try
            {
                var pinnedVersionId = DocumentSummaryDto.ReadPinnedTemplateVersion(
                    document.Metadata
                );
                if (
                    pinnedVersionId.HasValue
                    && command.TemplateVersionId is { } requestedId
                    && requestedId != pinnedVersionId
                )
                {
                    throw TemplateErrors.TemplateNotFound();
                }
                var resolvedTemplateVersionId = pinnedVersionId ?? command.TemplateVersionId;
                TemplateVersion? templateVersion = null;
                if (resolvedTemplateVersionId is { } versionId)
                {
                    templateVersion = await templateRepository.FindReleasedVersionAsync(
                        versionId,
                        ct
                    );
                    if (
                        templateVersion?.Template.IsActive != true
                        || templateVersion.TemplateId != document.TemplateId
                    )
                    {
                        throw TemplateErrors.TemplateNotFound();
                    }
                }
                else if (document.TemplateId is { } templateId)
                {
                    templateVersion =
                        await templateRepository.FindPublishedAsync(templateId, ct)
                        ?? throw TemplateErrors.TemplateNotFound();
                    resolvedTemplateVersionId = templateVersion.Id;
                }
                var templateSchema = templateVersion?.FieldSchema;
                var fields = templateVersion is null ? null : TemplateFields.Parse(templateSchema);
                var usesAi = fields?.Any(f => f.FillMode == FieldFillMode.AiNarrative) ?? false;
                var snapshotData = snapshot.Data;
                var formIssues = new List<DraftIssue>();
                if (fields is not null)
                {
                    using var input = JsonDocument.Parse(snapshot.Data);
                    var userValues = fields
                        .Where(f =>
                            f.FillMode == FieldFillMode.UserInput
                            && input.RootElement.TryGetProperty(f.Id, out _)
                        )
                        .ToDictionary(f => f.Id, f => input.RootElement.GetProperty(f.Id));
                    using var cleanInput = JsonDocument.Parse(JsonSerializer.Serialize(userValues));
                    var computed = TemplateFields.Compute(fields, cleanInput.RootElement);
                    foreach (var field in fields.Where(f => f.FillMode == FieldFillMode.Computed))
                    {
                        if (computed.TryGetValue(field.Id, out var calculated))
                        {
                            userValues[field.Id] = JsonSerializer.SerializeToElement(calculated);
                            if (
                                TemplateFields.NumberOf(input.RootElement, field.Id)
                                    is { } submitted
                                && submitted != calculated
                            )
                            {
                                formIssues.Add(
                                    new(
                                        DraftIssueCode.FormulaMismatch,
                                        DraftIssueType.NumericalIntegrity,
                                        DraftIssueSeverity.Warning,
                                        $"Giá trị đã nhập cho '{field.Label}' khác kết quả tính theo mẫu. Bản nháp dùng kết quả tính.",
                                        FieldId: field.Id
                                    )
                                );
                            }
                        }
                    }
                    snapshotData = JsonSerializer.Serialize(userValues);
                    // Validate each selected source before reserving credits or contacting the model.
                    var selected = fields.SelectMany(field => field.SourceFields ?? []).ToHashSet();
                    using var prepared = JsonDocument.Parse(snapshotData);
                    foreach (var field in fields.Where(f => selected.Contains(f.Id)))
                    {
                        var number = TemplateFields.NumberOf(prepared.RootElement, field.Id);
                        if (number is null || number < field.Min || number > field.Max)
                        {
                            usesAi = false;
                            formIssues.Add(
                                new(
                                    DraftIssueCode.MissingRequiredSection,
                                    DraftIssueType.TemplateCompleteness,
                                    DraftIssueSeverity.Blocking,
                                    $"Kiểm tra số tiền của ô '{field.Label}' trước khi dùng AI.",
                                    FieldId: field.Id
                                )
                            );
                        }
                    }
                }
                var legal = TemplateLegalMetadata.Read(templateVersion?.LegalMetadata);
                IReadOnlyList<string> expertReasons;
                using (var withComputed = JsonDocument.Parse(snapshotData))
                {
                    expertReasons = TemplateLegalMetadata.FiredTriggers(
                        legal,
                        withComputed.RootElement
                    );
                }
                var templateContext = templateVersion is null
                    ? null
                    : new AiTemplateContext(
                        // Not loaded when the version comes without its template
                        templateVersion.Template?.Name
                            ?? "",
                        templateVersion.Template?.Description,
                        templateVersion.TaxYear,
                        legal.Purpose,
                        legal.Topics,
                        legal.AnchorDocuments
                    );

                // 4. Reserve billing credits (no-op when paid AI is off) before invoking AI service
                var billingNote = $"AI draft for document {document.Id}";
                var reservation = usesAi
                    ? await aiCreditChargeService.ReserveAsync(
                        command.UserId,
                        AiChargeKind.Draft,
                        billingNote,
                        now,
                        ct
                    )
                    : null;

                try
                {
                    // 5. Generate JSON draft content via Python AI service (RAG + unauthorized_numbers check)
                    var request = new AiDraftRequest(
                        document.Id,
                        snapshotData,
                        templateSchema,
                        document.PeriodStart,
                        document.PeriodEnd,
                        templateContext
                    );
                    var draftResponse =
                        fields is not null && usesAi
                            ? await FillNarrativesAsync(request, fields, ct)
                            : null;

                    // 6. Canonicalize JSON before jsonb storage & compute deterministic SHA-256 hash
                    using var filledForm = JsonDocument.Parse(snapshotData);
                    var canonicalContent = CanonicalizeJson(
                        draftResponse?.Content ?? filledForm.RootElement
                    );
                    var hashBytes = SHA256.HashData(Encoding.UTF8.GetBytes(canonicalContent));
                    var contentHash = Convert.ToHexStringLower(hashBytes);

                    var normalizedCitations = fields is null
                        ? NormalizeJsonb(command.Citations)
                        : null;
                    if (
                        normalizedCitations is null
                        && draftResponse is not null
                        && draftResponse.Citations.ValueKind == JsonValueKind.Array
                        && draftResponse.Citations.GetArrayLength() > 0
                    )
                    {
                        normalizedCitations = draftResponse.Citations.GetRawText();
                    }

                    // 7. Evaluate draft grounding and readiness (READY / READY_WITH_WARNINGS / NOT_READY)
                    var aiIssues = (draftResponse?.Issues ?? [])
                        .Select(i => new DraftIssue(
                            i.Code,
                            i.Type,
                            i.Severity,
                            i.Description,
                            i.FieldId,
                            i.CitationId
                        ))
                        .ToList();
                    aiIssues.AddRange(formIssues);
                    // An admin-declared trigger asks for an expert; it warns, the draft stays usable
                    aiIssues.AddRange(
                        expertReasons.Select(reason => new DraftIssue(
                            DraftIssueCode.ExpertReviewRecommended,
                            DraftIssueType.ExpertReview,
                            DraftIssueSeverity.Warning,
                            reason
                        ))
                    );
                    var readiness = DraftReadinessEvaluator.Evaluate(
                        canonicalContent,
                        snapshotData,
                        templateSchema,
                        normalizedCitations,
                        draftResponse?.HasUnauthorizedNumbers ?? false,
                        draftResponse?.UnauthorizedNumbers ?? [],
                        aiIssues,
                        requireCitations: usesAi
                    );
                    var serializedIssues = DraftReadinessEvaluator.SerializeIssues(
                        readiness.Issues
                    );

                    // 8. Resolve next version number & persist atomically with usage/credit settlement
                    var settledAt = timeProvider.GetUtcNow();
                    var nextVersionNo = await documentVersionRepository.GetNextVersionNoAsync(
                        document.Id,
                        ct
                    );

                    var documentVersion = new DocumentVersion
                    {
                        Id = UuidV7.NewGuid(),
                        DocumentId = document.Id,
                        VersionNo = nextVersionNo,
                        VersionType = "AI_DRAFT",
                        InputSnapshotId = snapshot.Id,
                        TemplateVersionId = resolvedTemplateVersionId,
                        Citations = normalizedCitations,
                        DraftAssessment = readiness.Result,
                        DraftIssues = serializedIssues,
                        ReviewCaseId = null,
                        FileUrl = null,
                        Content = canonicalContent,
                        ContentHash = contentHash,
                        IsImmutable = false,
                        CreatedBy = command.UserId,
                        CreatedAt = settledAt,
                    };

                    document.UpdatedAt = settledAt;

                    await using var tx = await unitOfWork.BeginTransactionAsync(ct);
                    if (reservation is not null)
                    {
                        await aiCreditChargeService.RecordCapturedUsageAsync(
                            reservation,
                            command.UserId,
                            conversationId: null,
                            questionId: null,
                            settledAt,
                            ct
                        );
                    }
                    await documentVersionRepository.AddAsync(documentVersion, ct);
                    await unitOfWork.SaveChangesAsync(ct);

                    if (reservation is not null)
                    {
                        await aiCreditChargeService.CaptureHeldCreditAsync(
                            reservation,
                            documentVersion.Id,
                            billingNote,
                            ct
                        );
                    }
                    await tx.CommitAsync(ct);

                    var issueDtos = readiness
                        .Issues.Select(i => new DraftIssueDto(
                            i.Code,
                            i.Type,
                            i.Severity,
                            i.Description,
                            i.FieldId,
                            i.CitationId
                        ))
                        .ToList();

                    return new DocumentVersionDetailDto(
                        documentVersion.Id,
                        documentVersion.DocumentId,
                        documentVersion.VersionNo,
                        documentVersion.VersionType,
                        documentVersion.InputSnapshotId,
                        documentVersion.TemplateVersionId,
                        documentVersion.Citations,
                        documentVersion.DraftAssessment,
                        documentVersion.Content,
                        documentVersion.ContentHash,
                        documentVersion.IsImmutable,
                        documentVersion.CreatedBy,
                        documentVersion.CreatedAt,
                        issueDtos
                    );
                }
                catch
                {
                    if (reservation is not null)
                    {
                        await aiCreditChargeService.ReleaseOnErrorAsync(
                            reservation,
                            "AI draft generation failed"
                        );
                    }
                    throw;
                }
            }
            finally
            {
                InFlightDocuments.TryRemove(document.Id, out _);
            }
        }

        private async Task<AiDraftResponse> FillNarrativesAsync(
            AiDraftRequest request,
            IReadOnlyList<TemplateField> fields,
            CancellationToken ct
        )
        {
            using var snapshot = JsonDocument.Parse(request.SnapshotDataJson);
            var content = snapshot
                .RootElement.EnumerateObject()
                .ToDictionary(p => p.Name, p => p.Value);
            var citations = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
            var numbers = new HashSet<string>(StringComparer.Ordinal);
            var issues = new List<AiDraftIssue>();
            var unauthorized = false;
            foreach (
                var target in fields.Where(field => field.FillMode == FieldFillMode.AiNarrative)
            )
            {
                var approved = fields
                    .Where(field => target.SourceFields?.Contains(field.Id) == true)
                    .ToArray();
                var data = approved
                    .Where(field => snapshot.RootElement.TryGetProperty(field.Id, out _))
                    .ToDictionary(
                        field => field.Id,
                        field => snapshot.RootElement.GetProperty(field.Id)
                    );
                var schema = approved
                    .Select(field => new
                    {
                        id = field.Id,
                        label = field.Label,
                        type = field.Type,
                        fillMode = FieldFillMode.UserInput,
                        required = false,
                        semanticRole = field.SemanticRole,
                    })
                    .Append(
                        new
                        {
                            id = target.Id,
                            label = target.Label,
                            type = target.Type,
                            fillMode = FieldFillMode.AiNarrative,
                            required = target.Required,
                            semanticRole = (string?)null,
                        }
                    );
                var response = await aiDraftingClient.GenerateDraftAsync(
                    request with
                    {
                        SnapshotDataJson = JsonSerializer.Serialize(data),
                        TemplateSchemaJson = JsonSerializer.Serialize(schema),
                    },
                    ct
                );
                if (
                    !response.HasUnauthorizedNumbers
                    && response.UnauthorizedNumbers.Count == 0
                    && response.Content.ValueKind == JsonValueKind.Object
                    && response.Content.TryGetProperty(target.Id, out var text)
                    && text.ValueKind == JsonValueKind.String
                )
                {
                    content[target.Id] = text;
                }
                if (response.Citations.ValueKind == JsonValueKind.Array)
                {
                    foreach (var citation in response.Citations.EnumerateArray())
                        citations.TryAdd(CanonicalizeJson(citation), citation);
                }
                var hasTraceableCitation =
                    response.Citations.ValueKind == JsonValueKind.Array
                    && response
                        .Citations.EnumerateArray()
                        .Any(DraftReadinessEvaluator.IsTraceableCitation);
                if (
                    !hasTraceableCitation
                    && response.Issues?.Any(issue => issue.Type == DraftIssueType.GroundingIssue)
                        != true
                )
                {
                    issues.Add(
                        new(
                            DraftIssueCode.MissingLegalBasis,
                            DraftIssueType.GroundingIssue,
                            DraftIssueSeverity.Blocking,
                            $"Chưa có căn cứ pháp lý truy vết được cho '{target.Label}'.",
                            FieldId: target.Id
                        )
                    );
                }
                numbers.UnionWith(response.UnauthorizedNumbers);
                unauthorized |= response.HasUnauthorizedNumbers;
                issues.AddRange(response.Issues ?? []);
            }
            var legalBasis = string.Join(
                "\n",
                citations
                    .Values.Where(DraftReadinessEvaluator.IsTraceableCitation)
                    .Select(citation =>
                        string.Join(
                            " · ",
                            CitationParts
                                .Select(key =>
                                    citation.TryGetProperty(key, out var value)
                                    && value.ValueKind == JsonValueKind.String
                                        ? value.GetString()
                                        : null
                                )
                                .Where(value => !string.IsNullOrWhiteSpace(value))
                        )
                    )
                    .Where(line => line.Length > 0)
                    .Distinct()
            );
            if (legalBasis.Length > 0)
            {
                foreach (
                    var field in fields.Where(field => field.FillMode == FieldFillMode.LegalBasis)
                )
                {
                    content[field.Id] = JsonSerializer.SerializeToElement(legalBasis);
                }
            }
            return new(
                JsonSerializer.SerializeToElement(content),
                "",
                unauthorized,
                numbers.ToArray(),
                JsonSerializer.SerializeToElement(citations.Values),
                Issues: issues
            );
        }

        private static string CanonicalizeJson(JsonElement element)
        {
            using var buffer = new MemoryStream();
            using (var writer = new Utf8JsonWriter(buffer, CanonicalWriterOptions))
            {
                WriteCanonicalElement(writer, element);
            }

            return Encoding.UTF8.GetString(buffer.ToArray());
        }

        private static void WriteCanonicalElement(Utf8JsonWriter writer, JsonElement element)
        {
            switch (element.ValueKind)
            {
                case JsonValueKind.Object:
                    writer.WriteStartObject();
                    foreach (
                        var prop in element
                            .EnumerateObject()
                            .OrderBy(p => p.Name, StringComparer.Ordinal)
                    )
                    {
                        writer.WritePropertyName(prop.Name);
                        WriteCanonicalElement(writer, prop.Value);
                    }
                    writer.WriteEndObject();
                    break;

                case JsonValueKind.Array:
                    writer.WriteStartArray();
                    foreach (var item in element.EnumerateArray())
                    {
                        WriteCanonicalElement(writer, item);
                    }
                    writer.WriteEndArray();
                    break;

                default:
                    element.WriteTo(writer);
                    break;
            }
        }

        private static string? NormalizeJsonb(string? raw)
        {
            if (string.IsNullOrWhiteSpace(raw))
            {
                return null;
            }

            var trimmed = raw.Trim();
            try
            {
                using var _ = JsonDocument.Parse(trimmed);
                return trimmed;
            }
            catch (JsonException)
            {
                return JsonSerializer.Serialize(trimmed);
            }
        }
    }
}
