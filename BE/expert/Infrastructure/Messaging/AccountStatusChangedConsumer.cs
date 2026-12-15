using Caps.Contracts;
using Caps.Expert.Infrastructure.Persistence;
using MassTransit;
using Microsoft.EntityFrameworkCore;

namespace Caps.Expert.Infrastructure.Messaging;

/// <summary>
/// Keeps the expert profile's copy of the account status in sync with auth, so the Marketplace only lists
/// ACTIVE accounts (BR-M01). Accounts without an expert profile are ignored.
/// </summary>
public sealed class AccountStatusChangedConsumer(ExpertDbContext db)
    : IConsumer<AccountStatusChangedEvent>
{
    public async Task Consume(ConsumeContext<AccountStatusChangedEvent> context)
    {
        var m = context.Message;
        await using var transaction = await db.Database.BeginTransactionAsync(
            context.CancellationToken
        );
        var profile = await db
            .ExpertProfiles.FromSqlInterpolated(
                $"SELECT * FROM expert.expert_profile WHERE user_id = {m.UserId} FOR UPDATE"
            )
            .SingleOrDefaultAsync(context.CancellationToken);
        if (profile == null)
            return;
        profile.RecordAccountStatus(m.Status, m.ChangedAt);
        await db.SaveChangesAsync(context.CancellationToken);
        await transaction.CommitAsync(context.CancellationToken);
    }
}
