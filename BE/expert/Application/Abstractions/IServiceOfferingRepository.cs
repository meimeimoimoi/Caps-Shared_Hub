using Caps.Expert.Domain.Pricing;
using Caps.Expert.Domain.Profiles;

namespace Caps.Expert.Application.Abstractions;

/// <summary>The services experts sell, their prices and the price history.</summary>
public interface IServiceOfferingRepository
{
    /// <summary>The expert's offering for the service, tracked for changes.</summary>
    Task<ServiceOffering?> FindAsync(Guid profileId, string serviceCode, CancellationToken ct);

    /// <summary>Offerings of these experts, untracked.</summary>
    Task<IReadOnlyList<ServiceOffering>> ListAsync(
        IReadOnlyCollection<Guid> profileIds,
        CancellationToken ct
    );

    /// <summary>Every offering of the service with its expert, limited to experts who have a contact email.</summary>
    Task<IReadOnlyList<(ServiceOffering Offering, ExpertProfile Expert)>> ListByServiceAsync(
        string serviceCode,
        CancellationToken ct
    );

    /// <summary>
    /// Offerings priced outside the range, with their expert and service name, limited to experts who have a
    /// contact email.
    /// </summary>
    Task<
        IReadOnlyList<(ServiceOffering Offering, ExpertProfile Expert, string ServiceName)>
    > ListPricedOutsideAsync(long minFee, long maxFee, CancellationToken ct);

    /// <summary>Saved prices of the expert's offering for the service, most recent first.</summary>
    Task<IReadOnlyList<ServiceOfferingChange>> ListChangesAsync(
        Guid profileId,
        string serviceCode,
        CancellationToken ct
    );

    void Add(ServiceOffering offering);

    void AddChange(ServiceOfferingChange change);

    /// <summary>The expert's choice for one document type of the service, tracked for changes.</summary>
    Task<DocumentTypeOffer?> FindTypeAsync(
        Guid profileId,
        string serviceCode,
        string documentType,
        CancellationToken ct
    );

    /// <summary>Document type choices of these experts, untracked.</summary>
    Task<IReadOnlyList<DocumentTypeOffer>> ListTypesAsync(
        IReadOnlyCollection<Guid> profileIds,
        CancellationToken ct
    );

    void AddType(DocumentTypeOffer type);

    /// <summary>
    /// Experts taking the document type (accepting it at a price), with their choice, untracked, limited to experts
    /// who have a contact email.
    /// </summary>
    Task<IReadOnlyList<(DocumentTypeOffer Type, ExpertProfile Expert)>> ListTakingTypeAsync(
        string documentType,
        CancellationToken ct
    );

    /// <summary>Saved document type choices of the expert's offering for the service, most recent first.</summary>
    Task<IReadOnlyList<DocumentTypeOfferChange>> ListTypeChangesAsync(
        Guid profileId,
        string serviceCode,
        CancellationToken ct
    );

    void AddTypeChange(DocumentTypeOfferChange change);
}
