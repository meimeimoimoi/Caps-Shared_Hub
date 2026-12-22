using System.Globalization;
using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.Common;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Billing.Domain;
using Caps.Common.Application;
using Caps.Common.Domain;

namespace Caps.Billing.Application.Features.Payments;

/// <summary>
/// Starts buying credits for <paramref name="Amount"/> VND; with a <paramref name="ReviewCaseId"/> it is that
/// case's fee, which billing holds in escrow once paid. <paramref name="PayBy"/> (the case's payment deadline)
/// ends the link sooner, so no money arrives for a case already cancelled as unpaid.
/// </summary>
public sealed record CreateTopupCommand(
    Guid UserId,
    long Amount,
    Guid? ReviewCaseId = null,
    DateTimeOffset? PayBy = null,
    string? PayerEmail = null
);

/// <summary>
/// Saves the payment before calling the provider, so a notification can always find it. If the link cannot be
/// created the payment is marked FAILED and the error is returned. A case has one payable link at a time: the older
/// ones are cancelled first, so a client who saved an old QR code does not pay twice.
/// </summary>
public sealed class CreateTopupHandler(
    IPaymentTransactionRepository payments,
    IPaymentGateway gateway,
    ITopupCrediting crediting,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<CreateTopupCommand, TopupResponse>
{
    public async Task<TopupResponse> HandleAsync(CreateTopupCommand command, CancellationToken ct)
    {
        if (command.ReviewCaseId is { } caseId)
            await CancelOlderLinksAsync(caseId, ct);
        var now = clock.GetUtcNow();
        var orderCode = NewOrderCode(now);
        var payment = command.ReviewCaseId is { } reviewCaseId
            ? PaymentTransaction.StartCaseFee(
                command.UserId,
                reviewCaseId,
                command.Amount,
                orderCode,
                now,
                command.PayerEmail
            )
            : PaymentTransaction.StartTopup(command.UserId, command.Amount, orderCode, now);
        payments.Add(payment);
        try
        {
            await unitOfWork.SaveChangesAsync(ct);
        }
        catch (UniqueConstraintException)
        {
            // Two top-ups drew the same order code in the same millisecond
            throw BillingErrors.PaymentConflict();
        }

        var expiresAt = now + PaymentRules.LinkLifetime;
        if (command.PayBy < expiresAt)
            expiresAt = command.PayBy.Value;
        PaymentLink link;
        try
        {
            link = await gateway.CreateLinkAsync(
                new PaymentLinkRequest(
                    orderCode,
                    payment.Amount,
                    command.ReviewCaseId == null
                        ? PaymentRules.TopupDescription
                        : PaymentRules.CaseFeeDescription,
                    expiresAt
                ),
                ct
            );
            payment.SetCheckout(link.CheckoutUrl, expiresAt);
        }
        catch
        {
            payment.MarkFailed();
            await unitOfWork.SaveChangesAsync(CancellationToken.None);
            throw;
        }
        await unitOfWork.SaveChangesAsync(CancellationToken.None);
        return new TopupResponse(
            payment.Id.ToString(),
            orderCode,
            payment.Amount,
            link.CheckoutUrl,
            link.QrCode,
            expiresAt,
            link.Beneficiary?.BankBin,
            link.Beneficiary?.AccountNumber,
            link.Beneficiary?.AccountName,
            link.Beneficiary?.Description
        );
    }

    private async Task CancelOlderLinksAsync(Guid reviewCaseId, CancellationToken ct)
    {
        foreach (var old in await payments.ListPendingForCaseAsync(reviewCaseId, ct))
        {
            PaymentNotice notice;
            try
            {
                notice = await gateway.FindPaymentAsync(
                    long.Parse(old.OrderCode, CultureInfo.InvariantCulture),
                    ct
                );
                if (!notice.Paid)
                    await gateway.CancelLinkAsync(notice.OrderCode, ct);
            }
            catch (AppException e) when (e.Type == ErrorType.Unavailable)
            {
                // Already ended, or PayOS is down and the new link fails as well; money that still arrives on the
                // old one is sent back (TopupCrediting). It stays PENDING until the job closes it
                continue;
            }
            if (notice.Paid && notice.Amount >= old.Amount)
            {
                await crediting.CreditAsync(notice, ct);
                throw BillingErrors.PaymentAlreadySucceeded();
            }
        }
    }

    // PayOS needs a positive integer below 2^53 (JavaScript safe integer); milliseconds * 1000 stays below it
    // until the year 2255, and the unique index on order_code catches the rare same-millisecond clash.
    private static long NewOrderCode(DateTimeOffset now) =>
        (now.ToUnixTimeMilliseconds() * 1000) + Random.Shared.Next(1000);
}
