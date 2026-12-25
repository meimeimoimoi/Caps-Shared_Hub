using Caps.Expert.Domain.Qualifications;

namespace Caps.Expert.Domain.Pricing;

/// <summary>
/// The expert's price for one document type of a service. Prices are set per type only: a type is bookable
/// once the expert takes it at a price in the admin's range; no row means not taken.
/// </summary>
public sealed class DocumentTypeOffer
{
    public const int MaxCodeLength = 64;

    private DocumentTypeOffer() { }

    public Guid ExpertProfileId { get; private set; }
    public string ServiceCode { get; private set; } = default!;
    public string DocumentType { get; private set; } = default!;

    /// <summary>Null only on a type the expert does not take (or on rows saved before per-type pricing).</summary>
    public long? Fee { get; private set; }
    public bool Accepting { get; private set; }
    public DateTimeOffset UpdatedAt { get; private set; }

    public static string Normalize(string? code)
    {
        // Template codes are kept as the knowledge admin wrote them (e.g. 03-2/TNDN), so only trimmed
        var value = (code ?? "").Trim();
        return value.Length is > 0 and <= MaxCodeLength
            ? value
            : throw ExpertErrors.DocumentTypeInvalid();
    }

    public static DocumentTypeOffer Create(
        Guid profileId,
        string serviceCode,
        string documentType
    ) =>
        new()
        {
            ExpertProfileId = profileId,
            ServiceCode = serviceCode,
            DocumentType = Normalize(documentType),
        };

    /// <summary>
    /// Saves the choice; returns the change to keep, or null when nothing changed. A new row starts as not
    /// taken, so its first change is recorded against that. Taking a type needs a price.
    /// </summary>
    public DocumentTypeOfferChange? Set(
        ExpertServiceQualification? qualification,
        long? fee,
        bool accepting,
        PricingPolicy policy,
        Guid actorUserId,
        DateTimeOffset now
    )
    {
        ServiceOffering.EnsureQualified(qualification);
        if ((accepting && fee is null) || (fee is { } value && !policy.Allows(value)))
            throw ExpertErrors.FeeInvalid(policy.MinFee, policy.MaxFee, PricingPolicy.FeeStep);
        if (fee == Fee && accepting == Accepting)
            return null;
        var (oldFee, oldAccepting) = (Fee, Accepting);
        Fee = fee;
        Accepting = accepting;
        UpdatedAt = now;
        return DocumentTypeOfferChange.Record(this, oldFee, oldAccepting, actorUserId, now);
    }

    /// <summary>
    /// A type can be taken only when it is open for review (<paramref name="neededFields"/> not null) and the
    /// expert holds one of its fields. Prices kept after a field was lost stay saved; clients never see them.
    /// </summary>
    public static void EnsureCanTake(
        string[]? neededFields,
        IReadOnlyCollection<string> expertFields
    )
    {
        if (neededFields is null)
            throw ExpertErrors.DocumentTypeNotOpen();
        if (!neededFields.Any(expertFields.Contains))
            throw ExpertErrors.ExpertFieldMissing();
    }

    /// <summary>Taken at a price the admin's range still allows; one left outside a narrowed range is closed.</summary>
    public bool IsOpen(PricingPolicy policy) => Accepting && Fee is { } fee && policy.Allows(fee);
}
