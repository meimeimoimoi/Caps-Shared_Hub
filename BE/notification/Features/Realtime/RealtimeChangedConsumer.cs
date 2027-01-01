using Caps.Contracts;
using MassTransit;
using Microsoft.AspNetCore.SignalR;

namespace Caps.Notification.Features.Realtime;

/// <summary>Pushes a <see cref="RealtimeChangedEvent"/> from any service to the accounts and permission groups it names.</summary>
public sealed class RealtimeChangedConsumer(
    IHubContext<NotificationHub> hub,
    NotificationConnections connections
) : IConsumer<RealtimeChangedEvent>
{
    public const string Method = "changed";

    public async Task Consume(ConsumeContext<RealtimeChangedEvent> context)
    {
        var m = context.Message;
        var ct = context.CancellationToken;
        var payload = new { m.Topic };
        var recipients = await connections.AuthorizedAsync(
            m.UserIds,
            m.Permissions,
            ct,
            m.Topic == "privacy.announcement"
        );
        if (recipients.Count > 0)
            await hub.Clients.Clients(recipients).SendAsync(Method, payload, ct);
    }
}
