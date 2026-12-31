using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.Claims;

/// <summary>A case's claim, for a party or (UserId null) a system admin.</summary>
public sealed record GetClaimQuery(Guid? UserId, Guid ReviewCaseId);

/// <summary>Returns the latest claim, or null; the expert sees it only once an admin has accepted its papers.</summary>
public sealed class GetClaimHandler(
    IReviewCaseRepository cases,
    ICompensationClaimRepository claims,
    WorkCalendar? calendar = null
) : IQueryHandler<GetClaimQuery, AdminClaimResponse?>
{
    public async Task<AdminClaimResponse?> HandleAsync(GetClaimQuery query, CancellationToken ct)
    {
        var reviewCase =
            await cases.FindAsync(query.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        if (query.UserId is { } userId)
        {
            reviewCase.EnsureVisibleTo(userId);
        }
        var claim = await claims.FindLatestAsync(reviewCase.Id, ct);
        var hidden =
            query.UserId == reviewCase.ExpertUserId
            && claim?.Status is CompensationClaim.Submitted or CompensationClaim.Rejected;
        if (claim is null || hidden)
        {
            return null;
        }
        var response = ListClaimsHandler.ToResponse(claim, reviewCase, calendar);
        // The client's page hides the form once the refusals are used up, instead of refusing it after typing
        if (claim.Status == CompensationClaim.Rejected)
        {
            var refused = await claims.CountRejectedAsync(reviewCase.Id, ct);
            response = response with
            {
                Claim = response.Claim with
                {
                    CanSendAgain = CompensationClaim.CanSendAgain(refused),
                },
            };
        }
        if (query.UserId is not null)
        {
            return response;
        }
        var others = await claims.ListOthersAsync(reviewCase, ct);
        return response with
        {
            Others =
            [
                .. others.Select(x => ListClaimsHandler.ToResponse(x.Claim, x.Case, calendar)),
            ],
        };
    }
}
