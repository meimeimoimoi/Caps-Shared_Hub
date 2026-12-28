using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Profiles;
using Caps.Expert.Domain.Qualifications;

namespace Caps.Expert.Application.Features.Violations;

/// <summary>The notice of an expert with 9 points or more may have run out (asked by the hourly job).</summary>
public sealed record SuspendForViolationsCommand(Guid ExpertProfileId);

/// <summary>
/// Suspends every approved service whose notice has run out, which refunds waiting requests (workflow) and emails
/// the expert (notification). A service an admin reinstated is suspended again only for a violation after that,
/// with its own notice; only an admin reinstates. Safe to run again: a suspended service is skipped.
/// </summary>
public sealed class SuspendForViolationsHandler(
    IExpertProfileRepository profiles,
    IQualificationRepository qualifications,
    IExpertViolations violations,
    IApplicantLock locks,
    IServiceAccessNotifier notifier,
    IAuditTrail audit,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<SuspendForViolationsCommand>
{
    public async Task HandleAsync(SuspendForViolationsCommand command, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var profile = await profiles.FindAsync(command.ExpertProfileId, ct);
        if (profile == null)
        {
            return;
        }
        // Read after the lock: an excuse or another run may have changed the picture
        await locks.AcquireAsync(profile.UserId, ct);
        var now = clock.GetUtcNow();
        var all = await violations.ListAsync(profile.Id, ct);
        var points = all.Where(v => v.CountsAt(now)).Sum(v => v.Points);
        var note =
            $"Tạm ngưng hoạt động: {points} điểm vi phạm trong {ViolationRules.WindowDays} ngày.";
        foreach (var latest in await qualifications.ListLatestByProfileAsync(profile.Id, ct))
        {
            if (
                latest.Status != QualificationStatus.ApprovedForService
                || ViolationRules.RestrictedFrom(
                    all,
                    ViolationRules.SuspendAt,
                    now,
                    await qualifications.ApprovedAtAsync(latest.Id, ct)
                )
                    is not { } from
                || from > now
            )
            {
                continue;
            }
            // The list is read-only; load the tracked row with its profile for the notifier
            var qualification = (await qualifications.FindWithProfileAsync(latest.Id, ct))!;
            var changed = qualification.ChangeServiceAccess(
                SystemActor.UserId,
                ServiceAccessAction.Suspend,
                note,
                now
            );
            qualifications.AddEvent(changed);
            await notifier.EnqueueAsync(qualification, changed, "SUSPENDED", ct);
            audit.Record(
                AuditActions.Qualification,
                qualification.Id,
                AuditActions.ServiceSuspended,
                SystemActor.UserId,
                now,
                new { serviceCode = qualification.ServiceCode, note }
            );
        }
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }
}
