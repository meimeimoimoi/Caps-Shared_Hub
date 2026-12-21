using Caps.Billing.Domain;
using Caps.Common.Domain;

namespace Caps.Billing.Application.DTOs.Responses;

/// <summary>One payout or refund transfer, with the bank details copied when it was created.</summary>
public sealed record PayoutResponse(
    string Id,
    string? SettlementId,
    string? ReviewCaseId,
    string PayoutType,
    string RecipientUserId,
    long Amount,
    string? BankName,
    string? AccountLast4,
    string? HolderName,
    string Status,
    int AttemptCount,
    string? LastError,
    string? ProviderRef,
    DateTimeOffset CreatedAt,
    DateTimeOffset? CompletedAt,
    DateTimeOffset TransferableFrom,
    DateTimeOffset? DueAt,
    DateTimeOffset? RemindAt,
    bool AttemptsExhausted,
    string? HoldReason,
    DateTimeOffset? HoldReviewBy,
    long? TransferFee,
    PayoutHistoryResponse[] History,
    bool IsExtra,
    bool UnderReview = false,
    int HoldDaysLeft = PayoutTransaction.MaxHoldReviewDays
)
{
    public static PayoutResponse From(PayoutTransaction x, WorkCalendar calendar) =>
        new(
            x.Id.ToString(),
            x.SettlementId?.ToString(),
            // Loaded with the list; null in a transfer's own response, which the page reloads anyway
            x.ReviewCaseId?.ToString(),
            x.PayoutType,
            x.RecipientUserId.ToString(),
            x.Amount,
            x.SnapBankName,
            x.SnapAccountLast4,
            x.SnapHolderName,
            x.Status,
            x.AttemptCount,
            x.LastError,
            x.ProviderRef,
            x.CreatedAt,
            x.CompletedAt,
            x.TransferableFrom,
            x.DueAt(calendar),
            x.RemindAt(calendar),
            x.AttemptsExhausted,
            x.HoldReason,
            x.HoldReviewBy,
            x.TransferFee,
            [
                .. x
                    .History.OrderBy(h => h.At)
                    .Select(h => new PayoutHistoryResponse(
                        h.Status,
                        h.AttemptNo,
                        h.AccountLast4,
                        h.ActorUserId?.ToString(),
                        h.Note,
                        h.At
                    )),
            ],
            x.IsExtra,
            x.UnderReview,
            x.HoldDaysLeft
        );
}

/// <summary>A page of payouts, newest first.</summary>
public sealed record PayoutPageResponse(PayoutResponse[] Items, int Page, int PageSize, int Total);

/// <summary>One status change of a payout; ActorUserId is null when the system or PayOS made it.</summary>
public sealed record PayoutHistoryResponse(
    string Status,
    int AttemptNo,
    string? AccountLast4,
    string? ActorUserId,
    string? Note,
    DateTimeOffset At
);

/// <summary>
/// A payout as its recipient sees it: no staff notes, provider errors or hold reason, only that it is held.
/// DueAt is when staff must have sent it (2 working days after it became ready); null until a verified account exists.
/// </summary>
public sealed record MyPayoutResponse(
    string Id,
    string? ReviewCaseId,
    long Amount,
    string? BankName,
    string? AccountLast4,
    string Status,
    bool IsHeld,
    bool AttemptsExhausted,
    DateTimeOffset CreatedAt,
    DateTimeOffset TransferableFrom,
    DateTimeOffset? CompletedAt,
    string? BankRef = null,
    DateTimeOffset? DueAt = null,
    bool IsExtra = false
)
{
    public static MyPayoutResponse From(PayoutTransaction x, WorkCalendar calendar) =>
        new(
            x.Id.ToString(),
            x.ReviewCaseId?.ToString(),
            x.Amount,
            x.SnapBankName,
            x.SnapAccountLast4,
            x.Status,
            x.IsHeld,
            x.AttemptsExhausted,
            x.CreatedAt,
            x.TransferableFrom,
            x.CompletedAt,
            // What the client gives their bank to trace a sent transfer
            x.Status == PayoutStatus.Succeeded
                ? x.ProviderRef
                : null,
            x.DueAt(calendar),
            x.IsExtra
        );
}

/// <summary>A page of the recipient's payouts with their totals: paid (SUCCEEDED) and not paid yet (the rest).</summary>
public sealed record MyPayoutPageResponse(
    MyPayoutResponse[] Items,
    int Page,
    int PageSize,
    int Total,
    long PaidAmount,
    long UnsentAmount
);

/// <summary>Someone the payout table holds orders for: an expert's payouts or a client's refunds.</summary>
/// <param name="HolderName">Account holder of their latest bank snapshot; null before they added an account.</param>
/// <param name="Unsent">Orders still to send (PENDING or FAILED).</param>
/// <param name="Email">The recipient's email (from their orders, else their bank account), so staff can search by it.</param>
public sealed record PayoutRecipientResponse(
    Guid RecipientUserId,
    string PayoutType,
    string? HolderName,
    int Total,
    int Unsent,
    string? Email = null
);
