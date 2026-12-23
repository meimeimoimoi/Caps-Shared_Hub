using System.Globalization;
using Caps.Common.Domain;

namespace Caps.Billing.Domain;

/// <summary>A transfer to an expert after settlement; bank details are copied at that moment.</summary>
public sealed class PayoutTransaction
{
    private PayoutTransaction() { }

    public Guid Id { get; } = UuidV7.NewGuid();

    /// <summary>The case ending that owes the money; null for an extra payment sent back.</summary>
    public Guid? SettlementId { get; private set; }
    public Settlement? Settlement { get; private set; }

    /// <summary>The payment this order sends back in full or in part: paid twice, or the wrong amount.</summary>
    public Guid? PaymentId { get; private set; }
    public PaymentTransaction? Payment { get; private set; }

    /// <summary>True when the money never belonged to the case: its own refund, if any, is another order.</summary>
    public bool IsExtra => PaymentId != null;

    /// <summary>Needs Settlement or Payment loaded.</summary>
    public Guid? ReviewCaseId => Settlement?.ReviewCaseId ?? Payment?.ReviewCaseId;

    public string PayoutType { get; private set; } = default!;
    public Guid RecipientUserId { get; private set; }

    /// <summary>The expert's contact email from the review case, for notices; null when unknown.</summary>
    public string? RecipientEmail { get; private set; }
    public long Amount { get; private set; }
    public Guid? BankAccountId { get; private set; }
    public BankAccount? BankAccount { get; }
    public string? SnapBankBin { get; private set; }
    public string? SnapBankName { get; private set; }
    public string? SnapAccountLast4 { get; private set; }
    public string? SnapHolderName { get; private set; }
    public string Provider { get; } = PaymentProvider.PayOs;

    /// <summary>The provider's payout id of the current attempt; null until the provider accepted it.</summary>
    public string? ProviderRef { get; private set; }
    public string Status { get; private set; } = PayoutStatus.Pending;
    public int AttemptCount { get; private set; }
    public string? LastError { get; private set; }
    public DateTimeOffset CreatedAt { get; private set; }
    public DateTimeOffset UpdatedAt { get; private set; }
    public DateTimeOffset? CompletedAt { get; private set; }

    /// <summary>Why staff hold the payout for review (fraud, dispute, violation); null when it is not held.</summary>
    public string? HoldReason { get; private set; }
    public Guid? HeldBy { get; private set; }
    public DateTimeOffset? HeldAt { get; private set; }

    /// <summary>Staff must review a hold by then: no payout stays held indefinitely (advisor 2026-11-28).</summary>
    public DateTimeOffset? HoldReviewBy { get; private set; }

    /// <summary>When the last hold was lifted; the deadline restarts from then.</summary>
    public DateTimeOffset? ReleasedAt { get; private set; }

    /// <summary>What the transfer cost the platform (PayOS fee, borne by the platform); set once it succeeded.</summary>
    public long? TransferFee { get; private set; }

    private readonly List<PayoutStatusHistory> history = [];

    /// <summary>Status changes, added and never edited; only the rows loaded or added in this unit of work.</summary>
    public IReadOnlyList<PayoutStatusHistory> History => history;

    /// <summary>Calendar days a payout waits after settlement before it may be sent (agreed with the advisor).</summary>
    public const int HoldDays = 7;

    /// <summary>The first send and up to three retries; after that staff sort it out with the expert.</summary>
    public const int MaxAttempts = 4;

    /// <summary>
    /// Set on a refund the expert may still contest: it waits until then. Null for any other refund, owed at once.
    /// </summary>
    public DateTimeOffset? SendFrom { get; private set; }

    // A client's refund is owed at once (or from SendFrom); only an expert's share waits out the hold
    public DateTimeOffset TransferableFrom =>
        PayoutType == Domain.PayoutType.UserRefund
            ? SendFrom ?? CreatedAt
            : CreatedAt.AddDays(HoldDays);

