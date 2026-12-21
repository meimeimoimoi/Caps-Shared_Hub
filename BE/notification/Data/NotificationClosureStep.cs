using Caps.Common.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Caps.Notification.Data;

/// <summary>Processes only the service-owned data of the paired synthetic account.</summary>
public sealed class NotificationClosureStep(NotificationDbContext db) : IFixtureClosureStep
{
    public string Service => "Notification";

    public async Task<FixtureReceipt> ProcessAsync(Guid subject, CancellationToken ct)
    {
        await db.Notifications.Where(n => n.UserId == subject).ExecuteDeleteAsync(ct);
        return new("Confirmed", "InboxClearedAuditSeparate");
    }
}
