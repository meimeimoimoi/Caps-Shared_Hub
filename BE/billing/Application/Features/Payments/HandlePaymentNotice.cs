using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.Common;
using Caps.Common.Application;
using Caps.Common.Domain;

namespace Caps.Billing.Application.Features.Payments;

/// <summary>A raw notification body posted by the payment provider (webhook).</summary>
public sealed record HandlePaymentNoticeCommand(string Body);

/// <summary>
/// Credits the wallet once per paid order (see <see cref="TopupCrediting"/>). Unknown orders (such as the
/// provider's test notification) are acknowledged and ignored.
/// </summary>
public sealed class HandlePaymentNoticeHandler(IPaymentGateway gateway, ITopupCrediting crediting)
    : ICommandHandler<HandlePaymentNoticeCommand>
{
    public async Task HandleAsync(HandlePaymentNoticeCommand command, CancellationToken ct)
    {
        var notice = gateway.ReadNotice(command.Body);
        if (!notice.Paid)
            return;
        // The notice's amount is one transfer; the lookup's is all that was paid (amountPaid), the same figure the
        // poll and the job use. Unreachable or unknown: the pending check credits it within a minute (2026-12-30)
        PaymentNotice paid;
        try
        {
            paid = await gateway.FindPaymentAsync(notice.OrderCode, ct);
        }
        catch (AppException)
        {
            return;
        }
        if (paid.Paid)
            await crediting.CreditAsync(paid, ct);
    }
}
