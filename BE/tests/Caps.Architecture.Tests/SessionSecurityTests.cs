using System.Security.Claims;
using Caps.Auth.Infrastructure.Persistence;
using Caps.Auth.Infrastructure.Security;
using Caps.Common.Application;
using Caps.Notification.Features.Realtime;

namespace Caps.Architecture.Tests;

public sealed class SessionSecurityTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 14, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task A_lost_redis_write_remains_pending_until_readback_confirms_recovery()
    {
        var store = new Store { Result = null };
        var dispatcher = new SessionRevocationDispatcher(store, new Clock());
        var entry = new SessionRevocationOutbox
        {
            UserId = Guid.NewGuid(),
            TokenVersion = 2,
            ExpiresAt = Now.AddMinutes(17),
        };
        Assert.False(await dispatcher.DeliverAsync(entry, default));
        store.Result = false;
        Assert.False(await dispatcher.DeliverAsync(entry, default));
        store.Result = true;
        Assert.True(await dispatcher.DeliverAsync(entry, default));
        Assert.Equal(3, store.Writes);
    }

    [Fact]
    public async Task An_expired_revocation_needs_no_cache_write()
    {
        var store = new Store();
        var dispatcher = new SessionRevocationDispatcher(store, new Clock());
        Assert.True(
            await dispatcher.DeliverAsync(
                new()
                {
                    UserId = Guid.NewGuid(),
                    TokenId = "token-id",
                    ExpiresAt = Now,
                },
                default
            )
        );
        Assert.Equal(0, store.Writes);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(null)]
    public async Task Revoked_or_uncheckable_connections_receive_no_private_push(bool? result)
    {
        var userId = Guid.NewGuid();
        var store = new Store { Result = false };
        var connections = new NotificationConnections(new Clock(), store);
        var aborted = false;
        Assert.True(
            connections.Add(
                "connection",
                Principal(userId, Now.AddMinutes(15)),
                () => aborted = true
            )
        );
        Assert.Equal(
            "connection",
            Assert.Single(await connections.AuthorizedAsync([userId], [], default))
        );

        store.Result = result;
        Assert.Empty(await connections.AuthorizedAsync([userId], [], default));
        Assert.True(aborted);
        store.Result = false;
        Assert.Empty(await connections.AuthorizedAsync([userId], [], default));
    }

    [Fact]
    public async Task Expired_connections_and_unrelated_recipients_cannot_receive_pushes()
    {
        var userId = Guid.NewGuid();
        var store = new Store { Result = false };
        var connections = new NotificationConnections(new Clock(), store);
        Assert.True(connections.Add("expired", Principal(userId, Now), () => { }));
        Assert.Empty(await connections.AuthorizedAsync([userId], [], default));
        Assert.True(
            connections.Add("other", Principal(Guid.NewGuid(), Now.AddMinutes(15)), () => { })
        );
        Assert.Empty(await connections.AuthorizedAsync([userId], ["admin:read"], default));
    }

    private static ClaimsPrincipal Principal(Guid userId, DateTimeOffset expiresAt) =>
        new(
            new ClaimsIdentity(
                [
                    new("sub", userId.ToString()),
                    new("token_version", "0"),
                    new("jti", "token-id"),
                    new(
                        "exp",
                        expiresAt
                            .ToUnixTimeSeconds()
                            .ToString(System.Globalization.CultureInfo.InvariantCulture)
                    ),
                    new("permission", "profile:read"),
                ],
                "test"
            )
        );

    private sealed class Clock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class Store : ISessionRevocationStore
    {
        public bool? Result { get; set; }
        public int Writes { get; private set; }

        public Task RevokeAllAsync(Guid userId, int version, CancellationToken ct)
        {
            Writes++;
            return Task.CompletedTask;
        }

        public Task RevokeTokenAsync(string id, DateTimeOffset expiresAt, CancellationToken ct)
        {
            Writes++;
            return Task.CompletedTask;
        }

        public Task<bool?> IsRevokedAsync(
            Guid userId,
            int version,
            string? id,
            CancellationToken ct
        ) => Task.FromResult(Result);
    }
}
