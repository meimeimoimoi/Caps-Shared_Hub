using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Applications;

namespace Caps.Expert.Application.Features.Identity;

/// <summary>A release targets a specific hold id so a delayed request cannot lift a later hold.</summary>
public sealed record ChangeIdentityHoldCommand(
    Guid ActorId,
    Guid ApplicationId,
    Guid DocumentId,
    string? CaseCode,
    Guid? ReleaseId,
    string? Reason = null
);

/// <summary>Serializes placement and release with all image deletions for the applicant.</summary>
public sealed class ChangeIdentityHoldHandler(
    IExpertApplicationRepository applications,
    IIdentityDocumentRepository documents,
    IIdentityHoldRepository holds,
    IApplicantLock locks,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IAuditTrail audit
) : ICommandHandler<ChangeIdentityHoldCommand, Guid>
{
    public async Task<Guid> HandleAsync(ChangeIdentityHoldCommand command, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var app =
            await applications.FindWithProfileAsync(command.ApplicationId, ct)
            ?? throw ExpertErrors.ApplicationNotFound();
        if (app.ExpertProfile.UserId == command.ActorId)
            throw ExpertErrors.SelfReviewNotAllowed();
        await locks.AcquireAsync(app.ExpertProfile.UserId, ct);
        var version =
            await documents.FindAsync(command.DocumentId, app.Id, ct)
            ?? throw ExpertErrors.EvidenceNotFound();
        IdentityDocumentHold hold;
        if (command.ReleaseId is { } releaseId)
        {
            var code = IdentityDocumentHold.Normalize(command.CaseCode);
            hold =
                await holds.ActiveAsync(version.Id, code, ct)
                ?? throw ExpertErrors.IdentityHoldConflict();
            if (hold.Id != releaseId)
                throw ExpertErrors.IdentityHoldConflict();
            hold.Release(code, command.ActorId, clock.GetUtcNow());
        }
        else
        {
            hold = IdentityDocumentHold.Place(
                version,
                command.Reason,
                command.ActorId,
                clock.GetUtcNow()
            );
            var history = await holds.HistoryAsync(app.Id, ct);
            if (
                history.Any(h =>
                    h.DocumentId == version.Id
                    && h.ReleasedAt == null
                    && string.Equals(h.Reason, hold.Reason, StringComparison.OrdinalIgnoreCase)
                )
            )
            {
                throw ExpertErrors.IdentityHoldConflict();
            }
            holds.Add(hold);
        }
        audit.Record(
            "EXPERT_APPLICATION",
            app.Id,
            command.ReleaseId == null ? "IDENTITY_HOLD_PLACED" : "IDENTITY_HOLD_RELEASED",
            command.ActorId,
            hold.ReleasedAt ?? hold.PlacedAt,
            new
            {
                versionId = version.Id,
                correlationId = hold.Id,
                actorRole = "SYSTEM_ADMIN",
                result = "SUCCESS",
            }
        );
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return hold.Id;
    }
}
