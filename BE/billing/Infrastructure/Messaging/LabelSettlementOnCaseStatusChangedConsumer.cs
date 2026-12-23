using Caps.Billing.Infrastructure.Persistence;
using Caps.Contracts;
using MassTransit;
using Microsoft.EntityFrameworkCore;

namespace Caps.Billing.Infrastructure.Messaging;

/// <summary>
/// Records where a settled case's money came from (the service and the rule behind the split) for the revenue
/// page. The workflow publishes the step after billing settled it, so the settlement is already there; a step
/// before any settlement changes nothing. Its own queue, apart from the notification service's consumer.
/// </summary>
public sealed class LabelSettlementOnCaseStatusChangedConsumer(BillingDbContext db)
    : IConsumer<ReviewCaseStatusChangedEvent>
{
    // ponytail: last message wins; a step delivered out of order could restore an older outcome. Compare
    // OccurredAt (a new column) if that is ever seen.
    public async Task Consume(ConsumeContext<ReviewCaseStatusChangedEvent> context)
    {
        var m = context.Message;
        var outcome = m.RefundReason ?? "COMPLETED";
        await db
            .Settlements.Where(x => x.ReviewCaseId == m.ReviewCaseId)
            .ExecuteUpdateAsync(
                s =>
                    s.SetProperty(x => x.ServiceCode, x => m.ServiceCode ?? x.ServiceCode)
                        .SetProperty(x => x.Outcome, outcome),
                context.CancellationToken
            );
    }
}
