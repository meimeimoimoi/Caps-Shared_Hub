using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;

namespace Caps.Expert.Application.Features.Identity;

/// <summary>Shows the applicant their own identity image of one kind before it is sent.</summary>
public sealed record OpenMyIdentityDocumentQuery(Guid UserId, string Kind);

/// <summary>EVIDENCE_NOT_FOUND once submitted: after that only the reviewer holding the claim may open it.</summary>
public sealed class OpenMyIdentityDocumentHandler(
    IApplicationLoader loader,
    IIdentityDocumentRepository identity,
    IIdentityDocumentStorage storage,
    TimeProvider clock
) : IQueryHandler<OpenMyIdentityDocumentQuery, ExpertEvidenceFile>
{
    public async Task<ExpertEvidenceFile> HandleAsync(
        OpenMyIdentityDocumentQuery query,
        CancellationToken ct
    )
    {
        var kind = query.Kind.Trim().ToUpperInvariant();
        var (_, application) = await loader.GetCurrentAsync(query.UserId, ct);
        var now = clock.GetUtcNow();
        var document =
            (await identity.ListAsync(application.Id, ct)).LastOrDefault(x =>
                x.Kind == kind && x.CanRemove && x.CountsAt(now)
            ) ?? throw ExpertErrors.EvidenceNotFound();
        var content = await storage.OpenAsync(document.StorageKey, ct);
        return new(content, document.ContentType, "");
    }
}
