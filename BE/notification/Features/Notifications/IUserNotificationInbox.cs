using Caps.Notification.Entities;

namespace Caps.Notification.Features.Notifications;

/// <summary>Idempotent storage seam for in-app notifications keyed on <see cref="UserNotification.SourceEventId"/>.</summary>
public interface IUserNotificationInbox
{
    /// <summary>Stores the notification if no row with the same source event id already exists; returns false on duplicate delivery.</summary>
    Task<bool> TryAddAsync(UserNotification notification, CancellationToken ct);
}
