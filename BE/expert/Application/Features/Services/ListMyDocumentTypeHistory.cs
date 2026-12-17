using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.DTOs.Responses;

namespace Caps.Expert.Application.Features.Services;

/// <summary>The signed-in expert and the service whose document type choices are listed.</summary>
public sealed record ListMyDocumentTypeHistoryQuery(Guid UserId, string ServiceCode);

/// <summary>Lists every document type choice the expert saved for the service, most recent first.</summary>
public sealed class ListMyDocumentTypeHistoryHandler(
    IExpertProfileRepository profiles,
    IServiceOfferingRepository offerings
) : IQueryHandler<ListMyDocumentTypeHistoryQuery, IReadOnlyList<DocumentTypeOfferChangeResponse>>
{
    public async Task<IReadOnlyList<DocumentTypeOfferChangeResponse>> HandleAsync(
        ListMyDocumentTypeHistoryQuery query,
        CancellationToken ct
    )
    {
        var profile = await profiles.FindByUserAsync(query.UserId, ct);
        if (profile == null)
            return [];
        var code = query.ServiceCode.Trim().ToUpperInvariant();
        var changes = await offerings.ListTypeChangesAsync(profile.Id, code, ct);
        return changes
            .Select(x => new DocumentTypeOfferChangeResponse(
                x.DocumentType,
                x.OldFee,
                x.NewFee,
                x.OldAccepting,
                x.NewAccepting,
                x.ChangedAt
            ))
            .ToList();
    }
}
