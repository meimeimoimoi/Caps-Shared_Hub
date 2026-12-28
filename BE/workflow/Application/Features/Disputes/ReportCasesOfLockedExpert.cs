using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;

namespace Caps.Workflow.Application.Features.Disputes;

/// <summary>An admin locked an account that may have accepted cases as an expert.</summary>
public sealed record ReportCasesOfLockedExpertCommand(Guid ExpertUserId, Guid AdminUserId);

/// <summary>
/// Files one report per case that now waits for someone who cannot sign in, so an admin closes it with a full refund
/// or unlocks the expert; nothing closes by itself (2026-12-21). Safe to run again: a case already reported is skipped.
/// </summary>
// ponytail: the same admin locking the expert a second time during one case adds no new report; reopen the closed
// one if that ever happens
public sealed class ReportCasesOfLockedExpertHandler(
    IExpertReportRepository reports,
    IExpertContacts experts,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<ReportCasesOfLockedExpertCommand>
{
    public async Task HandleAsync(ReportCasesOfLockedExpertCommand command, CancellationToken ct)
    {
        foreach (var reviewCase in await reports.ListStuckAsync(command.ExpertUserId, ct))
        {
            if (await reports.ExistsAsync(reviewCase.Id, command.AdminUserId, ct))
            {
                continue;
            }
            var report = reviewCase.ReportLockedExpert(command.AdminUserId, clock.GetUtcNow());
            reports.Add(report);
            var (name, email) = await experts.FindAsync(reviewCase.ExpertProfileId, ct);
            await events.ExpertReportedAsync(reviewCase, report, name, email, ct);
        }
        await unitOfWork.SaveChangesAsync(ct);
    }
}
