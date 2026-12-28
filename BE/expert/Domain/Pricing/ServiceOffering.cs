using Caps.Common.Domain;
using Caps.Expert.Domain.Qualifications;

namespace Caps.Expert.Domain.Pricing;

/// <summary>
/// An expert selling one service, with its delivery time. Prices are set per document type
/// (<see cref="DocumentTypeOffer"/>); <see cref="Fee"/> is kept as the lowest of them, the "from" price used in
/// notices and admin lists. Every save is also kept as a ServiceOfferingChange.
/// </summary>
public sealed class ServiceOffering
{
    // Outer bounds the admin's price range must stay within (also the database check)
    public const int TechnicalMinFee = 10_000;
    public const int TechnicalMaxFee = 1_000_000_000;

    /// <summary>Every case is due one working day after acceptance, so the promised time is always 24 hours.</summary>
    public const int FixedTurnaroundHours = 24;

    private ServiceOffering() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid ExpertProfileId { get; private set; }
    public string ServiceCode { get; private set; } = default!;
    public long Fee { get; private set; }

    /// <summary>Hours from accepting the case to delivering it; always <see cref="FixedTurnaroundHours"/>.</summary>
    public int TurnaroundHours { get; private set; }

    public DateTimeOffset CreatedAt { get; private set; }
    public DateTimeOffset UpdatedAt { get; private set; }

    /// <summary>Starts selling a service the expert passed Gate 2 for and the admin set a fee for.</summary>
    public static (ServiceOffering Offering, ServiceOfferingChange Change) Create(
        ExpertServiceQualification? qualification,
        PlatformFee rate,
        long fee,
        PricingPolicy policy,
        Guid actorUserId,
        DateTimeOffset now
    )
    {
        EnsureQualified(qualification);
        Validate(fee, policy);
        var offering = new ServiceOffering
        {
            ExpertProfileId = qualification!.ExpertProfileId,
            ServiceCode = rate.ServiceCode,
            Fee = fee,
            TurnaroundHours = FixedTurnaroundHours,
            CreatedAt = now,
            UpdatedAt = now,
        };
        return (offering, ServiceOfferingChange.Record(offering, null, null, actorUserId, now));
    }

    /// <summary>
    /// New price, only while the expert is still approved for the service; an older delivery time is reset to the
    /// fixed one. Returns the change to keep, or null when nothing changed.
    /// </summary>
    public ServiceOfferingChange? Reprice(
        ExpertServiceQualification? qualification,
        long fee,
        PricingPolicy policy,
        Guid actorUserId,
        DateTimeOffset now
    )
    {
        EnsureQualified(qualification);
        Validate(fee, policy);
        if (fee == Fee && TurnaroundHours == FixedTurnaroundHours)
            return null;
        var (oldFee, oldHours) = (Fee, TurnaroundHours);
        Fee = fee;
        TurnaroundHours = FixedTurnaroundHours;
        UpdatedAt = now;
        return ServiceOfferingChange.Record(this, oldFee, oldHours, actorUserId, now);
    }

    // Gate 2: only experts approved for this very service may sell it
    internal static void EnsureQualified(ExpertServiceQualification? qualification)
    {
        if (qualification?.Status != QualificationStatus.ApprovedForService)
            throw ExpertErrors.PricingNotAllowed(qualification?.Status ?? "NOT_REGISTERED");
    }

    private static void Validate(long fee, PricingPolicy policy)
    {
        if (!policy.Allows(fee))
            throw ExpertErrors.FeeInvalid(policy.MinFee, policy.MaxFee, PricingPolicy.FeeStep);
    }
}