    /// <summary>
    /// A party asked an admin to look again at how the case ended (2026-12-21): nothing is sent until the decision.
    /// Apart from a staff hold, so neither one lifts the other.
    /// </summary>
    public bool UnderReview { get; private set; }

    /// <summary>Days staff already held it before the current hold; all holds together last MaxHoldReviewDays.</summary>
    public int HeldDays { get; private set; }

    public int HoldDaysLeft => Math.Max(0, MaxHoldReviewDays - HeldDays);

    /// <summary>
    /// The only grounds to hold for longer than MaxHoldReviewDays in all (2026-12-21), with the words kept in the
    /// reason: a court or authority asked, or both parties agreed.
    /// </summary>
    public static readonly IReadOnlyDictionary<string, string> LongHoldGrounds = new Dictionary<
        string,
        string
    >
    {
        ["AUTHORITY_REQUEST"] = "Tòa án hoặc cơ quan có thẩm quyền yêu cầu",
        ["BOTH_AGREED"] = "Khách hàng và chuyên gia cùng đồng ý",
    };

    /// <summary>Every allowed attempt failed: no more retries to the same account.</summary>
    public bool AttemptsExhausted => Status == PayoutStatus.Failed && AttemptCount >= MaxAttempts;

    /// <summary>Working days staff have after the hold to send it (agreed with the advisor 2026-11-28).</summary>
    public const int DueWorkingDays = 2;
    public const int MaxHoldReviewDays = 30;
    public const int MinHoldReasonLength = 10;

    /// <summary>It cannot be sent now: staff hold it, or the case's outcome is being reviewed.</summary>
    public bool IsHeld => OnStaffHold || UnderReview;

    public bool OnStaffHold => HoldReason != null;

    /// <summary>
    /// When the payout could first be sent: the hold end, or later when the expert's account was verified after
    /// it, or when a hold was lifted after both; null while held or without a verified account, so the deadline
    /// waits (advisor 2026-11-28).
    /// </summary>
    public DateTimeOffset? ReadyAt
    {
        get
        {
            if (IsHeld || BankAccount is not { IsVerified: true, VerifiedAt: { } verifiedAt })
                return null;
            var ready = verifiedAt > TransferableFrom ? verifiedAt : TransferableFrom;
            return ReleasedAt is { } released && released > ready ? released : ready;
        }
    }

    /// <summary>The deadline: 2 working days after ReadyAt, at the same Vietnam clock time.</summary>
    public DateTimeOffset? DueAt(WorkCalendar calendar) =>
        ReadyAt is { } ready ? calendar.AddWorkingDays(ready, DueWorkingDays) : null;

    /// <summary>One working day before the deadline, when staff are reminded.</summary>
    public DateTimeOffset? RemindAt(WorkCalendar calendar) =>
        ReadyAt is { } ready ? calendar.AddWorkingDays(ready, DueWorkingDays - 1) : null;

    /// <summary>Not sent yet, or the last attempt failed: staff may (re)send it.</summary>
    public bool CanTransfer => Status is PayoutStatus.Pending or PayoutStatus.Failed;

    /// <summary>
    /// Reference and idempotency key of the current attempt: repeating one attempt never pays twice, a retry
    /// after a failure is a new transfer.
    /// </summary>
    public string Reference =>
        string.Create(CultureInfo.InvariantCulture, $"{Id:N}-{AttemptCount}");

