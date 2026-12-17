using Caps.Notification.Entities;

namespace Caps.Notification.Features.Realtime;

/// <summary>Pushes newly stored in-app notifications to connected clients in real time.</summary>
public interface INotificationPush
{
    /// <summary>Notifies the recipient's active tabs that a new notification was stored.</summary>
    Task CreatedAsync(UserNotification notification, CancellationToken ct);
}
