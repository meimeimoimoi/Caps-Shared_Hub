using System.Data.Common;
using System.Runtime.CompilerServices;
using Caps.Common.Application;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;

namespace Caps.Common.Persistence;

/// <summary>Registers scoped, best-effort invalidations for asynchronous EF writes.</summary>
public static class RealtimeChanges
{
    public static void AddRealtimeChanges<TContext>(
        this IServiceCollection services,
        Action<object, Action<string, Permission>> collect,
        Action<object, Action<string, Guid>>? collectUsers = null
    )
        where TContext : DbContext
    {
        services.ConfigureDbContext<TContext>(
            (provider, options) =>
            {
                if (provider.GetService<IRealtimeNotifier>() is not { } notifier)
                    return;
                var writes = new Writes(notifier, collect, collectUsers);
                options.AddInterceptors(writes, new Commits(writes));
            }
        );
    }

    private readonly record struct Delivery(string Topic, Permission? Permission, Guid? User);

    private sealed class Writes(
        IRealtimeNotifier notifier,
        Action<object, Action<string, Permission>> collect,
        Action<object, Action<string, Guid>>? collectUsers = null
    ) : SaveChangesInterceptor
    {
        private readonly ConditionalWeakTable<
            DbTransaction,
            HashSet<Delivery>
        > pending = [];
        private readonly ConditionalWeakTable<DbContext, HashSet<Delivery>> saving = [];

        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
            DbContextEventData data,
            InterceptionResult<int> result,
            CancellationToken ct = default
        )
        {
            if (data.Context is { } db)
            {
                var batch = saving.GetOrCreateValue(db);
                batch.Clear();
                foreach (var entry in db.ChangeTracker.Entries())
                {
                    if (
                        entry.State
                        is EntityState.Added
                            or EntityState.Modified
                            or EntityState.Deleted
                    )
                    {
                        collect(
                            entry.Entity,
                            (topic, permission) => batch.Add(new(topic, permission, null))
                        );
                        collectUsers?.Invoke(
                            entry.Entity,
                            (topic, user) =>
                            {
                                if (user != Guid.Empty)
                                    batch.Add(new(topic, null, user));
                            }
                        );
                    }
                }
            }
            return new(result);
        }

        public override async ValueTask<int> SavedChangesAsync(
            SaveChangesCompletedEventData data,
            int result,
            CancellationToken ct = default
        )
        {
            if (result > 0 && data.Context is { } db && saving.TryGetValue(db, out var batch))
            {
                if (db.Database.CurrentTransaction is { } tx)
                    pending.GetOrCreateValue(tx.GetDbTransaction()).UnionWith(batch);
                else
                    await PublishAsync(batch);
            }
            return result;
        }

        public Task CommittedAsync(DbTransaction transaction)
        {
            if (!pending.TryGetValue(transaction, out var batch))
                return Task.CompletedTask;
            pending.Remove(transaction);
            return PublishAsync(batch);
        }

        private async Task PublishAsync(HashSet<Delivery> batch)
        {
            foreach (var group in batch.GroupBy(x => x.Topic))
            {
                await notifier.ChangedAsync(
                    group.Key,
                    group.Where(x => x.User.HasValue).Select(x => x.User!.Value).ToArray(),
                    group.Where(x => x.Permission.HasValue).Select(x => x.Permission!.Value).ToArray(),
                    CancellationToken.None
                );
            }
        }
    }

    private sealed class Commits(Writes writes) : DbTransactionInterceptor
    {
        public override Task TransactionCommittedAsync(
            DbTransaction transaction,
            TransactionEndEventData data,
            CancellationToken ct = default
        ) => writes.CommittedAsync(transaction);
    }
}