    /// <summary>
    /// The expert's share of a settlement, waiting to be transferred. Without a bank account (the expert has
    /// no default one yet) the snapshot stays empty and is filled in when staff transfer it.
    /// </summary>
    public static PayoutTransaction ToExpert(
        Settlement settlement,
        Guid expertUserId,
        string? recipientEmail,
        BankAccount? account,
        DateTimeOffset now,
        long? amount = null
    )
    {
        var payout = new PayoutTransaction
        {
            SettlementId = settlement.Id,
            Settlement = settlement,
            PayoutType = Domain.PayoutType.ExpertPayout,
            RecipientUserId = expertUserId,
            RecipientEmail = recipientEmail,
            Amount = amount ?? settlement.ExpertPayoutAmount,
            CreatedAt = now,
            UpdatedAt = now,
        };
        if (account != null)
            payout.Snapshot(account);
        payout.Record(null, now);
        return payout;
    }

    /// <summary>
    /// The client's share of a settlement: the case fee was paid by bank, so staff transfer it back by hand.
    /// Without a bank account the snapshot stays empty until the client adds one.
    /// </summary>
    /// <param name="amount">Only the part still owed, when some of the refund was sent before; null for all of it.</param>
    public static PayoutTransaction ToClient(
        Settlement settlement,
        Guid clientUserId,
        BankAccount? account,
        DateTimeOffset now,
        DateTimeOffset? sendFrom = null,
        long? amount = null
    )
    {
        var payout = new PayoutTransaction
        {
            SettlementId = settlement.Id,
            Settlement = settlement,
            PayoutType = Domain.PayoutType.UserRefund,
            RecipientUserId = clientUserId,
            Amount = amount ?? settlement.UserRefundAmount,
            SendFrom = sendFrom,
            CreatedAt = now,
            UpdatedAt = now,
        };
        if (account != null)
            payout.Snapshot(account);
        payout.Record(null, now);
        return payout;
    }

    /// <summary>
    /// Money a client transferred by mistake (the same case twice, or the wrong amount), which staff send back like
    /// any refund; it never becomes wallet credits.
    /// </summary>
    public static PayoutTransaction ExtraToClient(
        PaymentTransaction payment,
        long amount,
        BankAccount? account,
        DateTimeOffset now
    )
    {
        var payout = new PayoutTransaction
        {
            PaymentId = payment.Id,
            Payment = payment,
            PayoutType = Domain.PayoutType.UserRefund,
            RecipientUserId = payment.UserId,
            RecipientEmail = payment.PayerEmail,
            Amount = amount,
            CreatedAt = now,
            UpdatedAt = now,
        };
        if (account != null)
            payout.Snapshot(account);
        payout.Record(null, now);
        return payout;
    }

    /// <summary>Points a payout that is not being sent at another account of the recipient.</summary>
    public void UseAccount(BankAccount account, DateTimeOffset now)
    {
        if (!CanTransfer)
            throw BillingErrors.PayoutNotTransferable();
        if (account.UserId != RecipientUserId || account.IsDeleted)
            throw BillingErrors.PayoutNoBankAccount();
        Snapshot(account);
        UpdatedAt = now;
    }

    /// <summary>
    /// Opens a new attempt; it stays PROCESSING until the provider reports the outcome. Refused before the hold
    /// ends, and after MaxAttempts failures unless the money now goes to another account: a wrong account is
    /// fixed by the expert linking a new one, never by retrying.
    /// </summary>
    public void StartAttempt(Guid staffId, DateTimeOffset now, bool newAccount = false)
    {
        if (!CanTransfer)
            throw BillingErrors.PayoutNotTransferable();
        if (UnderReview)
        {
            throw BillingErrors.PayoutUnderReview();
        }
        if (OnStaffHold)
        {
            throw BillingErrors.PayoutHeld(HoldReviewBy!.Value);
        }
        if (now < TransferableFrom)
        {
            throw BillingErrors.PayoutOnHold(TransferableFrom);
        }
        if (AttemptsExhausted && !newAccount)
        {
            throw BillingErrors.PayoutAttemptsExhausted(MaxAttempts);
        }
        if (BankAccountId == null)
            throw BillingErrors.PayoutNoBankAccount();
        AttemptCount++;
        Status = PayoutStatus.Processing;
        ProviderRef = null;
        LastError = null;
        UpdatedAt = now;
        Record(staffId, now);
    }

