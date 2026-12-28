using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.Claims;

/// <summary>The admin queue of running claims, or with Closed the refused and ended ones.</summary>
public sealed record ListClaimsQuery(bool Closed = false);

/// <summary>Running claims oldest first; ended ones newest first.</summary>
public sealed class ListClaimsHandler(
    ICompensationClaimRepository claims,
    WorkCalendar? calendar = null
) : IQueryHandler<ListClaimsQuery, AdminClaimResponse[]>
{
    public async Task<AdminClaimResponse[]> HandleAsync(ListClaimsQuery query, CancellationToken ct)
    {
        var rows = await claims.ListAsync(!query.Closed, ct);
        return [.. rows.Select(x => ToResponse(x.Claim, x.Case, calendar))];
    }

    internal static AdminClaimResponse ToResponse(
        CompensationClaim claim,
        ReviewCase c,
        WorkCalendar? calendar
    ) =>
        new(
            c.Id.ToString(),
            c.RequesterEmail,
            c.RequesterUserId.ToString(),
            c.ExpertUserId.ToString(),
            c.Fee,
            ClaimResponse.From(claim, calendar)
        );
}
