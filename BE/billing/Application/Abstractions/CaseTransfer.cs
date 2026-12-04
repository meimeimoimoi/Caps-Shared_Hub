namespace Caps.Billing.Application.Abstractions;

/// <summary>One transfer out of a case's escrow (expert payout or client refund) and where it stands.</summary>
public sealed record CaseTransfer(
    Guid ReviewCaseId,
    string PayoutType,
    string Status,
    DateTimeOffset? CompletedAt
);
