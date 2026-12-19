using Caps.Common.Domain;

namespace Caps.Expert.Domain.Pricing;

/// <summary>
/// One saved choice for a document type, old and new values side by side (BR-E20). Rows are only ever added:
/// the database rejects updates and deletes. A null fee means no price (not taken).
/// </summary>
public sealed class DocumentTypeOfferChange
{
    private DocumentTypeOfferChange() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid ExpertProfileId { get; private set; }
    public string ServiceCode { get; private set; } = default!;
    public string DocumentType { get; private set; } = default!;
    public long? OldFee { get; private set; }
    public long? NewFee { get; private set; }
    public bool OldAccepting { get; private set; }
    public bool NewAccepting { get; private set; }
    public Guid ChangedBy { get; private set; }
    public DateTimeOffset ChangedAt { get; private set; }

    internal static DocumentTypeOfferChange Record(
        DocumentTypeOffer type,
        long? oldFee,
        bool oldAccepting,
        Guid actorUserId,
        DateTimeOffset now
    ) =>
        new()
        {
            ExpertProfileId = type.ExpertProfileId,
            ServiceCode = type.ServiceCode,
            DocumentType = type.DocumentType,
            OldFee = oldFee,
            NewFee = type.Fee,
            OldAccepting = oldAccepting,
            NewAccepting = type.Accepting,
            ChangedBy = actorUserId,
            ChangedAt = now,
        };
}
