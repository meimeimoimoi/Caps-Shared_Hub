namespace Caps.Workflow.Domain.Review;

/// <summary>
/// The expert's price and turnaround for one service plus the service's late delivery rule, frozen into a
/// case when the client books it.
/// </summary>
public sealed record ReviewOffer(
    Guid ExpertProfileId,
    Guid ExpertUserId,
    Guid ServiceOfferingId,
    string ServiceCode,
    long Fee,
    short PlatformFeePct,
    int TurnaroundHours,
    int LatePenaltyHours,
    short LatePenaltyPct,
    int LateCancelHours,
    int NoResponseDays,
    short NoResponseRefundPct,
    short NoResponseExpertPct,
    short NoDeliveryRefundPct = 50,
    string? ExpertEmail = null,
    IReadOnlyList<string>? ExpertFields = null,
    IReadOnlyList<DocumentTypePrice>? DocumentTypes = null,
    string? DocumentType = null
)
{
    /// <summary>
    /// The offer for one document type at the expert's price for it; a type the expert has not priced or turned
    /// off is refused. Null code (a preview before the type is picked) keeps the lowest price.
    /// </summary>
    public ReviewOffer ForDocumentType(string? code)
    {
        if (code == null)
        {
            return this;
        }
        var own = DocumentTypes?.FirstOrDefault(t => t.Code == code);
        return own is { Accepting: true, Fee: { } fee }
            ? this with
            {
                Fee = fee,
                DocumentType = code,
            }
            : throw WorkflowErrors.DocumentTypeNotTaken();
    }
}

/// <summary>The expert's choice for one document type, as the expert service sends it.</summary>
public sealed record DocumentTypePrice(string Code, long? Fee, bool Accepting);

/// <summary>How the held fee splits when a case completes, in VND.</summary>
public sealed record ReviewSettlement(long ClientRefund, long PlatformFee, long ExpertAmount)
{
    /// <summary>When the client's part may first be sent, while the expert may contest it; null for at once.</summary>
    public DateTimeOffset? RefundFrom { get; init; }

    /// <summary>
    /// The split of a delivered case whose client gets latePct back (0 when on time): the refund comes out of
    /// the platform's share first, so the expert keeps theirs unless latePct is above the platform fee.
    /// </summary>
    public static ReviewSettlement Delivered(long fee, short platformFeePct, short latePct)
    {
        var platform = fee * platformFeePct / 100;
        var late = fee * latePct / 100;
        var kept = Math.Max(platform - late, 0);
        return new(late, kept, fee - late - kept);
    }
}
