using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Caps.Auth.Application.Abstractions.Messaging;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Abstractions.Security;
using Caps.Auth.Application.Common;
using Caps.Auth.Domain.Sessions;
using Caps.Auth.Infrastructure.Persistence;
using Caps.Common.Application;
using Caps.Common.Security;
using Fido2NetLib;
using Fido2NetLib.Objects;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;

namespace Caps.Auth.Infrastructure.Security;

/// <summary>WebAuthn ceremonies and serialized enrollment/recovery writes for staff.</summary>
public sealed class StaffPasskeys(
    AuthDbContext db,
    IUserRepository users,
    ISessionIssuer sessions,
    ISessionRevocationStore revocations,
    StaffVerification verification,
    IConfiguration configuration,
    TimeProvider clock,
    IAuditTrail audit,
    IAccountEventOutbox accountEvents
) : IStaffPasskeys
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task<StaffChallenge> BeginAsync(
        ClaimsPrincipal actor,
        bool enroll,
        bool addDevice,
        string? bootstrap,
        string? fingerprint,
        CancellationToken ct
    )
    {
        var (id, scope) = Identify(actor);
        if (fingerprint is not null && (enroll || !IsHash(fingerprint)))
        {
            throw StaffVerification.Required();
        }
        var fido = CreateFido();
        var credentials = await db
            .StaffCredentials.AsNoTracking()
            .Where(x => x.UserId == id && x.RevokedAt == null)
            .ToArrayAsync(ct);
        var descriptors = credentials
            .Select(x => new PublicKeyCredentialDescriptor(Convert.FromHexString(x.Id)))
            .ToArray();
        string options;
        Guid? recovery = null;
        if (enroll)
        {
            recovery = await AuthorizeEnrollmentAsync(
                id,
                scope,
                bootstrap,
                credentials.Length != 0,
                addDevice,
                ct
            );
            options = fido.RequestNewCredential(
                    new RequestNewCredentialParams
                    {
                        User = new Fido2User
                        {
                            Id = id.ToByteArray(),
                            Name = id.ToString("N"),
                            DisplayName = "Shared Hub staff",
                        },
                        ExcludeCredentials = descriptors,
                        AuthenticatorSelection = new AuthenticatorSelection
                        {
                            UserVerification = UserVerificationRequirement.Required,
                        },
                        AttestationPreference = AttestationConveyancePreference.None,
                    }
                )
                .ToJson();
        }
        else
        {
            if (descriptors.Length == 0)
            {
                throw StaffVerification.Required();
            }
            if (fingerprint is not null && !await verification.IsVerifiedAsync(scope))
            {
                throw StaffVerification.Required();
            }
            options = fido.GetAssertionOptions(
                    new GetAssertionOptionsParams
                    {
                        AllowedCredentials = descriptors,
                        UserVerification = UserVerificationRequirement.Required,
                    }
                )
                .ToJson();
        }
        using var json = JsonDocument.Parse(options);
        var ceremony = new Ceremony(
            enroll,
            options,
            fingerprint,
            recovery,
            enroll && bootstrap is not null
        );
        var challenge = await verification.StartAsync(
            scope,
            JsonSerializer.Serialize(ceremony, JsonOptions)
        );
        return new(challenge, json.RootElement.Clone());
    }

    public async Task<string?> FinishAsync(
        ClaimsPrincipal actor,
        string challenge,
        JsonElement response,
        CancellationToken ct
    )
    {
        var (id, scope) = Identify(actor);
        var saved = await verification.FinishAsync(scope, challenge);
        var ceremony =
            JsonSerializer.Deserialize<Ceremony>(saved, JsonOptions)
            ?? throw StaffVerification.Required();
        var fido = CreateFido();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var user = await users.GetLockedAsync(id, ct);
        user.EnsureCanSignIn();
        if (
            user.Status != "ACTIVE"
            || user.TokenVersion.ToString(CultureInfo.InvariantCulture)
                != actor.FindFirstValue("token_version")
            || !Guid.TryParse(actor.FindFirstValue("sid"), out var session)
            || !await db.RefreshTokens.AnyAsync(
                x =>
                    x.UserId == id
                    && x.SessionId == session
                    && x.RevokedAt == null
                    && x.ExpiresAt > clock.GetUtcNow(),
                ct
            )
        )
        {
            throw StaffVerification.Required();
        }
        try
        {
            if (ceremony.Enroll)
            {
                var now = clock.GetUtcNow();
                if (ceremony.Recovery is { } recoveryId)
                {
                    var recovery = await db.StaffRecoveries.FindAsync([recoveryId], ct);
                    if (
                        recovery is null
                        || recovery.UserId != id
                        || recovery.SecondAdmin is null
                        || recovery.UsedAt is not null
                        || recovery.ExpiresAt <= now
                    )
                    {
                        throw StaffVerification.Required();
                    }
                    recovery.Consume(now);
                }
                else if (ceremony.Bootstrap)
                {
                    if (
                        !ValidBootstrapWindow(id)
                        || await db.StaffCredentials.AnyAsync(x => x.UserId == id, ct)
                    )
                    {
                        throw StaffVerification.Required();
                    }
                }
                else if (!await verification.IsVerifiedAsync(scope))
                {
                    throw StaffVerification.Required();
                }
                var raw =
                    response.Deserialize<AuthenticatorAttestationRawResponse>(JsonOptions)
                    ?? throw StaffVerification.Required();
                var credential = await fido.MakeNewCredentialAsync(
                    new MakeNewCredentialParams
                    {
                        AttestationResponse = raw,
                        OriginalOptions = CredentialCreateOptions.FromJson(ceremony.Options),
                        IsCredentialIdUniqueToUserCallback = async (args, token) =>
                            !await db.StaffCredentials.AnyAsync(
                                x => x.Id == Convert.ToHexString(args.CredentialId),
                                token
                            ),
                    },
                    ct
                );
                db.StaffCredentials.Add(
                    StaffCredential.Register(
                        credential.Id,
                        id,
                        credential.PublicKey,
                        credential.SignCount,
                        now
                    )
                );
                audit.Record("USER", id, "STAFF_PASSKEY_ENROLLED", id);
                await db.SaveChangesAsync(ct);
                await tx.CommitAsync(ct);
                return null;
            }
            var assertion =
                response.Deserialize<AuthenticatorAssertionRawResponse>(JsonOptions)
                ?? throw StaffVerification.Required();
            var key = Convert.ToHexString(assertion.RawId);
            var stored =
                await db.StaffCredentials.SingleOrDefaultAsync(
                    x => x.Id == key && x.UserId == id && x.RevokedAt == null,
                    ct
                ) ?? throw StaffVerification.Required();
            var verified = await fido.MakeAssertionAsync(
                new MakeAssertionParams
                {
                    AssertionResponse = assertion,
                    OriginalOptions = AssertionOptions.FromJson(ceremony.Options),
                    StoredPublicKey = stored.PublicKey,
                    StoredSignatureCounter = (uint)stored.SignatureCount,
                    IsUserHandleOwnerOfCredentialIdCallback = (args, _) =>
                        Task.FromResult(
                            args.UserHandle.AsSpan().SequenceEqual(id.ToByteArray())
                                && Convert.ToHexString(args.CredentialId) == stored.Id
                        ),
                },
                ct
            );
            stored.Observe(verified.SignCount);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            if (ceremony.Fingerprint is { } fingerprint)
            {
                return await verification.IsVerifiedAsync(scope)
                    ? await verification.GrantAsync(scope, fingerprint)
                    : throw StaffVerification.Required();
            }
            await verification.VerifyAsync(scope);
            return null;
        }
        catch (Exception error)
            when (error is Fido2VerificationException or JsonException or FormatException)
        {
            throw StaffVerification.Required();
        }
    }

    public async Task<Guid> RequestRecoveryAsync(Guid target, Guid actor, CancellationToken ct)
    {
        if (target == actor)
        {
            throw StaffVerification.Required();
        }
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var user = await users.GetLockedAsync(target, ct);
        if (
            !await db.StaffCredentials.AnyAsync(x => x.UserId == target && x.RevokedAt == null, ct)
            || await db.StaffRecoveries.AnyAsync(
                x => x.UserId == target && x.UsedAt == null && x.ExpiresAt > clock.GetUtcNow(),
                ct
            )
        )
        {
            throw StaffVerification.Required();
        }
        var recovery = StaffRecovery.Request(target, actor, clock.GetUtcNow());
        db.StaffRecoveries.Add(recovery);
        audit.Record(
            "USER",
            target,
            "STAFF_RECOVERY_REQUESTED",
            actor,
            new { recoveryId = recovery.Id }
        );
        accountEvents.StaffRecoveryNotice(user, approved: false);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return recovery.Id;
    }

    public async Task<string> ApproveRecoveryAsync(
        Guid target,
        Guid actor,
        Guid request,
        CancellationToken ct
    )
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var user = await users.GetLockedAsync(target, ct);
        var recovery = await db.StaffRecoveries.FindAsync([request], ct);
        var now = clock.GetUtcNow();
        var code = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        if (
            recovery is null
            || recovery.UserId != target
            || !recovery.Approve(actor, Convert.ToHexString(Hash(code)), now)
        )
        {
            throw StaffVerification.Required();
        }
        var credentials = await db
            .StaffCredentials.Where(x => x.UserId == target && x.RevokedAt == null)
            .ToArrayAsync(ct);
        foreach (var credential in credentials)
        {
            credential.Revoke(now);
        }
        await sessions.RevokeAllAsync(user, ct);
        audit.Record(
            "USER",
            target,
            "STAFF_RECOVERY_APPROVED",
            actor,
            new { recoveryId = request }
        );
        accountEvents.StaffRecoveryNotice(user, approved: true);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await revocations.RevokeAllAsync(user.Id, user.TokenVersion, ct);
        return code;
    }

    private async Task<Guid?> AuthorizeEnrollmentAsync(
        Guid user,
        string scope,
        string? bootstrap,
        bool activeKey,
        bool addDevice,
        CancellationToken ct
    )
    {
        if (activeKey)
        {
            if (!addDevice || bootstrap is not null || !await verification.IsVerifiedAsync(scope))
            {
                throw StaffVerification.Required();
            }
            return null;
        }
        if (addDevice)
        {
            throw StaffVerification.Required();
        }
        var recovery = await db
            .StaffRecoveries.Where(x =>
                x.UserId == user
                && x.SecondAdmin != null
                && x.UsedAt == null
                && x.ExpiresAt > clock.GetUtcNow()
            )
            .SingleOrDefaultAsync(ct);
        if (recovery is not null)
        {
            return MatchesCode(bootstrap, recovery.CodeHash)
                ? recovery.Id
                : throw StaffVerification.Required();
        }
        if (
            bootstrap is null
            || bootstrap.Length > 256
            || !ValidBootstrapWindow(user)
            || await db.StaffCredentials.AnyAsync(x => x.UserId == user, ct)
        )
        {
            throw StaffVerification.Required();
        }
        var expected = configuration[$"StaffVerification:Bootstrap:{user:N}:Hash"];
        if (!MatchesCode(bootstrap, expected))
        {
            throw StaffVerification.Required();
        }
        return null;
    }

    private bool ValidBootstrapWindow(Guid user) =>
        DateTimeOffset.TryParse(
            configuration[$"StaffVerification:Bootstrap:{user:N}:ExpiresAt"],
            CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal,
            out var end
        )
        && end > clock.GetUtcNow()
        && end <= clock.GetUtcNow().AddMinutes(30);

    private Fido2 CreateFido()
    {
        var rp = configuration["StaffVerification:RpId"];
        var origins = configuration.GetSection("StaffVerification:Origins").Get<string[]>();
        if (string.IsNullOrWhiteSpace(rp) || origins is null || origins.Length == 0)
        {
            throw CommonErrors.SessionCheckUnavailable();
        }
        return new(
            new Fido2Configuration
            {
                ServerDomain = rp,
                ServerName = "Shared Hub",
                Origins = origins.ToHashSet(),
            }
        );
    }

    private (Guid Id, string Scope) Identify(ClaimsPrincipal actor)
    {
        if (
            !StaffVerification.Enabled(configuration)
            || actor.FindFirstValue("account_status") != "ACTIVE"
            || !Guid.TryParse(actor.FindFirstValue("sub"), out var id)
            || !actor
                .FindAll("permission")
                .Any(c =>
                    Enum.TryParse<Permission>(c.Value, out var permission)
                    && StaffVerification.IsStaffPermission(permission)
                )
        )
        {
            throw StaffVerification.Required();
        }
        return (id, StaffVerification.Scope(actor));
    }

    private static bool IsHash(string value) =>
        value.Length == 64 && value.All(char.IsAsciiHexDigit);

    private static byte[] Hash(string value) => SHA256.HashData(Encoding.UTF8.GetBytes(value));

    private static bool MatchesCode(string? code, string? expected) =>
        code is not null
        && expected is not null
        && IsHash(expected)
        && CryptographicOperations.FixedTimeEquals(Convert.FromHexString(expected), Hash(code));

    private sealed record Ceremony(
        bool Enroll,
        string Options,
        string? Fingerprint,
        Guid? Recovery,
        bool Bootstrap
    );
}
