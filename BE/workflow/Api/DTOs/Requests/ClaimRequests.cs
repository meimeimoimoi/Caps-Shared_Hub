namespace Caps.Workflow.Api.DTOs.Requests;

/// <summary>A compensation claim (multipart form); amounts are in VND and at least one is above zero.</summary>
/// <param name="File">The tax authority's document.</param>
public sealed record SubmitClaimRequest(
    IFormFile? File,
    string? Description,
    long FineAmount,
    long LateInterestAmount,
    long FixingCostAmount
);

/// <summary>The expert's answer, up to 4000 characters.</summary>
public sealed record ReplyToClaimRequest(string? Reply);

/// <summary>Whether the papers are enough; a refusal needs a note the client can act on.</summary>
public sealed record CheckClaimRequest(bool Accepted, string? Note);

/// <summary>Who the second expert is and what they say about the fault.</summary>
public sealed record RecordClaimOpinionRequest(string? Opinion);

/// <summary>Whether the parties settled, and what they agreed or why they did not.</summary>
public sealed record CloseClaimRequest(bool Agreed, string? Note);
