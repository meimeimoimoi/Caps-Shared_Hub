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
using Microsoft.Extensions.Hosting;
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
    IStaffPolicy policy,
    IConfiguration configuration,
    IHostEnvironment environment,
    TimeProvider clock,
    IAuditTrail audit,
    IAuthenticationLog authenticationLog,
    IAccountEventOutbox accountEvents
) : IStaffPasskeys
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task<string> GetStateAsync(ClaimsPrincipal actor, CancellationToken ct)
    {
        var (id, scope) = await IdentifyAsync(actor, ct);
        if (await db.StaffCredentials.AnyAsync(x => x.UserId == id && x.RevokedAt == null, ct))
            return await verification.IsVerifiedAsync(scope) ? "VERIFIED" : "VERIFY";
        var now = clock.GetUtcNow();
        if (
            await db.StaffRecoveries.AnyAsync(
                x =>
                    x.UserId == id
                    && x.Method == StaffRecovery.Staff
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
        var (id, _) = await IdentifyAsync(actor, ct);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var user = await users.GetLockedAsync(id, ct);
        if (
            !user.IsActive
            || user.EmailVerifiedAt is null
            || user.TokenVersion.ToString(CultureInfo.InvariantCulture)
                != actor.FindFirstValue("token_version")
        )
        {
            throw StaffVerification.Required();
        }

        var now = clock.GetUtcNow();
        var state = await GetStateAsync(actor, ct);
        var purpose = VerificationPurpose.StaffActivation;
        if (state != "ENROLL")
        {
            if (await ActiveGrantAsync(id, ct) is null)
                throw StaffVerification.Required();
            purpose = VerificationPurpose.StaffRecovery;
        }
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

    private async Task<Guid> CheckActivationAsync(
        Guid id,
        string code,
        CancellationToken ct,
        string purpose = VerificationPurpose.StaffActivation
    )
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await users.GetLockedAsync(id, ct);
        var token = await tokens.FindLatestActiveAsync(id, purpose, ct);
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
        var (id, scope) = await IdentifyAsync(actor, ct);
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

    public async Task<StaffCompletion> FinishAsync(
        ClaimsPrincipal actor,
        string challenge,
        JsonElement response,
        CancellationToken ct
    )
    {
        var (id, scope) = await IdentifyAsync(actor, ct);
        try
        {
            return await CompleteAsync(actor, challenge, response, id, scope, ct);
        }
        catch (Caps.Common.Domain.AppException)
        {
            await authenticationLog.RecordFailureAsync(
                id,
                AuthenticationLog.Methods.Passkey,
                "PASSKEY_REJECTED",
                ct,
                AuthenticationLog.Events.PasskeyFailed
            );
            throw;
        }
    }

    private async Task<StaffCompletion> CompleteAsync(
        ClaimsPrincipal actor,
        string challenge,
        JsonElement response,
        Guid id,
        string scope,
        CancellationToken ct
    )
    {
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
                    var recovery = await ActiveGrantAsync(id, ct);
                    if (
                        recovery is null
                        || recovery.Id != recoveryId
                        || ceremony.Activation is null
                    )
                    {
                        throw StaffVerification.Required();
                    }
                    recovery.Consume(now);
                    if (recovery.Method == StaffRecovery.Backup)
                    {
                        authenticationLog.Record(
                            AuthenticationLog.Events.BackupUsed,
                            id,
                            AuthenticationLog.Methods.Backup,
                            session
                        );
                    }
                }
                if (ceremony.Activation is { } activationId)
                {
                    var token = await db.VerificationTokens.FindAsync([activationId], ct);
                    if (
                        token is null
                        || token.UserId != id
                        || token.Purpose
                            != (
                                ceremony.Recovery.HasValue
                                    ? VerificationPurpose.StaffRecovery
                                    : VerificationPurpose.StaffActivation
                            )
                        || !token.IsUsable(now)
                        || token.AttemptsExhausted(5)
                        || (
                            ceremony.Recovery is null
                            && await db.StaffCredentials.AnyAsync(x => x.UserId == id, ct)
                        )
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
                        || (
                            ceremony.Recovery is null
                            && await db.StaffCredentials.AnyAsync(x => x.UserId == id, ct)
                        )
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
                if (ceremony.Recovery.HasValue)
                {
                    await RevokeDevicesAsync(id, now, ct);
                    authenticationLog.Record(
                        AuthenticationLog.Events.PasskeyRecovered,
                        id,
                        AuthenticationLog.Methods.Passkey,
                        session
                    );
                    await sessions.RevokeAllAsync(
                        user,
                        AuthenticationLog.Reasons.StaffRecovery,
                        ct
                    );
                    audit.Record(
                        "USER",
                        id,
                        "STAFF_RECOVERY_CONSUMED",
                        id,
                        new { recoveryId = ceremony.Recovery }
                    );
                }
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
                authenticationLog.Record(
                    AuthenticationLog.Events.PasskeyRegistered,
                    id,
                    AuthenticationLog.Methods.Passkey,
                    session
                );
                var replacement = ceremony.Recovery.HasValue
                    ? await sessions.IssueAsync(user, ct)
                    : null;
                if (replacement != null)
                {
                    // Bind verification only to the fresh session, never to a revoked session or an action.
                    var identity = new ClaimsIdentity(
                        new[]
                        {
                            new Claim("sub", id.ToString()),
                            new Claim("sid", replacement.SessionId.ToString()),
                            new Claim(
                                "token_version",
                                user.TokenVersion.ToString(CultureInfo.InvariantCulture)
                            ),
                        }
                    );
                    await verification.VerifyAsync(
                        (await policy.ReadAsync(ct)).Bind(
                            StaffVerification.Scope(new ClaimsPrincipal(identity))
                        )
                    );
                }
                await db.SaveChangesAsync(ct);
                await tx.CommitAsync(ct);
                if (replacement != null)
                {
                    await revocations.RevokeAllAsync(user.Id, user.TokenVersion, ct);
                    return new StaffCompletion(Replacement: replacement);
                }
                // Enrollment requires user verification. Only unlock this session, never grant an action proof.
                await verification.VerifyAsync(scope);
                return new StaffCompletion();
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
            authenticationLog.Record(
                AuthenticationLog.Events.PasskeyVerified,
                id,
                AuthenticationLog.Methods.Passkey,
                session
            );
            audit.Record("USER", id, "STAFF_PASSKEY_VERIFIED", id, new { result = "SUCCESS" });
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            if (ceremony.Fingerprint is { } fingerprint)
            {
                return await verification.IsVerifiedAsync(scope)
                    ? new StaffCompletion(Proof: await verification.GrantAsync(scope, fingerprint))
                    : throw StaffVerification.Required();
            }
            await verification.VerifyAsync(scope);
            return new StaffCompletion();
        }
        catch (Exception error)
            when (error is Fido2VerificationException or JsonException or FormatException)
        {
            throw StaffVerification.Required();
        }
    }

    private IQueryable<Caps.Auth.Domain.Users.User> EligibleStaff() =>
        db.Users.Where(u =>
            u.Status == UserStatus.Active
            && u.EmailVerifiedAt != null
            && db.UserRoles.Any(r =>
                r.UserId == u.Id
                && (
                    r.Role.Code == RoleCodes.KnowledgeAdmin
                    || r.Role.Code == RoleCodes.AuthorReviewer
                )
            )
            && !db.UserRoles.Any(r => r.UserId == u.Id && r.Role.Code == RoleCodes.SystemAdmin)
            && db.StaffCredentials.Any(c => c.UserId == u.Id)
        );

    public async Task<string> MyRecoveryAsync(ClaimsPrincipal actor, CancellationToken ct)
    {
        var (id, _) = await IdentifyAsync(actor, ct);
        var latest = await db
            .RecoveryRequests.AsNoTracking()
            .Where(x => x.UserId == id)
            .OrderByDescending(x => x.RequestedAt)
            .FirstOrDefaultAsync(ct);
        if (latest == null)
            return "NONE";
        if (latest.Approved == null)
            return "PENDING";
        if (latest.Approved == false)
            return "REJECTED";
        return await GetStateAsync(actor, ct) == "RECOVER" ? "APPROVED" : "NONE";
    }

    public async Task<string> SubmitRecoveryAsync(
        ClaimsPrincipal actor,
        string reason,
        CancellationToken ct
    )
    {
        var (id, _) = await IdentifyAsync(actor, ct);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var requester = await users.GetLockedAsync(id, ct);
        if (
            !await EligibleStaff().AnyAsync(x => x.Id == id, ct)
            || await ActiveGrantAsync(id, ct) != null
        )
        {
            throw StaffVerification.Required();
        }
        if (await db.RecoveryRequests.AnyAsync(x => x.UserId == id && x.ReviewedAt == null, ct))
            return "PENDING";
        var admin =
            await db.Users.SingleOrDefaultAsync(
                u =>
                    u.Status == UserStatus.Active
                    && db.UserRoles.Any(r =>
                        r.UserId == u.Id && r.Role.Code == RoleCodes.SystemAdmin
                    ),
                ct
            ) ?? throw StaffVerification.Required();
        var request = StaffRecoveryRequest.Submit(id, reason, clock.GetUtcNow());
        db.RecoveryRequests.Add(request);
        audit.Record(
            "USER",
            id,
            "STAFF_RECOVERY_REQUESTED",
            id,
            new { requestId = request.Id, reason }
        );
        var role = await db.UserRoles.AnyAsync(
            r => r.UserId == id && r.Role.Code == RoleCodes.KnowledgeAdmin,
            ct
        )
            ? RoleCodes.KnowledgeAdmin
            : RoleCodes.AuthorReviewer;
        accountEvents.StaffRecoveryNotice(
            admin,
            approved: false,
            requester: requester,
            role: role,
            reason: request.Reason
        );
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return "PENDING";
    }

    public async Task<RecoveryCandidate[]> SearchRecoveryAsync(
        Guid actor,
        string? search,
        CancellationToken ct
    )
    {
        if (!await IsAdminAsync(actor, ct))
            throw StaffVerification.Required();
        var term = search?.Trim() ?? "";
        var pattern = "%" + term.Replace("!", "!!").Replace("%", "!%").Replace("_", "!_") + "%";
        return await (
            from request in db.RecoveryRequests.AsNoTracking()
            join u in EligibleStaff() on request.UserId equals u.Id
            where
                request.ReviewedAt == null
                && (
                    term == ""
                    || EF.Functions.ILike(u.FullName, pattern, "!")
                    || EF.Functions.ILike(u.Email, pattern, "!")
                )
            orderby request.RequestedAt
            select new RecoveryCandidate(
                u.Id,
                u.FullName,
                u.Email,
                request.Id,
                db.UserRoles.Any(r => r.UserId == u.Id && r.Role.Code == RoleCodes.KnowledgeAdmin)
                    ? RoleCodes.KnowledgeAdmin
                    : RoleCodes.AuthorReviewer,
                request.Reason,
                request.RequestedAt
            )
        ).ToArrayAsync(ct);
    }

    public async Task<Guid> ReviewRecoveryAsync(
        Guid requestId,
        Guid actor,
        bool approve,
        CancellationToken ct
    )
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var target = await db
            .RecoveryRequests.Where(x => x.Id == requestId && x.ReviewedAt == null)
            .Select(x => x.UserId)
            .SingleOrDefaultAsync(ct);
        if (target == Guid.Empty || target == actor || !await IsAdminAsync(actor, ct))
            throw StaffVerification.Required();
        var user = await users.GetLockedAsync(target, ct);
        var request = await db.RecoveryRequests.SingleOrDefaultAsync(
            x => x.Id == requestId && x.ReviewedAt == null,
            ct
        );
        if (
            request == null
            || !await EligibleStaff().AnyAsync(x => x.Id == target, ct)
            || await ActiveGrantAsync(target, ct) != null
        )
        {
            throw StaffVerification.Required();
        }
        request.Review(actor, approve, clock.GetUtcNow());
        if (!approve)
        {
            audit.Record("USER", target, "STAFF_RECOVERY_REJECTED", actor, new { requestId });
            accountEvents.StaffRecoveryNotice(user, approved: false, rejected: true);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return requestId;
        }
        var recovery = StaffRecovery.Request(target, actor, clock.GetUtcNow());
        db.StaffRecoveries.Add(recovery);
        await RevokeDevicesAsync(target, clock.GetUtcNow(), ct);
        await tokens.InvalidateUnusedAsync(
            target,
            VerificationPurpose.StaffRecovery,
            clock.GetUtcNow(),
            ct
        );
        await sessions.RevokeAllAsync(user, AuthenticationLog.Reasons.StaffRecovery, ct);
        audit.Record(
            "USER",
            target,
            "STAFF_RECOVERY_APPROVED",
            actor,
            new { recoveryId = recovery.Id, requestId }
        );
        accountEvents.StaffRecoveryNotice(user, approved: true);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await revocations.RevokeAllAsync(user.Id, user.TokenVersion, ct);
        return recovery.Id;
    }

    private Task<bool> IsAdminAsync(Guid id, CancellationToken ct) =>
        db.UserRoles.AnyAsync(r => r.UserId == id && r.Role.Code == RoleCodes.SystemAdmin, ct);

    private async Task RevokeDevicesAsync(Guid id, DateTimeOffset now, CancellationToken ct)
    {
        var keys = await db
            .StaffCredentials.Where(x => x.UserId == id && x.RevokedAt == null)
            .ToArrayAsync(ct);
        foreach (var key in keys)
        {
            key.Revoke(now);
            authenticationLog.Record(
                AuthenticationLog.Events.PasskeyRevoked,
                id,
                AuthenticationLog.Methods.Passkey,
                reasonCode: AuthenticationLog.Reasons.StaffRecovery
            );
        }
    }

    private async Task<StaffRecovery?> ActiveGrantAsync(Guid id, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var admin = await IsAdminAsync(id, ct);
        var grants = await db
            .StaffRecoveries.Where(x =>
                x.UserId == id && x.Method != null && x.UsedAt == null && x.ExpiresAt > now
            )
            .ToListAsync(ct);
        var grant = grants.SingleOrDefault(x => x.CanUse(admin, now));
        if (grant == null || (!admin && !await IsAdminAsync(grant.FirstAdmin, ct)))
            return null;
        if (
            grant.Method == StaffRecovery.Local
            && (
                !environment.IsDevelopment()
                || configuration["StaffVerification:RpId"] != "localhost"
                || db.Database.GetDbConnection().Database != "shared_hub_db"
                || !await db.Users.AnyAsync(
                    x => x.Id == id && x.Email == "admin@sharedhub-demo.test",
                    ct
                )
            )
        )
        {
            return null;
        }
        return grant;
    }

    public async Task<string> IssueBackupAsync(Guid actor, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var user = await users.GetLockedAsync(actor, ct);
        if (!user.IsActive || user.EmailVerifiedAt is null || !await IsAdminAsync(actor, ct))
            throw StaffVerification.Required();
        var now = clock.GetUtcNow();
        var previous = await ActiveGrantAsync(actor, ct);
        previous?.Consume(now);
        if (previous?.Method == StaffRecovery.Backup)
        {
            authenticationLog.Record(
                AuthenticationLog.Events.BackupReplaced,
                actor,
                AuthenticationLog.Methods.Backup
            );
        }
        authenticationLog.Record(
            AuthenticationLog.Events.BackupIssued,
            actor,
            AuthenticationLog.Methods.Backup
        );
        await tokens.InvalidateUnusedAsync(actor, VerificationPurpose.StaffRecovery, now, ct);
        var code = Convert.ToHexString(RandomNumberGenerator.GetBytes(24));
        var grant = StaffRecovery.Issue(actor, Convert.ToHexString(Hash(code)), now);
        db.StaffRecoveries.Add(grant);
        audit.Record("USER", actor, "ADMIN_BACKUP_ISSUED", actor, new { grant.Id });
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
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
        if (
            !addDevice
            && bootstrap != null
            && (activeKey || await db.StaffCredentials.AnyAsync(x => x.UserId == user, ct))
        )
        {
            var grant = await ActiveGrantAsync(user, ct) ?? throw StaffVerification.Required();
            var parts = bootstrap.Split(':');
            var otp = parts[^1];
            if (
                otp.Length != 6
                || !otp.All(char.IsAsciiDigit)
                || (
                    grant.Method == StaffRecovery.Staff
                        ? parts.Length != 1
                        : parts.Length != 2 || !MatchesCode(parts[0], grant.CodeHash)
                )
            )
            {
                throw StaffVerification.Required();
            }
            var token = await CheckActivationAsync(
                user,
                otp,
                ct,
                VerificationPurpose.StaffRecovery
            );
            return (grant.Id, token);
        }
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

    private async Task<(Guid Id, string Scope)> IdentifyAsync(
        ClaimsPrincipal actor,
        CancellationToken ct
    )
    {
        if (
            !(await policy.ReadAsync(ct)).Enabled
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
        return (id, (await policy.ReadAsync(ct)).Bind(StaffVerification.Scope(actor)));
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
