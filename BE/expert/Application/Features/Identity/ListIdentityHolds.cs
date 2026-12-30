using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;

namespace Caps.Expert.Application.Features.Identity;

/// <summary>Requests version metadata and hold receipts for one application.</summary>
public sealed record ListIdentityHoldsQuery(Guid ActorId, Guid ApplicationId);

/// <summary>Reads hold history without granting access to the identity store.</summary>
public sealed class ListIdentityHoldsHandler(
    IExpertApplicationRepository applications,
    IIdentityDocumentRepository documents,
    IIdentityHoldRepository holds
) : IQueryHandler<ListIdentityHoldsQuery, IReadOnlyList<IdentityVersionResponse>>
{
    public async Task<IReadOnlyList<IdentityVersionResponse>> HandleAsync(
        ListIdentityHoldsQuery query,
        CancellationToken ct
    )
    {
        var app =
            await applications.FindWithProfileAsync(query.ApplicationId, ct)
            ?? throw ExpertErrors.ApplicationNotFound();
        if (app.ExpertProfile.UserId == query.ActorId)
            throw ExpertErrors.SelfReviewNotAllowed();
        var versions = await documents.ListAsync(app.Id, ct);
        var history = (await holds.HistoryAsync(app.Id, ct)).ToLookup(h => h.DocumentId);
        return versions
            .OrderByDescending(v => v.UploadedAt)
            .Select(v => new IdentityVersionResponse(
                v.Id,
                v.Kind,
                v.UploadedAt,
                v.SubmittedAt,
                v.ErasedAt,
                history[v.Id]
                    .Select(h => new IdentityHoldResponse(
                        h.Id,
                        h.CaseCode,
                        h.Reason,
                        h.PlacedBy,
                        h.PlacedAt,
                        h.ReleasedBy,
                        h.ReleasedAt
                    ))
                    .ToList()
            ))
            .ToList();
    }
}
