using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace Caps.Notification.Features.Realtime;

/// <summary>
/// Real-time channel for every signed-in tab. Clients only listen: <see cref="NotificationPush"/> sends to one
/// account, <see cref="RealtimeChangedConsumer"/> to accounts or to everyone holding a permission.
/// </summary>
[Authorize(Policy = "AuthSession")]
public sealed class NotificationHub(NotificationConnections connections) : Hub
{
    public const string Path = "/api/v1/notifications/hub";

    /// <summary>SignalR group of the connections whose token carries this permission.</summary>
    public static string PermissionGroup(string permission) => $"permission:{permission}";

    /// <summary>Joins one group per permission claim; a token renewed with other permissions applies on reconnect.</summary>
    public override async Task OnConnectedAsync()
    {
        if (!connections.Add(Context.ConnectionId, Context.User, Context.Abort))
        {
            Context.Abort();
            return;
        }
        foreach (var claim in Context.User?.FindAll("permission") ?? [])
            await Groups.AddToGroupAsync(Context.ConnectionId, PermissionGroup(claim.Value));
        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        connections.Remove(Context.ConnectionId);
        await base.OnDisconnectedAsync(exception);
    }
}
