using System.Globalization;
using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.Common;
using Caps.Billing.Domain;
using Caps.Common.Application;
using Caps.Common.Domain;

namespace Caps.Billing.Application.Features.Payments;

/// <summary>Asks the provider about recent pending payments, run by the pending payment job.</summary>
public sealed record CheckPendingPaymentsCommand;

/// <summary>
/// Credits a paid order even when nobody is polling it: the webhook cannot reach a local server, and the client may
/// close the QR dialog after paying. Looks back a little past the link lifetime so a transfer made just before expiry
/// is still caught. Crediting is idempotent, so a webhook or a poll running at the same time is harmless.
/// </summary>
public sealed class CheckPendingPaymentsHandler(
    IPaymentTransactionRepository payments,
    IPaymentGateway gateway,
    ITopupCrediting crediting,
    TimeProvider clock
) : ICommandHandler<CheckPendingPaymentsCommand>
{
    private static readonly TimeSpan Grace = TimeSpan.FromMinutes(5);

    public async Task HandleAsync(CheckPendingPaymentsCommand command, CancellationToken ct)
    {
        var since = clock.GetUtcNow() - PaymentRules.LinkLifetime - Grace;
        foreach (var payment in await payments.ListPendingSinceAsync(since, ct))
        {
            try
            {
                var notice = await gateway.FindPaymentAsync(
                    long.Parse(payment.OrderCode, CultureInfo.InvariantCulture),
                    ct
                );
                if (notice.Paid)
                    await crediting.CreditAsync(notice, ct);
                else if (notice.ProviderStatus is "CANCELLED" or "EXPIRED")
                    await payments.ClearCheckoutAsync(payment.Id, ct);
            }
            catch (AppException e) when (e.Type == ErrorType.Unavailable)
            {
                // PayOS unreachable for this order; the next run asks again
            }
        }
    }
}
