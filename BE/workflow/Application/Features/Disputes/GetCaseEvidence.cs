using System.Security.Cryptography;
using System.Text.Json;
using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Attachments;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Features.Disputes;

/// <summary>The case's evidence, for a party or (UserId null) a system admin handling a dispute.</summary>
public sealed record GetCaseEvidenceQuery(Guid? UserId, Guid ReviewCaseId);

/// <summary>
/// Returns the client's original and each delivery side by side. Only an admin also gets the steps, the file
/// openings and a fresh check of the uploaded original against its hash.
/// </summary>
public sealed class GetCaseEvidenceHandler(
    IReviewCaseRepository cases,
    ICaseEvidenceRepository evidence,
    IObjectStorage storage,
    TimeProvider clock
) : IQueryHandler<GetCaseEvidenceQuery, CaseEvidenceResponse>
{
    public async Task<CaseEvidenceResponse> HandleAsync(
        GetCaseEvidenceQuery query,
        CancellationToken ct
    )
    {
        var reviewCase =
            await cases.FindAsync(query.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        var forAdmin = query.UserId is null;
        if (query.UserId is { } userId)
        {
            reviewCase.EnsureFilesOpenableBy(userId, clock.GetUtcNow());
        }
        var versions = new List<CaseVersionResponse>();
        foreach (var version in await evidence.ListVersionsAsync(reviewCase, ct))
        {
            var kind =
                version.Id == reviewCase.SourceVersionId ? "ORIGINAL"
                : versions.Any(x => x.Kind == "DELIVERY") ? "FIXED"
                : "DELIVERY";
            versions.Add(
                ToResponse(
                    kind,
                    version,
                    forAdmin ? await HashMatchesAsync(version, ct) : version.HashMatches()
                )
            );
        }
        var steps = forAdmin ? await evidence.ListStepsAsync(reviewCase.Id, ct) : [];
        var opens = forAdmin ? await evidence.ListFileOpensAsync(reviewCase.Id, ct) : [];
        var drafts = forAdmin ? await evidence.ListDraftSavesAsync(reviewCase.Id, ct) : [];
        return new(
            [.. versions],
            FixRequestResponse.From(reviewCase),
            [
                .. steps
                    .Select(x => new CaseStepResponse(
                        x.FromStatus,
                        x.ToStatus,
                        ActorOf(reviewCase, x.ActorUserId),
                        x.Note,
                        x.CreatedAt
                    ))
                    // Each manual draft save sits in the timeline as its own step
                    .Concat(
                        drafts.Select(at => new CaseStepResponse(
                            null,
                            "EXPERT_DRAFT_SAVED",
                            CaseParticipant.Expert,
                            null,
                            at
                        ))
                    )
                    .OrderBy(x => x.At),
            ],
            [
                .. opens.Select(x => new CaseFileOpenResponse(
                    ActorOf(reviewCase, x.UserId),
                    x.FileName,
                    x.OpenedAt
                )),
            ]
        );
    }

    private static string ActorOf(ReviewCase reviewCase, Guid? userId) =>
        userId is null ? "SYSTEM"
        : userId == reviewCase.RequesterUserId ? CaseParticipant.Client
        : userId == reviewCase.ExpertUserId ? CaseParticipant.Expert
        : "ADMIN";

    // An uploaded original is hashed again from the stored bytes
    private async Task<bool?> HashMatchesAsync(DocumentVersion version, CancellationToken ct)
    {
        if (version.FileUrl is null)
        {
            return version.HashMatches();
        }
        await using var content = await storage.OpenAsync(version.FileUrl, ct);
        var hash = Convert.ToHexStringLower(await SHA256.HashDataAsync(content, ct));
        return hash.Equals(version.ContentHash, StringComparison.OrdinalIgnoreCase);
    }

    private static CaseVersionResponse ToResponse(
        string kind,
        DocumentVersion version,
        bool? hashMatches
    )
    {
        var draft = version.DraftContent();
        using var json = JsonDocument.Parse(version.Content);
        // Only an expert's result carries these; a client's own draft may reuse the names as fields
        string? Text(string name) =>
            version.VersionType == DocumentVersion.ExpertReviewed
            && json.RootElement.TryGetProperty(name, out var value)
            && value.ValueKind == JsonValueKind.String
                ? value.GetString()
                : null;
        return new(
            kind,
            version.CreatedAt,
            version.FileUrl is null ? null : OpenSourceFileHandler.FileNameOf(version.Content),
            draft is null ? null : JsonSerializer.Deserialize<JsonElement>(draft),
            Text("result"),
            Text("summary"),
            Text("cannotVerifyReason"),
            // Results delivered before 2026-12-18 did not keep their citations
            version.VersionType == DocumentVersion.ExpertReviewed
            && json.RootElement.TryGetProperty("citations", out var citations)
            && citations.ValueKind == JsonValueKind.Array
                ? [.. citations.EnumerateArray().Select(x => x.GetString() ?? "")]
                : [],
            version.ContentHash,
            hashMatches
        );
    }
}