    /// <summary>Records what the provider reports for the current attempt; ignored once it is settled.</summary>
    public void Apply(
        string providerRef,
        string status,
        string? error,
        DateTimeOffset now,
        long feeOnSuccess = 0
    )
    {
        if (Status != PayoutStatus.Processing)
            return;
        var changed = status != Status || providerRef != ProviderRef;
        ProviderRef = providerRef;
        Status = status;
        LastError = status == PayoutStatus.Failed ? error ?? "FAILED" : null;
        if (status == PayoutStatus.Succeeded)
        {
            CompletedAt = now;
            TransferFee = feeOnSuccess;
        }
        UpdatedAt = now;
        if (changed)
        {
            Record(null, now);
        }
    }

    /// <summary>The provider refused the current attempt or never received it: staff may retry.</summary>
    public void Fail(string error, DateTimeOffset now)
    {
        if (Status != PayoutStatus.Processing)
            return;
        Status = PayoutStatus.Failed;
        LastError = error;
        UpdatedAt = now;
        Record(null, now);
    }

    /// <summary>
    /// Staff paid it by hand from the platform bank account (no PayOS payout channel). Passes the same checks as
    /// a PayOS attempt; the bank transaction id becomes ProviderRef, which is unique, so one bank transfer can
    /// never confirm two payouts.
    /// </summary>
    public void ConfirmManual(
        Guid staffId,
        string bankRef,
        long amount,
        DateTimeOffset transferredAt,
        long fee,
        DateTimeOffset now,
        bool newAccount = false
    )
    {
        if (amount != Amount)
            throw BillingErrors.PayoutAmountMismatch(Amount);
        // A missing time binds as year 0001, so the lower bound also catches it
        if (transferredAt < CreatedAt || transferredAt > now)
            throw BillingErrors.PayoutManualInvalid();
        StartAttempt(staffId, now, newAccount);
        ProviderRef = bankRef.Trim();
        Status = PayoutStatus.Succeeded;
        CompletedAt = transferredAt;
        TransferFee = fee;
        history.Add(PayoutStatusHistory.Of(this, staffId, now, null, $"MANUAL {ProviderRef}"));
    }

    /// <summary>Staff report that a manual transfer bounced; it uses up one attempt like a PayOS failure.</summary>
    public void FailManual(Guid staffId, string reason, DateTimeOffset now, bool newAccount = false)
    {
        StartAttempt(staffId, now, newAccount);
        Status = PayoutStatus.Failed;
        LastError = reason.Trim();
        Record(staffId, now);
    }

    private void Snapshot(BankAccount account)
    {
        BankAccountId = account.Id;
        SnapBankBin = account.BankBin;
        SnapBankName = account.BankName;
        SnapAccountLast4 = account.AccountLast4;
        SnapHolderName = account.AccountHolderName;
    }

    /// <summary>
    /// Staff hold an unsent payout for review, with a reason and a review deadline. All its holds together last at
    /// most MaxHoldReviewDays; then staff send it, or go on holding (also while it is held) only on one of the
    /// LongHoldGrounds, up to MaxHoldReviewDays more each time (2026-12-21).
    /// </summary>
    public void Hold(
        Guid staffId,
        string? reason,
        int reviewDays,
        DateTimeOffset now,
        string? ground = null
    )
    {
        if (!CanTransfer)
            throw BillingErrors.PayoutNotTransferable();
        var text = reason?.Trim();
        var words = ground is null ? null : LongHoldGrounds.GetValueOrDefault(ground);
        if (
            (OnStaffHold && ground is null)
            || (ground is not null && words is null)
            || text is not { Length: >= MinHoldReasonLength }
            || reviewDays < 1
            || reviewDays > (ground is null ? HoldDaysLeft : MaxHoldReviewDays)
        )
        {
            throw BillingErrors.PayoutHoldInvalid(
                ground is null ? HoldDaysLeft : MaxHoldReviewDays
            );
        }
        StartHold(staffId, words is null ? text : $"{words}: {text}", reviewDays, now);
    }

