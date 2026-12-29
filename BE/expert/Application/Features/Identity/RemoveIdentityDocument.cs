using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Applications;

namespace Caps.Expert.Application.Features.Identity;

/// <summary>Erases the applicant's unsent identity image of one kind and keeps the deletion receipt.</summary>
public sealed record RemoveIdentityDocumentCommand(Applicant Applicant, string Kind);

/// <summary>EVIDENCE_LOCKED once the image was submitted; it then leaves only with the review.</summary>
public sealed class RemoveIdentityDocumentHandler(
    IApplicantLock locks,
    IApplicationLoader loader,
    IIdentityDocumentRepository identity,
    IIdentityDocumentStorage storage,
    IApplicationDescriber describer,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IRealtimeNotifier realtime,
    IAuditTrail? audit = null
) : ICommandHandler<RemoveIdentityDocumentCommand, ExpertApplicationResponse>
{
    public async Task<ExpertApplicationResponse> HandleAsync(
        RemoveIdentityDocumentCommand command,
        CancellationToken ct
    )
    {
        command.Applicant.EnsureVerified();
        var kind = command.Kind.Trim().ToUpperInvariant();
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        await locks.AcquireAsync(command.Applicant.UserId, ct);
        var (profile, application) = await loader.GetCurrentAsync(command.Applicant.UserId, ct);
        application.EnsureAcceptsFile(false);
        var document =
            (await identity.ListTrackedAsync(application.Id, ct)).LastOrDefault(x =>
                x.Kind == kind && !x.IsErased
            ) ?? throw ExpertErrors.EvidenceNotFound();
        if (!document.CanRemove || await identity.IsHeldAsync(document.Id, ct))
            throw ExpertErrors.EvidenceLocked();
        var now = clock.GetUtcNow();
        await storage.DeleteAsync(document.StorageKey, ct);
        document.MarkErased(IdentityDocument.EraseReasons.Removed, now);
        application.Touch(now);
        audit?.Record(
            "EXPERT_APPLICATION",
            application.Id,
            "IDENTITY_REMOVED",
            command.Applicant.UserId,
            clock.GetUtcNow(),
            new { versionId = document.Id, result = "SUCCESS" }
        );
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await realtime.ChangedAsync(
            ExpertRealtimeTopics.Applications,
            [command.Applicant.UserId],
            [Permission.ExpertReview],
            ct
        );
        return await describer.DescribeAsync(command.Applicant, profile, application, ct);
    }
}
