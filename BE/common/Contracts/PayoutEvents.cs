namespace Caps.Contracts;

/// <summary>
/// Something the expert must know about money owed to them: recorded at settlement, transferred, failed, or
/// failed on every allowed attempt so another verified bank account is needed. Published through the billing
/// outbox; the notification service tells the expert in-app and, when an email is known, by email.
/// </summary>
/// <param name="Id">Event id, also used to ignore a redelivered message.</param>
/// <param name="Email">The expert's contact email from the review case; null tells them in-app only.</param>
/// <param name="Change">
/// RECORDED, SUCCEEDED, FAILED, ACCOUNT_NEEDED, ACCOUNT_MISSING, HELD (under review) or RELEASED; EXTRA_RECORDED
/// when a client paid twice or the wrong amount and that money goes back.
/// </param>
public sealed record ExpertPayoutNoticeEvent(
    Guid Id,
    Guid ExpertUserId,
    string? Email,
    Guid PayoutId,
    long Amount,
    string Change,
    DateTimeOffset TransferableFrom,
    DateTimeOffset OccurredAt,
    string? PayoutType = null
);

/// <summary>
/// The daily payout summary for the operations inbox (agreed with the advisor 2026-11-28): unsent payouts past
/// their deadline, near it, ready to send, and those that waited 30 days or more for a verified bank account.
/// </summary>
public sealed record PayoutDigestEvent(
    Guid Id,
    int Overdue,
    long OverdueAmount,
    int DueSoon,
    int Ready,
    int WaitingForAccount,
    int HeldPastReview,
    long AmountToSend,
    long? Balance,
    DateTimeOffset OccurredAt,
    IReadOnlyList<PayoutDigestItem>? Urgent = null
);

/// <summary>One sendable order with its deadline, earliest first, for the daily summary.</summary>
/// <param name="PayoutType">EXPERT_PAYOUT or USER_REFUND.</param>
public sealed record PayoutDigestItem(
    Guid? ReviewCaseId,
    string PayoutType,
    long Amount,
    DateTimeOffset DueAt,
    bool Overdue
);

/// <summary>Staff rejected the expert's bank account: they must link another one before they can be paid.</summary>
/// <param name="Email">The expert's sign-in email when they linked the account; null tells them in-app only.</param>
/// <param name="Reason">The staff reason, shown to the expert.</param>
public sealed record ExpertBankAccountRejectedEvent(
    Guid Id,
    Guid ExpertUserId,
    string? Email,
    string BankName,
    string AccountLast4,
    string? Reason,
    DateTimeOffset OccurredAt
);

/// <summary>Staff rejected the bank account a client gave for a refund: they must give another one.</summary>
/// <param name="Email">The client's sign-in email when they gave the account; null tells them in-app only.</param>
/// <param name="Reason">The staff reason, shown to the client.</param>
public sealed record ClientRefundAccountRejectedEvent(
    Guid Id,
    Guid ClientUserId,
    string? Email,
    string BankName,
    string AccountLast4,
    string? Reason,
    DateTimeOffset OccurredAt
);

/// <summary>
/// PayOS confirmed a case fee and billing holds it: workflow sends the case to the expert, or refunds the fee when
/// it came after the payment deadline. The client's page no longer has to stay open for the case to move on.
/// </summary>
public sealed record CaseFeePaidEvent(
    Guid Id,
    Guid ReviewCaseId,
    Guid ClientUserId,
    DateTimeOffset OccurredAt
);
