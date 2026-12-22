namespace Caps.Workflow.Api.DTOs.Requests;

/// <summary>
/// Why the client disputes the delivery (DELIVERABLE_INCOMPLETE, OBLIGATION_NOT_MET, PROFESSIONAL_JUDGMENT or
/// SERIOUS_BREACH; a late delivery is refunded by the late rule, not disputed) and what went wrong, up to 4000 characters.
/// </summary>
public sealed record OpenDisputeRequest(string? Reason, string? Description);

/// <summary>The admin's decision: the share of the fee returned to the client (0–100) and why.</summary>
public sealed record ResolveDisputeRequest(short RefundPct, string? Note);

/// <summary>Why the admin needs one more decision window (at least 10 characters).</summary>
public sealed record ExtendDisputeRequest(string? Reason);

/// <summary>Why the client suspects the expert of fraud or abuse (20 to 2000 characters).</summary>
public sealed record ReportExpertRequest(string? Reason);

/// <summary>Why the party thinks the outcome is wrong, up to 4000 characters.</summary>
public sealed record RequestOutcomeReviewRequest(string? Reason);

/// <summary>The admin's final decision: another row (ON_TIME, LATE, UPHELD, NO_DELIVERY) or null to keep, and why.</summary>
public sealed record DecideOutcomeReviewRequest(string? Split, string? Note);

/// <summary>The report to close and what staff did about it (at least 10 characters).</summary>
public sealed record CloseExpertReportRequest(Guid ReportId, string? Outcome);
