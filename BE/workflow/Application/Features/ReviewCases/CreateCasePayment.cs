using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>The client starts paying the case fee by bank transfer (PayOS QR).</summary>
public sealed record CreateCasePaymentCommand(Guid UserId, Guid ReviewCaseId);

/// <summary>
/// The amount is the case's frozen fee, never taken from the client. Billing holds it in escrow once PayOS
/// confirms; the client then calls pay, which finds the same hold and moves the case on.
/// </summary>
public sealed class CreateCasePaymentHandler(
    IReviewCaseRepository cases,
    IExpertOfferings offerings,
    ICaseFeePayments payments,
    TimeProvider clock
) : ICommandHandler<CreateCasePaymentCommand, CasePaymentResponse>
{
    public async Task<CasePaymentResponse> HandleAsync(
        CreateCasePaymentCommand command,
        CancellationToken ct
    )
    {
        var reviewCase =
            await cases.FindAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        reviewCase.EnsureRequester(command.UserId);
        reviewCase.EnsureCanPay(clock.GetUtcNow());
        // Suspended, unpriced or full since booking: money sent now would only come back as a manual refund
        if (
            reviewCase.ServiceCode is { } serviceCode
            && await offerings.FindAsync(reviewCase.ExpertProfileId, serviceCode, ct) is null
        )
        {
            throw WorkflowErrors.ExpertServiceUnavailable();
        }
        return await payments.CreateAsync(
            command.UserId,
            reviewCase.Id,
            reviewCase.Fee,
            reviewCase.PaymentDeadline,
            reviewCase.RequesterEmail,
            ct
        );
    }
}
