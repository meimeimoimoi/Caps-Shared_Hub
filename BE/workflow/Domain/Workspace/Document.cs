using System.Security.Cryptography;
using System.Text.Json;
using Caps.Common.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Domain.Workspace;

/// <summary>A user's document (e.g. a tax explanation) for a period, built from a template or uploaded.</summary>
public sealed class Document
{
    public Guid Id { get; set; } = UuidV7.NewGuid();
    public Guid OwnerUserId { get; set; }
    public string Source { get; set; } = "TEMPLATE";
    public Guid? TemplateId { get; set; }
    public Template? Template { get; set; }
    public string Title { get; set; } = default!;
    public DateOnly PeriodStart { get; set; }
    public DateOnly PeriodEnd { get; set; }

    /// <summary>Box [02]/[03] of the return: 0 the first filing, N the Nth supplement; null when the form has no such boxes.</summary>
    public int? SupplementNo { get; set; }

    /// <summary>The year the period starts in: decree 141/2026, art. 4.3 has tax year 2025 end after 01/01/2026.</summary>
    public int TaxYear => PeriodStart.Year;
    public string Status { get; set; } = "DRAFT";
    public Guid? VerifiedVersionId { get; set; }
    public string Metadata { get; set; } = "{}"; // jsonb
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;

    public ICollection<InputSnapshot> InputSnapshots { get; set; } = [];
    public ICollection<DocumentVersion> Versions { get; set; } = [];

    public const string ExternalFile = "EXTERNAL_FILE";

    /// <summary>The longest an annual accounting period may be (law 56/2024, art. 2.4).</summary>
    public const int MaxPeriodMonths = 15;

    /// <summary>A file sent along with a booking; it is not a document to review, so lists leave it out.</summary>
    public const string SupportingFile = "SUPPORTING_FILE";
    public const string Draft = "DRAFT";
    public const string InReview = "IN_REVIEW";
    public const string Verified = "VERIFIED";

    /// <summary>
    /// A document the client brings as a file: version 1 holds it. The file is checked by its bytes (same rules as
    /// review case attachments) and stays editable until a paid review case locks it.
    /// </summary>
    public static Document Upload(
        Guid ownerUserId,
        string title,
        DateOnly periodStart,
        DateOnly periodEnd,
        string? fileName,
        byte[] content,
        DateTimeOffset now,
        string? parsedContent = null,
        Guid? templateId = null,
        bool supporting = false
    )
    {
        EnsurePeriod(periodStart, periodEnd);
        // ponytail: reuses the attachment checks and error codes (ATTACHMENT_*); give document their own if the FE needs to tell them apart
        var contentType = ReviewAttachment.DetectType(content, allowExcel: supporting);
        var name = ReviewAttachment.NameOf(fileName);
        var draftContent = ParseDraftContent(parsedContent);
        var document = new Document
        {
            OwnerUserId = ownerUserId,
            Source = supporting ? SupportingFile : ExternalFile,
            TemplateId = templateId,
            Title = title,
            PeriodStart = periodStart,
            PeriodEnd = periodEnd,
            CreatedAt = now,
            UpdatedAt = now,
        };
        var versionContent = draftContent is { } draft
            ? JsonSerializer.Serialize(
                new
                {
                    fileName = name,
                    contentType,
                    sizeBytes = content.Length,
                    draftContent = draft,
                }
            )
            : JsonSerializer.Serialize(
                new
                {
                    fileName = name,
                    contentType,
                    sizeBytes = content.Length,
                }
            );
        var version = new DocumentVersion
        {
            DocumentId = document.Id,
            VersionNo = 1,
            VersionType = ExternalFile,
            Content = versionContent,
            ContentHash = Convert.ToHexStringLower(SHA256.HashData(content)),
            CreatedBy = ownerUserId,
            CreatedAt = now,
        };
        version.FileUrl = $"documents/{document.Id}/{version.Id}";
        document.Versions.Add(version);
        return document;
    }

    private static JsonElement? ParseDraftContent(string? parsedContent)
    {
        if (string.IsNullOrWhiteSpace(parsedContent))
        {
            return null;
        }
        try
        {
            using var json = JsonDocument.Parse(parsedContent);
            if (json.RootElement.ValueKind != JsonValueKind.Object)
            {
                throw Exceptions.WorkflowErrors.DocumentInvalidJson("parsedContent");
            }
            return StripNullBytes(json.RootElement);
        }
        catch (JsonException)
        {
            throw Exceptions.WorkflowErrors.DocumentInvalidJson("parsedContent");
        }
    }

