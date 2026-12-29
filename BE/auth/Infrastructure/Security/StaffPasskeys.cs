using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Caps.Auth.Application;
using Caps.Auth.Application.Abstractions.Email;
using Caps.Auth.Application.Abstractions.Messaging;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Abstractions.Security;
using Caps.Auth.Application.Common;
using Caps.Auth.Domain;
using Caps.Auth.Domain.Sessions;
using Caps.Auth.Domain.Verification;
using Caps.Auth.Infrastructure.Persistence;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Contracts;
using Fido2NetLib;
using Fido2NetLib.Objects;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using RoleCodes = Caps.Auth.Domain.Users.RoleCodes;
using UserStatus = Caps.Auth.Domain.Users.UserStatus;

namespace Caps.Auth.Infrastructure.Security;

/// <summary>WebAuthn ceremonies and serialized enrollment/recovery writes for staff.</summary>
public sealed class StaffPasskeys(
    AuthDbContext db,
    IVerificationTokenRepository tokens,
    IAuthEmailOutbox mail,
    AuthOptions settings,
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

    public async Task<string> GetStateAsync(ClaimsPrincipal actor, CancellationToken ct)
    {
        var (id, scope) = Identify(actor);
        if (await db.StaffCredentials.AnyAsync(x => x.UserId == id && x.RevokedAt == null, ct))
            return await verification.IsVerifiedAsync(scope) ? "VERIFIED" : "VERIFY";
        var now = clock.GetUtcNow();
        if (
            await db.StaffRecoveries.AnyAsync(
                x =>
                    x.UserId == id
                    && x.SecondAdmin != null
                    && x.UsedAt == null
                    && x.ExpiresAt > now,
                ct
            )
        )
        {
            return "RECOVER";
        }
        if (await db.StaffCredentials.AnyAsync(x => x.UserId == id, ct))
            return "CONTACT_ADMIN";
        return "ENROLL";
    }

    public async Task SendActivationAsync(ClaimsPrincipal actor, bool resend, CancellationToken ct)
    {
        var (id, _) = Identify(actor);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var user = await users.GetLockedAsync(id, ct);
        if (
            !user.IsActive
            || user.EmailVerifiedAt is null
            || user.TokenVersion.ToString(CultureInfo.InvariantCulture)
                != actor.FindFirstValue("token_version")
            || await GetStateAsync(actor, ct) != "ENROLL"
        )
        {
            throw StaffVerification.Required();
        }

        var now = clock.GetUtcNow();
        const string purpose = VerificationPurpose.StaffActivation;
        var previous = await tokens.FindLatestActiveAsync(id, purpose, ct);
        if (!resend && previous?.IsUsable(now) == true && !previous.AttemptsExhausted(5))
        {
            return;
        }
        var since = now.AddHours(-1);
        if (
            await tokens.AnyCreatedSinceAsync(
                id,
                purpose,
                now.AddSeconds(-Math.Max(60, settings.EmailCooldownSeconds)),
                ct
            )
            || await db.VerificationTokens.CountAsync(
                x => x.UserId == id && x.Purpose == purpose && x.CreatedAt > since,
                ct
            ) >= 5
        )
        {
            throw AuthErrors.EmailCooldown();
        }
        await tokens.InvalidateUnusedAsync(id, purpose, now, ct);
        var code = OpaqueTokens.NewCode();
        var expires = now.AddMinutes(settings.VerificationCodeMinutes);
        tokens.Add(
            VerificationToken.Create(id, purpose, OpaqueTokens.HashCode(id, code), now, expires)
        );
        mail.Enqueue(
            new AuthEmailRequestedEvent(
                Guid.NewGuid(),
                user.Email,
                purpose,
                settings.FrontendUrl,
                expires,
                code,
                expires
            )
        );
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    private async Task<Guid> CheckActivationAsync(Guid id, string code, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await users.GetLockedAsync(id, ct);
        var token = await tokens.FindLatestActiveAsync(id, VerificationPurpose.StaffActivation, ct);
        if (token?.IsUsable(clock.GetUtcNow()) != true || token.AttemptsExhausted(5))
            throw StaffVerification.Required();
        if (!OpaqueTokens.HashEquals(token.TokenHash, OpaqueTokens.HashCode(id, code)))
        {
            token.RecordFailedAttempt();
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            throw StaffVerification.Required();
        }
        return token.Id;
    }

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
        Guid? activation = null;
        if (enroll)
        {
            (recovery, activation) = await AuthorizeEnrollmentAsync(
                id,
                scope,
                bootstrap,
                credentials.Length != 0,
                addDevice,
                ct
            );
            var account = await users.FindAsync(id, ct) ?? throw StaffVerification.Required();
            options = fido.RequestNewCredential(
                    new RequestNewCredentialParams
                    {
                        User = new Fido2User
                        {
                            Id = id.ToByteArray(),
                            Name = account.Email,
                            DisplayName = string.IsNullOrWhiteSpace(account.FullName)
                                ? account.Email
                                : account.FullName,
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
            enroll && bootstrap is not null,
            activation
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
                else if (ceremony.Activation is { } activationId)
                {
                    var token = await db.VerificationTokens.FindAsync([activationId], ct);
                    if (
                        token is null
                        || token.UserId != id
                        || token.Purpose != VerificationPurpose.StaffActivation
                        || !token.IsUsable(now)
                        || token.AttemptsExhausted(5)
                        || await db.StaffCredentials.AnyAsync(x => x.UserId == id, ct)
                    )
                    {
                        throw StaffVerification.Required();
                    }
                    token.MarkUsed(now);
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
                // Enrollment requires user verification. Only unlock this session, never grant an action proof.
                await verification.VerifyAsync(scope);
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
            audit.Record("USER", id, "STAFF_PASSKEY_VERIFIED", id, new { result = "SUCCESS" });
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

    public Task<RecoveryCandidate[]> SearchRecoveryAsync(
        Guid actor,
        string? search,
        CancellationToken ct
    )
    {
        var term = search?.Trim() ?? "";
        var pattern =
            "%" + term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
        var now = clock.GetUtcNow();
        var pending = db.StaffRecoveries.Where(x => x.UsedAt == null && x.ExpiresAt > now);
        var matches =
            from u in db.Users.AsNoTracking()
            where
                u.Id != actor
                && u.Status == UserStatus.Active
                && db.UserRoles.Any(r =>
                    r.UserId == u.Id
                    && (
                        r.Role.Code == RoleCodes.SystemAdmin
                        || r.Role.Code == RoleCodes.KnowledgeAdmin
                        || r.Role.Code == RoleCodes.AuthorReviewer
                    )
                )
                && db.StaffCredentials.Any(c => c.UserId == u.Id && c.RevokedAt == null)
            join item in pending on u.Id equals item.UserId into requests
            from request in requests.DefaultIfEmpty()
            where
                (request == null || request.SecondAdmin == null)
                && (
                    term == ""
                        ? request != null
                        : EF.Functions.ILike(u.FullName, pattern, "\\")
                            || EF.Functions.ILike(u.Email, pattern, "\\")
                )
            orderby request != null descending, u.FullName, u.Id
            select new RecoveryCandidate(
                u.Id,
                u.FullName,
                u.Email,
                request == null ? null : request.Id,
                request != null && request.FirstAdmin == actor
            );
        return matches.Take(20).ToArrayAsync(ct);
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
        await sessions.RevokeAllAsync(user, AuthenticationLog.Reasons.StaffRecovery, ct);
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

    private async Task<(Guid? Recovery, Guid? Activation)> AuthorizeEnrollmentAsync(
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
            return (null, null);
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
                ? (recovery.Id, null)
                : throw StaffVerification.Required();
        }
        if (
            bootstrap is { Length: 6 }
            && bootstrap.All(char.IsAsciiDigit)
            && !await db.StaffCredentials.AnyAsync(x => x.UserId == user, ct)
        )
        {
            return (null, await CheckActivationAsync(user, bootstrap, ct));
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
        return (null, null);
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
        bool Bootstrap,
        Guid? Activation
    );
}
