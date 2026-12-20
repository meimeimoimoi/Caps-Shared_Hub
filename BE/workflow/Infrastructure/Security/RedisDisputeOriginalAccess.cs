using System.Globalization;
using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Microsoft.Extensions.Configuration;
using StackExchange.Redis;

namespace Caps.Workflow.Infrastructure.Security;

/// <summary>Shares short-lived dispute access between Workflow instances.</summary>
public sealed class RedisDisputeOriginalAccess(
    IConfiguration configuration,
    TimeProvider clock,
    IConnectionMultiplexer? redis = null
) : IDisputeOriginalAccess
{
    public async Task SetAsync(
        DisputeOriginalAccessKey key,
        DisputeOriginalAccessGrant grant,
        CancellationToken ct
    )
    {
        var lifetime = grant.ExpiresAt - clock.GetUtcNow();
        if (lifetime <= TimeSpan.Zero)
        {
            throw CommonErrors.SessionCheckUnavailable();
        }

        var expires = grant
            .ExpiresAt.ToUnixTimeMilliseconds()
            .ToString(CultureInfo.InvariantCulture);
        var value = $"{grant.Id:N}:{expires}";
        try
        {
            if (!await Database.StringSetAsync(StorageKey(key), value, lifetime).WaitAsync(ct))
            {
                throw CommonErrors.SessionCheckUnavailable();
            }
        }
        catch (RedisException)
        {
            throw CommonErrors.SessionCheckUnavailable();
        }
    }

    public async Task<DisputeOriginalAccessGrant?> FindAsync(
        DisputeOriginalAccessKey key,
        CancellationToken ct
    )
    {
        RedisValue value;
        try
        {
            value = await Database.StringGetAsync(StorageKey(key)).WaitAsync(ct);
        }
        catch (RedisException)
        {
            throw CommonErrors.SessionCheckUnavailable();
        }

        if (value.IsNull)
        {
            return null;
        }

        var fields = value.ToString().Split(':');
        if (
            fields.Length != 2
            || !Guid.TryParseExact(fields[0], "N", out var id)
            || !long.TryParse(
                fields[1],
                NumberStyles.None,
                CultureInfo.InvariantCulture,
                out var expires
            )
            || expires > DateTimeOffset.MaxValue.ToUnixTimeMilliseconds()
        )
        {
            throw CommonErrors.SessionCheckUnavailable();
        }

        return new(id, DateTimeOffset.FromUnixTimeMilliseconds(expires));
    }

    private IDatabase Database =>
        redis?.GetDatabase() ?? throw CommonErrors.SessionCheckUnavailable();

    private RedisKey StorageKey(DisputeOriginalAccessKey key) =>
        $"{configuration["Sessions:Prefix"] ?? "caps"}:workflow:dispute-originals:{key.DisputeId:N}:{key.AssignmentRevision:N}:{key.SessionScope}";
}
