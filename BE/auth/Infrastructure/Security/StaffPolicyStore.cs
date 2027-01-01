using Caps.Auth.Application.Abstractions.Security;
using Caps.Auth.Infrastructure.Persistence;
using Caps.Common.Domain;
using Caps.Common.Security;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;

namespace Caps.Auth.Infrastructure.Security;

internal sealed class StaffPolicyStore(AuthDbContext db, IConfiguration config)
    : IStaffPolicy,
        IStaffPolicyWriter
{
    private Task<StaffPolicy>? current;

    public Task<StaffPolicy> ReadAsync(CancellationToken ct) => current ??= LoadAsync(ct);

    private async Task<StaffPolicy> LoadAsync(CancellationToken ct)
    {
        var row = await db
            .Database.SqlQueryRaw<PolicyRow>(
                """SELECT version AS "Version", enabled AS "Enabled" FROM identity.staff_policy_history ORDER BY version DESC LIMIT 1"""
            )
            .SingleOrDefaultAsync(ct);
        return row is null
            ? new StaffPolicy(StaffVerification.Enabled(config), 0)
            : new StaffPolicy(row.Enabled, row.Version);
    }

    private sealed class PolicyRow
    {
        public long Version { get; set; }
        public bool Enabled { get; set; }
    }

    public async Task ChangeAsync(
        Guid actor,
        bool enabled,
        long version,
        string reason,
        CancellationToken ct
    )
    {
        var before = await ReadAsync(ct);
        if (before.Version != version || (version > 0 && before.Enabled == enabled))
            throw Conflict();
        if (
            enabled
            && (
                string.IsNullOrWhiteSpace(config["StaffVerification:RpId"])
                || string.IsNullOrWhiteSpace(config["StaffVerification:Origins:0"])
            )
        )
        {
            throw new AppException(
                ErrorType.Validation,
                "PASSKEY_SETUP_REQUIRED",
                "Configure the WebAuthn domain and origins first."
            );
        }

        // Only one concurrent administrator can append the next revision.
        var count = await db.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO identity.staff_policy_history (version, enabled, actor, reason)
            VALUES ({version + 1}, {enabled}, {actor}, {reason.Trim()})
            ON CONFLICT (version) DO NOTHING
            """,
            ct
        );
        if (count != 1)
            throw Conflict();
    }

    private static AppException Conflict() =>
        new(ErrorType.Conflict, "STAFF_POLICY_CHANGED", "Reload the current passkey policy.");
}
