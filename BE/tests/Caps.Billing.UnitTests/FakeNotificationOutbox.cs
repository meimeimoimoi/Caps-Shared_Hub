using Caps.Billing.Application.Abstractions;
using Caps.Contracts;

namespace Caps.Billing.UnitTests;

/// <summary>Keeps the payout notices a handler enqueued, in order.</summary>
internal sealed class FakeNotificationOutbox : IBillingNotificationOutbox
{
    public List<ExpertPayoutNoticeEvent> Sent { get; } = [];

    public List<PayoutDigestEvent> Digests { get; } = [];

    public List<ExpertBankAccountRejectedEvent> Rejections { get; } = [];

    public void Enqueue(ExpertBankAccountRejectedEvent message, DateTimeOffset now) =>
        Rejections.Add(message);

    public List<ClientRefundAccountRejectedEvent> ClientRejections { get; } = [];

    public void Enqueue(ClientRefundAccountRejectedEvent message, DateTimeOffset now) =>
        ClientRejections.Add(message);

    public void Enqueue(ExpertPayoutNoticeEvent message, DateTimeOffset now) => Sent.Add(message);

    public List<AuditRecordedEvent> Audits { get; } = [];

    public void Enqueue(AuditRecordedEvent message, DateTimeOffset now) => Audits.Add(message);

    public void Enqueue(PayoutDigestEvent message, DateTimeOffset now) => Digests.Add(message);

    public List<CaseFeePaidEvent> CaseFees { get; } = [];

    public void Enqueue(CaseFeePaidEvent message, DateTimeOffset now) => CaseFees.Add(message);
}
