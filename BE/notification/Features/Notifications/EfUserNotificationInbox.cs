using Caps.Notification.Data;
using Caps.Notification.Entities;
using Microsoft.EntityFrameworkCore;

namespace Caps.Notification.Features.Notifications;

/// <summary>EF Core implementation of <see cref="IUserNotificationInbox"/> backed by <see cref="NotificationDbContext"/>.</summary>
public sealed class EfUserNotificationInbox(NotificationDbContext db) : IUserNotificationInbox
{
    public async Task<bool> TryAddAsync(UserNotification notification, CancellationToken ct)
    {
        if (await db.Notifications.AnyAsync(x => x.SourceEventId == notification.SourceEventId, ct))
        {
            return false;
        }

        db.Notifications.Add(notification);
        await db.SaveChangesAsync(ct);
        return true;
    }
}