    // PostgreSQL jsonb rejects \u0000 (22P05: unsupported Unicode escape sequence), which PDF text layers often emit
    private static JsonElement StripNullBytes(JsonElement element)
    {
        using var buffer = new MemoryStream();
        using (var writer = new Utf8JsonWriter(buffer))
        {
            WriteSanitized(writer, element);
        }
        using var clean = JsonDocument.Parse(buffer.GetBuffer().AsMemory(0, (int)buffer.Length));
        return clean.RootElement.Clone();
    }

    private static void WriteSanitized(Utf8JsonWriter writer, JsonElement element)
    {
        switch (element.ValueKind)
        {
            case JsonValueKind.Object:
                writer.WriteStartObject();
                foreach (var prop in element.EnumerateObject())
                {
                    writer.WritePropertyName(prop.Name.Replace("\0", string.Empty));
                    WriteSanitized(writer, prop.Value);
                }
                writer.WriteEndObject();
                break;
            case JsonValueKind.Array:
                writer.WriteStartArray();
                foreach (var item in element.EnumerateArray())
                {
                    WriteSanitized(writer, item);
                }
                writer.WriteEndArray();
                break;
            case JsonValueKind.String:
                writer.WriteStringValue(
                    (element.GetString() ?? string.Empty).Replace("\0", string.Empty)
                );
                break;
            default:
                element.WriteTo(writer);
                break;
        }
    }

    /// <summary>One document is one tax period: a longer one would get several years reviewed for one fee.</summary>
    public static void EnsurePeriod(DateOnly start, DateOnly end)
    {
        if (end < start || end >= start.AddMonths(MaxPeriodMonths))
        {
            throw Exceptions.WorkflowErrors.DocumentInvalidPeriod();
        }
    }

    public const int MaxSupplementNo = 99;

    /// <summary>
    /// What is booked: one calendar year, 01/01 to 31/12 (the MVP books no fiscal or special period), and the first
    /// filing or the Nth supplement when the form asks (circular 89/2026, form 03/TNDN boxes [02]/[03]).
    /// </summary>
    public void DescribeFiling(int? supplementNo, bool asksFiling)
    {
        if (
            PeriodStart != new DateOnly(PeriodStart.Year, 1, 1)
            || PeriodEnd != new DateOnly(PeriodStart.Year, 12, 31)
        )
        {
            throw Exceptions.WorkflowErrors.DocumentInvalidPeriod();
        }
        if (asksFiling != supplementNo.HasValue || supplementNo is < 0 or > MaxSupplementNo)
            throw WorkflowErrors.FilingInvalid();
        SupplementNo = supplementNo;
    }

    /// <summary>
    /// Follows the document's review cases: IN_REVIEW while a paid case runs, otherwise VERIFIED when this case
    /// verified it or the verified version is still the latest, otherwise DRAFT.
    /// </summary>
    public void SyncReview(
        bool paidCaseOpen,
        Guid? verifiedVersionId,
        bool verifiedIsLatest,
        DateTimeOffset now
    )
    {
        if (verifiedVersionId is { } id)
        {
            VerifiedVersionId = id;
        }
        Status =
            paidCaseOpen ? InReview
            : verifiedVersionId is not null || verifiedIsLatest ? Verified
            : Draft;
        UpdatedAt = now;
    }

    /// <summary>A supporting file sent with a booking is kept as it is, so it can no longer be deleted.</summary>
    public void LockForBooking(DateTimeOffset now)
    {
        Status = InReview;
        UpdatedAt = now;
    }

    /// <summary>
    /// Only the owner may delete a document, and only one no review case was ever requested on: the case keeps
    /// pointing at its source (deleting would cascade into the case), so a closed case blocks it too.
    /// </summary>
    public void EnsureDeletableBy(Guid userId, bool hasReviewCase)
    {
        if (OwnerUserId != userId)
        {
            throw Exceptions.WorkflowErrors.DocumentAccessDenied();
        }
        if (Status is InReview or Verified || hasReviewCase)
        {
            throw Exceptions.WorkflowErrors.DocumentInUse();
        }
    }

    /// <summary>A client version added after verification starts a new draft; the verified version stays recorded.</summary>
    public void StartNewDraft(DateTimeOffset now)
    {
        if (Status != Verified)
        {
            return;
        }
        Status = Draft;
        UpdatedAt = now;
    }
}
