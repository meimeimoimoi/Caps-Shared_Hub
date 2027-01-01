using System.Globalization;
using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.Common;
using Caps.Billing.Domain;
using Caps.Common.Application;
using Caps.Common.Domain;

namespace Caps.Billing.Application.Features.Payments;

/// <summary>
/// Asks the provider about recent pending payments, run by the pending payment job; with <paramref name="Closed"/>
/// about recent closed ones instead, for money that arrived too late.
/// </summary>
public sealed record CheckPendingPaymentsCommand(bool Closed = false);

/// <summary>
/// Credits a paid order even when nobody is polling it: the webhook cannot reach a local server, and the client may
/// close the QR dialog after paying. A little past its lifetime an unpaid link is closed, so each order is asked about
/// only until then, and a part payment goes back to the client; looking back a day covers an outage. Crediting is idempotent, so a webhook or a poll running at the same time is harmless.
/// </summary>
public sealed class CheckPendingPaymentsHandler(
    IPaymentTransactionRepository payments,
    IPaymentGateway gateway,
    ITopupCrediting crediting,
    TimeProvider clock
) : ICommandHandler<CheckPendingPaymentsCommand>
{
    private static readonly TimeSpan Grace = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan LookBack = TimeSpan.FromDays(1);

    // A bank transfer a client makes days late (a scheduled or held transfer) still comes back (2026-12-30: 3 -> 30)
    // ponytail: money arriving later than this is only visible in PayOS
    private static readonly TimeSpan ClosedLookBack = TimeSpan.FromDays(30);

    // PayOS cut off a burst of about 30 lookups on 2026-12-20
    // ponytail: one second per closed order, and the pending check waits meanwhile; give the hourly sweep its own
    // job, or skip orders closed long ago, if thirty days ever hold more than a few hundred
    private static readonly TimeSpan ClosedPause = TimeSpan.FromSeconds(1);

    public async Task HandleAsync(CheckPendingPaymentsCommand command, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var since = now - (command.Closed ? ClosedLookBack : LookBack);
        var found = await payments.ListSinceAsync(since, command.Closed, ct);
        foreach (var (index, payment) in found.Index())
        {
            if (command.Closed && index > 0)
            {
                await Task.Delay(ClosedPause, ct);
            }
            try
            {
                var notice = await gateway.FindPaymentAsync(
                    long.Parse(payment.OrderCode, CultureInfo.InvariantCulture),
                    ct
                );
                if (
                    notice.Paid
                    && notice.Amount >= payment.Amount
                    && payment.Status is PaymentStatus.Pending or PaymentStatus.Failed
                )
                {
                    await crediting.CreditAsync(notice, ct);
                }
                else
                {
                    if (notice.ProviderStatus is "CANCELLED" or "EXPIRED")
                    {
                        await payments.ClearCheckoutAsync(payment.Id, ct);
                    }
                    // What arrived after the link ended, or short of the amount, goes back by bank
                    if (now >= payment.CreatedAt + PaymentRules.LinkLifetime + Grace)
                    {
                        await crediting.SendBackUncreditedAsync(notice, ct);
                    }
                }
            }
            catch (AppException)
            {
                // PayOS unreachable or no clear answer: only this order waits, never the ones after it
            }
        }
    }
}
