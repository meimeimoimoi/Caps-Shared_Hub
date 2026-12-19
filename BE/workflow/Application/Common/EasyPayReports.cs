using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Common;

/// <summary>
/// Tells staff when an expert is paid again and again without giving a result: the client went silent on a
/// question, or the result was "cannot verify". Money and violation points do not change.
/// </summary>
public sealed class EasyPayReports(
    IExpertReportRepository reports,
    IExpertContacts experts,
    IReviewCaseEvents events,
    TimeProvider clock
)
{
    /// <summary>Call after the money moved and before saving; does nothing for any other ending.</summary>
    public async Task ReportIfRepeatedAsync(ReviewCase reviewCase, CancellationToken ct)
    {
        if (reviewCase.EasyPayKind is not { } kind)
        {
            return;
        }
        var now = clock.GetUtcNow();
        var earlier = await reports.ListEasyPaidAsync(
            reviewCase.ExpertUserId,
            kind,
            now.AddDays(-ReviewCase.EasyPayDays),
            ct
        );
        // A case holds one report (unique index): when the client already filed one, staff look at this case anyway
        if (
            earlier.Count + 1 < ReviewCase.EasyPayCount
            || await reports.FindByCaseAsync(reviewCase.Id, ct) is not null
        )
        {
            return;
        }
        var report = reviewCase.ReportEasyPay(earlier, now);
        reports.Add(report);
        var (name, email) = await experts.FindAsync(reviewCase.ExpertProfileId, ct);
        await events.ExpertReportedAsync(reviewCase, report, name, email, ct);
    }
}
