using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Profiles;
using Caps.Expert.Domain.Qualifications;

namespace Caps.Expert.Application.Features.Violations;

/// <summary>Workflow reported a review case that counts against the expert.</summary>
public sealed record RecordViolationCommand(
    Guid ExpertUserId,
    Guid ReviewCaseId,
    string Kind,
    DateTimeOffset OccurredAt
);

/// <summary>
/// Stores the violation once per case and count (delivery, complaint). When the points reach a limit (6 hides, 9 suspends), tells the expert at
/// once from when it applies, ViolationRules.NoticeDays later; a violation during the wait is told again, also to
/// the operations inbox. SuspendForViolations does the suspending.
/// </summary>
public sealed class RecordViolationHandler(
    IExpertProfileRepository profiles,
    IQualificationRepository qualifications,
    IExpertViolations violations,
    IApplicantLock locks,
    IServiceAccessNotifier notifier,
    IAuditTrail audit,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<RecordViolationCommand>
{
    public async Task HandleAsync(RecordViolationCommand command, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        await locks.AcquireAsync(command.ExpertUserId, ct);
        var profile = await profiles.FindByUserAsync(command.ExpertUserId, ct);
        if (profile == null)
        {
            return;
        }
        var violation = ExpertViolation.Record(
            command.ReviewCaseId,
            profile.Id,
            command.Kind,
            command.OccurredAt
        );
        // A redelivered event changes nothings
        if (!await violations.AddAsync(violation, ct))
        {
            return;
        }
        await NoticeAsync(profile.Id, command.Kind, clock.GetUtcNow(), ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    private async Task NoticeAsync(
        Guid profileId,
        string kind,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        var all = await violations.ListAsync(profileId, ct);
        var hideFrom = ViolationRules.RestrictedFrom(all, ViolationRules.HideAt, now);
        if (hideFrom == null)
        {
            return;
        }
        var points = all.Where(v => v.CountsAt(now)).Sum(v => v.Points);
        foreach (var latest in await qualifications.ListLatestByProfileAsync(profileId, ct))
        {
            if (latest.Status != QualificationStatus.ApprovedForService)
            {
                continue;
            }
            var suspendFrom = ViolationRules.RestrictedFrom(
                all,
                ViolationRules.SuspendAt,
                now,
                await qualifications.ApprovedAtAsync(latest.Id, ct)
            );
            // Already in force: nothing left to announce
            if ((suspendFrom ?? hideFrom) is not { } from || from <= now)
            {
                continue;
            }
            var (change, effect) =
                suspendFrom != null
                    ? ("SUSPEND_NOTICE", "Sẽ tạm ngưng")
                    : ("HIDE_NOTICE", "Sẽ bị ẩn khỏi Marketplace");
            var note =
                $"{effect} từ {from.ToOffset(StatMonths.VietnamOffset):HH:mm 'ngày' dd/MM/yyyy}: {points} điểm vi phạm "
                + $"trong {ViolationRules.WindowDays} ngày, vi phạm mới nhất là {Describe(kind)}. Hồ sơ đang làm vẫn "
                + "phải giao và vẫn được trả phí; rút hoặc không giao sẽ bị cộng thêm điểm.";
            // The list is read-only; load the row with its profile for the notifier. The event is not stored:
            // the status has not changed yet
            var qualification = (await qualifications.FindWithProfileAsync(latest.Id, ct))!;
            var told = QualificationEvent.Record(
                latest.Id,
                SystemActor.UserId,
                latest.Status,
                latest.Status,
                note,
                now
            );
            await notifier.EnqueueAsync(qualification, told, change, ct);
            // Proof of the notice and its date
            audit.Record(
                AuditActions.Qualification,
                latest.Id,
                AuditActions.RestrictionNoticed,
                SystemActor.UserId,
                now,
                new
                {
                    serviceCode = latest.ServiceCode,
                    change,
                    from,
                    points,
                }
            );
        }
    }

    private static string Describe(string kind) =>
        kind switch
        {
            "NO_RESPONSE" => "không trả lời yêu cầu trong hạn",
            "LATE" => "giao trễ",
            "FIX_IGNORED" => "không trả lời yêu cầu sửa trong hạn",
            "WITHDREW" => "báo không thể hoàn thành hồ sơ đã nhận",
            "DISPUTE_UPHELD" => "khiếu nại của khách được chấp nhận",
            _ => "không giao hồ sơ",
        };
}
