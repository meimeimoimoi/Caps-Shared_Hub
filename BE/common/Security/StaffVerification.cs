using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using Caps.Common.Application;
using Caps.Common.Domain;
using Microsoft.Extensions.Configuration;
using StackExchange.Redis;

namespace Caps.Common.Security;

/// <summary>Server-side staff verification shared by Auth and protected services.</summary>
public sealed class StaffVerification(IConnectionMultiplexer redis, IConfiguration configuration)
{
    /// <summary>Signed account and browser session claims used to scope verification.</summary>
    public static string Scope(ClaimsPrincipal user)
    {
        if (
            !Guid.TryParse(user.FindFirstValue("sub"), out var id)
            || !Guid.TryParse(user.FindFirstValue("sid"), out var session)
            || !int.TryParse(
                user.FindFirstValue("token_version"),
                CultureInfo.InvariantCulture,
                out var version
            )
        )
        {
            throw Required();
        }
        return $"{id:N}:{session:N}:{version.ToString(CultureInfo.InvariantCulture)}";
    }

    /// <summary>Whether the request requires the staff verification policy in this environment.</summary>
    public static bool Enabled(IConfiguration configuration) =>
        configuration.GetValue<bool>("StaffVerification:Enabled");

    /// <summary>Permission categories that identify staff access.</summary>
    public static bool IsStaffPermission(Permission permission) =>
        permission
            is Permission.UserManage
                or Permission.PayoutManage
                or Permission.ExpertApprove
                or Permission.PricingManage
                or Permission.DisputeResolve
                or Permission.SensitiveAuditRead
                or Permission.AuthenticationLogRead
                or Permission.AuthenticationLogInvestigate
                or Permission.AuditLogRead
                or Permission.ExpertReview
                or Permission.KnowledgeManage
                or Permission.PrivacyPolicyApprove
                or Permission.AccountClosureApprove;

    /// <summary>Whether this browser session has completed staff sign-in verification.</summary>
    public Task<bool> IsVerifiedAsync(string scope) =>
        RunAsync(async () => await Database.KeyExistsAsync(Key("session", scope)));

    /// <summary>Records a recent passkey verification for the current browser session.</summary>
    public Task VerifyAsync(string scope) =>
        RunAsync(async () =>
            await Database.StringSetAsync(Key("session", scope), "1", TimeSpan.FromHours(8))
        );

    /// <summary>Removes staff authorization for a signed-out browser session.</summary>
    public Task ClearAsync(string scope) =>
        RunAsync(async () => await Database.KeyDeleteAsync(Key("session", scope)));

    /// <summary>Stores a one-time WebAuthn ceremony and its server-generated options.</summary>
    public async Task<string> StartAsync(string scope, string ceremony)
    {
        var id = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        if (
            !await RunAsync(async () =>
                await Database.StringSetAsync(
                    Key("challenge", scope + ":" + id),
                    ceremony,
                    TimeSpan.FromMinutes(2),
                    When.NotExists
                )
            )
        )
        {
            throw CommonErrors.SessionCheckUnavailable();
        }
        return id;
    }

    /// <summary>Atomically reads and consumes the ceremony in the originating browser session.</summary>
    public async Task<string> FinishAsync(string scope, string id)
    {
        if (!IsSecret(id))
        {
            throw Required();
        }
        var value = await RunAsync(async () =>
            await Database.StringGetDeleteAsync(Key("challenge", scope + ":" + id))
        );
        return value.HasValue ? value.ToString() : throw Required();
    }

    /// <summary>Issues a short-lived proof for exactly one action fingerprint.</summary>
    public Task<string> GrantAsync(string scope, string fingerprint) =>
        IssueGrantAsync(scope, fingerprint);

    private async Task<string> IssueGrantAsync(string scope, string fingerprint)
    {
        var id = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        if (
            !await RunAsync(async () =>
                await Database.StringSetAsync(
                    Key("action", scope + ":" + id),
                    fingerprint,
                    TimeSpan.FromMinutes(5),
                    When.NotExists
                )
            )
        )
        {
            throw CommonErrors.SessionCheckUnavailable();
        }
        return id;
    }

    /// <summary>Consumes the action proof only if the request matches its exact fingerprint.</summary>
    public async Task<bool> ConsumeAsync(string scope, string proof, string fingerprint)
    {
        if (!IsSecret(proof))
        {
            return false;
        }
        const string compareAndDelete = """
            if redis.call('GET', KEYS[1]) == ARGV[1] then
                return redis.call('DEL', KEYS[1])
            end
            return 0
            """;
        var result = await RunAsync(async () =>
            await Database.ScriptEvaluateAsync(
                compareAndDelete,
                [Key("action", scope + ":" + proof)],
                [fingerprint]
            )
        );
        return (int)result == 1;
    }

    /// <summary>Returns the error the application uses to request staff verification.</summary>
    public static AppException Required() =>
        new(ErrorType.Forbidden, "STAFF_VERIFICATION_REQUIRED", "Verify with your staff passkey.");

    /// <summary>Requires a fresh proof bound to the active request.</summary>
    public static AppException ActionRequired() =>
        new(
            ErrorType.Forbidden,
            "STAFF_ACTION_VERIFICATION_REQUIRED",
            "Confirm this action with your staff passkey."
        );

    private IDatabase Database => redis.GetDatabase();

    private RedisKey Key(string category, string value) =>
        $"{configuration["Sessions:Prefix"] ?? "caps"}:staff:{category}:{value}";

    private static bool IsSecret(string value) =>
        value.Length == 64 && value.All(char.IsAsciiHexDigit);

    private static async Task<T> RunAsync<T>(Func<Task<T>> action)
    {
        try
        {
            return await action();
        }
        catch (RedisException)
        {
            throw CommonErrors.SessionCheckUnavailable();
        }
    }
}