    /// <summary>
    /// Holds it because the recipient's account is locked: even with no days left it waits one more, so staff decide
    /// before anything is sent to a locked account. Does nothing when staff already hold it.
    /// </summary>
    public bool HoldForLockedAccount(Guid adminId, string reason, DateTimeOffset now)
    {
        if (!CanTransfer || OnStaffHold)
            return false;
        StartHold(adminId, reason, Math.Max(1, HoldDaysLeft), now);
        return true;
    }

    private void StartHold(Guid staffId, string text, int reviewDays, DateTimeOffset now)
    {
        CountHeldDays(now);
        HoldReason = text;
        HeldBy = staffId;
        HeldAt = now;
        HoldReviewBy = now.AddDays(reviewDays);
        UpdatedAt = now;
        history.Add(PayoutStatusHistory.Of(this, staffId, now, "ON_HOLD", text));
    }

    /// <summary>Staff lift the hold after review; the payout can be sent and its deadline restarts.</summary>
    public void Release(Guid staffId, string? note, DateTimeOffset now)
    {
        if (!OnStaffHold)
            throw BillingErrors.PayoutNotHeld();
        CountHeldDays(now);
        HoldReason = null;
        HeldBy = null;
        HeldAt = null;
        HoldReviewBy = null;
        ReleasedAt = now;
        UpdatedAt = now;
        history.Add(PayoutStatusHistory.Of(this, staffId, now, "RELEASED", note?.Trim()));
    }

    // A started day counts whole, so holding again every day never outlasts the limit
    private void CountHeldDays(DateTimeOffset now)
    {
        if (HeldAt is { } since)
            HeldDays += (int)Math.Ceiling((now - since).TotalDays);
    }

    /// <summary>Stops an unsent payout until the admin decided how the case ends; one already sent is left alone.</summary>
    internal void StartReview(DateTimeOffset now)
    {
        if (!CanTransfer || UnderReview)
            return;
        UnderReview = true;
        UpdatedAt = now;
    }

    internal void EndReview(DateTimeOffset now)
    {
        if (!UnderReview)
            return;
        UnderReview = false;
        ReleasedAt = now;
        UpdatedAt = now;
    }

    /// <summary>The reviewed outcome gives this recipient another amount; 0 cancels the payout.</summary>
    internal void ChangeAmount(long amount, DateTimeOffset now)
    {
        if (amount == 0)
        {
            Status = PayoutStatus.Cancelled;
            UpdatedAt = now;
            Record(null, now);
            return;
        }
        history.Add(
            PayoutStatusHistory.Of(this, null, now, "ADJUSTED", $"{Amount:N0} → {amount:N0} VND")
        );
        Amount = amount;
        UpdatedAt = now;
    }

    private void Record(Guid? actorUserId, DateTimeOffset now) =>
        history.Add(PayoutStatusHistory.Of(this, actorUserId, now));
}

/// <summary>Kinds of payout.</summary>
public static class PayoutType
{
    public const string ExpertPayout = "EXPERT_PAYOUT";

    /// <summary>A client's refund of a case fee paid by bank, transferred back by staff.</summary>
    public const string UserRefund = "USER_REFUND";
}

/// <summary>Payout states: PENDING, then PROCESSING, then SUCCEEDED or FAILED (FAILED may be retried).</summary>
public static class PayoutStatus
{
    public const string Pending = "PENDING";
    public const string Processing = "PROCESSING";
    public const string Succeeded = "SUCCEEDED";
    public const string Failed = "FAILED";

    /// <summary>Never sent: an admin reviewed how the case ended and this recipient gets nothing.</summary>
    public const string Cancelled = "CANCELLED";
}
