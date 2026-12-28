using Caps.Common.Domain;

namespace Caps.Billing.Domain;

/// <summary>A payment through the payment provider (PayOS), for credits or a review case.</summary>
public sealed class PaymentTransaction
{
    private PaymentTransaction() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid UserId { get; private set; }

    // Set by the review fee (escrow) flow, which waits for review cases in workflow
    public Guid? ReviewCaseId { get; private set; }
    public string Purpose { get; private set; } = default!;
    public long Amount { get; private set; }
    public string Provider { get; } = PaymentProvider.PayOs;

    /// <summary>The provider's numeric order code, stored as text (unique).</summary>
    public string OrderCode { get; private set; } = default!;
    public string Status { get; private set; } = PaymentStatus.Pending;

    /// <summary>The client's email from the review case, for the notice about money that comes back; null when unknown.</summary>
    public string? PayerEmail { get; private set; }
    public DateTimeOffset? PaidAt { get; private set; }
    public DateTimeOffset CreatedAt { get; private set; }
    public string? CheckoutUrl { get; private set; }
    public DateTimeOffset? CheckoutExpiresAt { get; private set; }

    public bool IsSucceeded => Status == PaymentStatus.Succeeded;

    public void SetCheckout(string url, DateTimeOffset expiresAt)
    {
        if (
            Status != PaymentStatus.Pending
            || !Uri.TryCreate(url, UriKind.Absolute, out var checkout)
            || checkout.Scheme != Uri.UriSchemeHttps
        )
        {
            throw BillingErrors.PaymentUnavailable();
        }
        CheckoutUrl = checkout.AbsoluteUri;
        CheckoutExpiresAt = expiresAt;
    }

    public void ClearCheckout() => CheckoutUrl = null;

    public DateTimeOffset EffectiveExpiry() =>
        CheckoutExpiresAt ?? (CreatedAt + PaymentRules.LinkLifetime);

    public string DisplayStatus(DateTimeOffset now) =>
        Status == PaymentStatus.Pending && EffectiveExpiry() <= now
            ? PaymentStatus.Expired
            : Status;

    public string? ActiveCheckout(DateTimeOffset now) =>
        DisplayStatus(now) == PaymentStatus.Pending ? CheckoutUrl : null;

    public static PaymentTransaction StartTopup(
        Guid userId,
        long amount,
        long orderCode,
        DateTimeOffset now
    )
    {
        PaymentRules.EnsureTopupAmount(amount);
        return new()
        {
            UserId = userId,
            Purpose = PaymentPurpose.CreditTopup,
            Amount = amount,
            OrderCode = orderCode.ToString(System.Globalization.CultureInfo.InvariantCulture),
            CreatedAt = now,
        };
    }

    /// <summary>A review case fee paid straight through the provider; billing holds it in escrow once paid.</summary>
    public static PaymentTransaction StartCaseFee(
        Guid userId,
        Guid reviewCaseId,
        long amount,
        long orderCode,
        DateTimeOffset now,
        string? payerEmail = null
    )
    {
        if (amount <= 0)
            throw BillingErrors.InvalidAmount();
        return new()
        {
            UserId = userId,
            ReviewCaseId = reviewCaseId,
            Purpose = PaymentPurpose.CaseFee,
            PayerEmail = payerEmail,
            Amount = amount,
            OrderCode = orderCode.ToString(System.Globalization.CultureInfo.InvariantCulture),
            CreatedAt = now,
        };
    }

    /// <summary>
    /// The provider confirmed the money arrived. A FAILED payment can still succeed: the link may have been
    /// created even though its response was lost. The caller skips payments that already succeeded, and sends back
    /// what was paid on top of the amount.
    /// </summary>
    public void MarkSucceeded(long paidAmount, DateTimeOffset now)
    {
        if (IsSucceeded)
            throw BillingErrors.PaymentAlreadySucceeded();
        if (paidAmount < Amount)
            throw BillingErrors.PaymentAmountMismatch();
        Status = PaymentStatus.Succeeded;
        CheckoutUrl = null;
        PaidAt = now;
    }

    /// <summary>The link ended without the full amount; what did arrive, even later, goes back to the client.</summary>
    public void MarkRefunded()
    {
        if (!IsSucceeded)
            Status = PaymentStatus.Refunded;
    }

    /// <summary>The payment link could not be created, or ended unpaid; nothing was charged.</summary>
    public void MarkFailed()
    {
        if (Status == PaymentStatus.Pending)
        {
            CheckoutUrl = null;
            Status = PaymentStatus.Failed;
        }
    }
}

/// <summary>What a payment is for.</summary>
public static class PaymentPurpose
{
    public const string CreditTopup = "CREDIT_TOPUP";
    public const string CaseFee = "CASE_FEE";
}

/// <summary>Payment states.</summary>
public static class PaymentStatus
{
    public const string Pending = "PENDING";
    public const string Succeeded = "SUCCEEDED";
    public const string Failed = "FAILED";
    public const string Expired = "EXPIRED";
    public const string Cancelled = "CANCELLED";

    /// <summary>Only part of the amount arrived and it goes back by bank; final, so it is never credited too.</summary>
    public const string Refunded = "REFUNDED";
}

/// <summary>Payment providers.</summary>
public static class PaymentProvider
{
    public const string PayOs = "PAYOS";
}
