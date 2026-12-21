namespace Caps.Billing.Domain;

/// <summary>Determines when the supporting material of a classified entry may be reviewed, never the ledger itself.</summary>
public static class FinancialRetention
{
    /// <summary>Document purpose is approved by accounting; the payment kind alone is insufficient.</summary>
    public enum Purpose
    {
        Unknown,
        Management,
        Accounting,
        Special,
        NoMovement,
    }

    /// <summary>Unverified data cannot be destroyed. A review date is not a deletion authorization.</summary>
    public enum State
    {
        NeedsClassification,
        Held,
        Retain,
        ReviewAncillary,
    }

    /// <summary>Retention decision scoped to one supporting document, independent of the payment key.</summary>
    public sealed record Decision(State State, DateTimeOffset? ReviewAt);

    public static Decision Evaluate(
        PaymentTransaction payment,
        Purpose purpose,
        DateTimeOffset now,
        DateTimeOffset? fiscalEnd = null,
        DateTimeOffset? reconciled = null,
        bool open = false,
        bool movement = false,
        int failedDays = 90
    )
    {
        if (open)
            return new(State.Held, null);
        if (purpose == Purpose.Special)
            return new(State.Retain, null);
        DateTimeOffset due;
        if (purpose == Purpose.NoMovement)
        {
            if (
                movement
                || payment.PaidAt != null
                || payment.IsSucceeded
                || reconciled is not { } at
                || at > now
                || at < payment.CreatedAt
                || payment.DisplayStatus(at)
                    is not (
                        PaymentStatus.Failed
                        or PaymentStatus.Cancelled
                        or PaymentStatus.Expired
                    )
            )
            {
                return new(State.NeedsClassification, null);
            }
            due = at.AddDays(Math.Clamp(failedDays, 30, 180));
        }
        else
        {
            if (
                purpose is not (Purpose.Management or Purpose.Accounting)
                || fiscalEnd is not { } end
                || end.Date < (payment.PaidAt ?? payment.CreatedAt).ToOffset(end.Offset).Date
            )
            {
                return new(State.NeedsClassification, null);
            }
            due = new DateTimeOffset(end.Date, end.Offset)
                .AddYears(purpose == Purpose.Management ? 5 : 10)
                .AddDays(1);
        }
        return new(now >= due ? State.ReviewAncillary : State.Retain, due);
    }
}
