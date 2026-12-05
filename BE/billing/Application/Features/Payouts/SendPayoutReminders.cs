using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.Common;
using Caps.Billing.Domain;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Contracts;

namespace Caps.Billing.Application.Features.Payouts;

/// <summary>The daily payout reminders, sent by the reminder job.</summary>
public sealed record SendPayoutRemindersCommand;

/// <summary>
/// Once a day: the operations inbox gets a summary of the unsent payouts by deadline, and an expert whose payout
/// waits for a verified bank account is reminded 7, 14 and 30 days after the hold ends (advisor 2026-11-28).
/// </summary>
public sealed class SendPayoutRemindersHandler(
    IPayoutRepository payouts,
    IBillingNotificationOutbox outbox,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    WorkCalendar calendar,
    IPayoutGateway gateway
) : ICommandHandler<SendPayoutRemindersCommand>
{
    private static readonly int[] AccountReminderDays = [7, 14, 30];

    public async Task HandleAsync(SendPayoutRemindersCommand command, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var unsent = await payouts.ListUnsentAsync(ct);
        var reminded = 0;
        foreach (var payout in unsent)
        {
            // No verified account: the deadline waits; the expert is reminded on days 7, 14 and 30
            if (
                now >= payout.TransferableFrom
                && !payout.IsHeld
                && payout.ReadyAt == null
                && AccountReminderDays.Contains(PayoutSummary.DaysSinceHold(payout, now))
            )
            {
                PayoutNotices.Enqueue(outbox, payout, now, "ACCOUNT_MISSING");
                reminded++;
            }
        }
        var s = PayoutSummary.Of(unsent, now, calendar);
        // A reminder day always leaves a summary row, which is how the job knows today is done
        if (reminded + s.Overdue + s.DueSoon + s.Ready + s.WaitingForAccount + s.HeldPastReview > 0)
        {
            outbox.Enqueue(
                new PayoutDigestEvent(
                    Guid.NewGuid(),
                    s.Overdue,
                    s.OverdueAmount,
                    s.DueSoon,
                    s.Ready,
                    s.WaitingForAccount,
                    s.HeldPastReview,
                    s.AmountToSend,
                    await gateway.GetBalanceAsync(ct),
                    now,
                    UrgentOrders(unsent, now)
                ),
                now
            );
        }
        await unitOfWork.SaveChangesAsync(ct);
    }

    /// <summary>
    /// Every sendable order, earliest deadline first (at most 20). The deadline is short (2 working days) and the
    /// summary goes out once a day, so an order whose reminder time falls after this morning would otherwise first
    /// appear the day it is due.
    /// </summary>
    private PayoutDigestItem[] UrgentOrders(
        IEnumerable<PayoutTransaction> unsent,
        DateTimeOffset now
    ) =>
        [
            .. unsent
                .Where(x => !x.IsHeld && x.DueAt(calendar) != null)
                .OrderBy(x => x.DueAt(calendar))
                .Take(20)
                .Select(x => new PayoutDigestItem(
                    x.Settlement?.ReviewCaseId,
                    x.PayoutType,
                    x.Amount,
                    x.DueAt(calendar)!.Value,
                    now > x.DueAt(calendar)
                )),
        ];
}
