using System.Net.Http.Json;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;
using Microsoft.Extensions.Logging;

namespace Caps.Workflow.Infrastructure.Integrations;

/// <summary>The expert service's /internal endpoints: the offer a new case freezes, and capacity slots.</summary>
public sealed class ExpertServiceClient(HttpClient http, ILogger<ExpertServiceClient> logger)
    : IExpertOfferings,
        IExpertSlots,
        IExpertRatings,
        IExpertContacts
{
    private const string Service = "expert";

    public async Task<ReviewOffer?> FindAsync(
        Guid expertProfileId,
        string serviceCode,
        CancellationToken ct,
        Guid? requesterUserId = null
    )
    {
        var query = requesterUserId is { } requester ? $"?requesterUserId={requester}" : "";
        OfferData offer;
        try
        {
            using var response = await ServiceCalls.SendAsync(
                http,
                new(
                    HttpMethod.Get,
                    $"internal/experts/{expertProfileId}/offers/{Uri.EscapeDataString(serviceCode)}{query}"
                ),
                Service,
                logger,
                ct
            );
            var body = await response.Content.ReadFromJsonAsync<Envelope<OfferData>>(ct);
            offer = body?.Data ?? throw WorkflowErrors.ServiceLinkUnavailable(Service);
        }
        catch (AppException e) when (e.Code == "EXPERT_NOT_BOOKABLE")
        {
            return null;
        }
        // ponytail: a full expert reads as not bookable (the marketplace already hides the button); accepting
        // re-checks the slot atomically, so this only spares the client a payment that would be refunded
        if (offer.FreeSlots <= 0)
        {
            return null;
        }
        return new(
            expertProfileId,
            offer.ExpertUserId,
            offer.ServiceOfferingId,
            serviceCode,
            offer.Fee,
            (short)offer.PlatformFeePercent,
            offer.TurnaroundHours,
            offer.LatePenaltyHours,
            (short)offer.LatePenaltyPercent,
            offer.LateCancelHours,
            offer.NoResponseDays,
            (short)offer.NoResponseRefundPercent,
            (short)offer.NoResponseExpertPercent,
            // An older expert service sends none: the agreed default (advisor 2026-11-20: nothing delivered = 100%)
            (short)(offer.NoDeliveryRefundPercent ?? 100),
            offer.ExpertEmail,
            offer.Fields ?? [],
            offer
                .Types?.Select(t => new DocumentTypePrice(t.DocumentType, t.Fee, t.Accepting))
                .ToArray()
        );
    }

    public async Task<int> TakeAsync(Guid expertProfileId, Guid reviewCaseId, CancellationToken ct)
    {
        using var response = await ServiceCalls.SendAsync(
            http,
            new(HttpMethod.Put, SlotPath(expertProfileId, reviewCaseId)),
            Service,
            logger,
            ct
        );
        var body = await response.Content.ReadFromJsonAsync<Envelope<SlotData>>(ct);
        return body?.Data?.FreeSlots ?? throw WorkflowErrors.ServiceLinkUnavailable(Service);
    }

    public async Task ReleaseAsync(Guid expertProfileId, Guid reviewCaseId, CancellationToken ct)
    {
        using var response = await ServiceCalls.SendAsync(
            http,
            new(HttpMethod.Delete, SlotPath(expertProfileId, reviewCaseId)),
            Service,
            logger,
            ct
        );
    }

    public async Task RecordAsync(
        Guid expertProfileId,
        Guid reviewCaseId,
        short stars,
        CancellationToken ct
    )
    {
        using var response = await ServiceCalls.SendAsync(
            http,
            new(HttpMethod.Put, $"internal/experts/{expertProfileId}/ratings/{reviewCaseId}")
            {
                Content = JsonContent.Create(new { stars }),
            },
            Service,
            logger,
            ct
        );
    }

    private static string SlotPath(Guid expertProfileId, Guid reviewCaseId) =>
        $"internal/experts/{expertProfileId}/slots/{reviewCaseId}";

    // ponytail: best effort; a report must never fail because the expert is down
    async Task<(string? Name, string? Email)> IExpertContacts.FindAsync(
        Guid expertProfileId,
        CancellationToken ct
    )
    {
        try
        {
            using var response = await ServiceCalls.SendAsync(
                http,
                new(HttpMethod.Get, $"internal/experts/{expertProfileId}/contact"),
                Service,
                logger,
                ct
            );
            var body = await response.Content.ReadFromJsonAsync<Envelope<ContactData>>(ct);
            return (body?.Data?.DisplayName, body?.Data?.ContactEmail);
        }
        catch (Exception e) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning(
                e,
                "Expert {ExpertProfileId} contact could not be read.",
                expertProfileId
            );
            return (null, null);
        }
    }

    private sealed record ContactData(string? DisplayName, string? ContactEmail);

    private sealed record Envelope<T>(T? Data);

    private sealed record SlotData(int FreeSlots);

    private sealed record TypeData(string DocumentType, long? Fee, bool Accepting);

    private sealed record OfferData(
        Guid ExpertUserId,
        Guid ServiceOfferingId,
        long Fee,
        int TurnaroundHours,
        int PlatformFeePercent,
        int LatePenaltyHours,
        int LatePenaltyPercent,
        int LateCancelHours,
        int NoResponseDays,
        int NoResponseRefundPercent,
        int NoResponseExpertPercent,
        int FreeSlots,
        int? NoDeliveryRefundPercent,
        string? ExpertEmail = null,
        string[]? Fields = null,
        TypeData[]? Types = null
    );
}
