using Caps.Billing.Application.Abstractions;

namespace Caps.Billing.Application.Common;

/// <summary>Credits the wallet for a paid top-up exactly once, whoever learns about the payment first.</summary>
public interface ITopupCrediting
{
    /// <summary>
    /// Expects a notice the provider reported as paid. Unknown orders and payments already closed are ignored, and
    /// so is too small an amount, as the rest may follow until the link ends. Money paid on top, or for a case
    /// already paid, goes back to the client by bank.
    /// </summary>
    Task CreditAsync(PaymentNotice notice, CancellationToken ct);

    /// <summary>
    /// The link ended: everything the provider received on it, beyond what was credited and what already went back,
    /// goes back to the client by bank. Expects the provider's total for the order, never one transfer's amount.
    /// Safe to repeat, so money that arrives after the link was closed is found by asking again.
    /// </summary>
    Task SendBackUncreditedAsync(PaymentNotice notice, CancellationToken ct);
}
