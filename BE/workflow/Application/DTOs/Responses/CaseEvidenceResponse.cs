using System.Text.Json;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.DTOs.Responses;

/// <summary>What a dispute is decided on: the locked versions, and for a system admin the steps and file openings.</summary>
/// <param name="Versions">The client's original, then each delivery; never edited after they were sent.</param>
/// <param name="Steps">Every status change, oldest first; empty for the parties.</param>
/// <param name="FileOpens">Who opened which file, newest first; empty for the parties.</param>
public sealed record CaseEvidenceResponse(
    CaseVersionResponse[] Versions,
    FixRequestResponse? Fix,
    CaseStepResponse[] Steps,
    CaseFileOpenResponse[] FileOpens
);

/// <summary>One locked version of the case's document.</summary>
/// <param name="Kind">ORIGINAL (the client's), DELIVERY (the expert's first result) or FIXED (after the fix request).</param>
/// <param name="FileName">The client's uploaded file; null for a version written in the app.</param>
/// <param name="Content">The draft's fields; null when the version has none.</param>
/// <param name="HashMatches">True when the stored bytes still match the hash taken when sent; null when that cannot be checked.</param>
public sealed record CaseVersionResponse(
    string Kind,
    DateTimeOffset CreatedAt,
    string? FileName,
    JsonElement? Content,
    string? Result,
    string? Summary,
    string? CannotVerifyReason,
    string[] Citations,
    string ContentHash,
    bool? HashMatches
);

/// <summary>The client's one fix request: the listed errors with the expert's answers once given.</summary>
public sealed record FixRequestResponse(
    FixItem[] Items,
    DateTimeOffset RequestedAt,
    DateTimeOffset DueAt,
    DateTimeOffset? AnsweredAt
)
{
    public static FixRequestResponse? From(ReviewCase c) =>
        c.FixItems is { } items
            ? new(items, c.FixRequestedAt!.Value, c.FixDeadline!.Value, c.FixedAt)
            : null;
}

/// <summary>One status change.</summary>
/// <param name="Actor">CLIENT, EXPERT, ADMIN or SYSTEM.</param>
public sealed record CaseStepResponse(
    string? FromStatus,
    string ToStatus,
    string Actor,
    string? Note,
    DateTimeOffset At
);

/// <summary>A party opened one of the case's files.</summary>
/// <param name="Role">CLIENT or EXPERT.</param>
public sealed record CaseFileOpenResponse(string Role, string FileName, DateTimeOffset OpenedAt);
