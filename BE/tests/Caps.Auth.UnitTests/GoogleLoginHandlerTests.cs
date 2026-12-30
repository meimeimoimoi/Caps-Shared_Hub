using Caps.Auth.Application.Abstractions.Messaging;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Abstractions.Security;
using Caps.Auth.Application.Common;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Application.Features.Sessions;
using Caps.Auth.Domain.Sessions;
using Caps.Auth.Domain.Users;
using Caps.Common.Application;
using Caps.Common.Domain;

namespace Caps.Auth.UnitTests;

public sealed class GoogleLoginHandlerTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 13, 8, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task Claiming_a_pending_account_discards_its_password_and_old_sessions()
    {
        var user = User.Register("owner@caps.test", "Owner", "unverified-hash", Now);
        var fixture = new Fixture(user);

        var result = await fixture.Handler.HandleAsync(new("google-token"), default);

        Assert.Null(user.PasswordHash);
        Assert.True(fixture.Sessions.OldRefresh.IsRevoked);
        Assert.True(fixture.Sessions.OldRefreshRevokedAtIssue);
        Assert.Equal(1, fixture.Sessions.IssuedTokenVersion);
        Assert.Equal(UserStatus.Active, result.Response.User.Status);
        Assert.Equal((user.Id, 1), fixture.Revocations.Published!.Value);
        Assert.Equal(1, fixture.Events.StatusChanges);
        Assert.Equal([("LOGIN_SUCCEEDED", user.Id, null)], fixture.Log.Entries);
        await Assert.ThrowsAsync<AppException>(() =>
            new SessionGuard(fixture.Users).EnsureValidAsync(
                new(user.Id, "0", UserStatus.PendingVerification),
                requireCurrentStatus: false,
                default
            )
        );
    }

    [Fact]
    public async Task Linking_a_verified_account_preserves_its_password_and_other_sessions()
    {
        var user = User.Register("owner@caps.test", "Owner", "verified-hash", Now);
        user.VerifyEmail(Now);
        var fixture = new Fixture(user);

        await fixture.Handler.HandleAsync(new("google-token"), default);

        Assert.Equal("verified-hash", user.PasswordHash);
        Assert.False(fixture.Sessions.OldRefresh.IsRevoked);
        Assert.Equal(0, fixture.Sessions.IssuedTokenVersion);
        Assert.Null(fixture.Revocations.Published);
        Assert.Equal(0, fixture.Events.StatusChanges);
    }

    [Fact]
    public async Task A_failed_commit_does_not_publish_session_revocation()
    {
        var user = User.Register("owner@caps.test", "Owner", "unverified-hash", Now);
        var fixture = new Fixture(user);
        fixture.UnitOfWork.FailCommit = true;

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            fixture.Handler.HandleAsync(new("google-token"), default)
        );

        Assert.Null(fixture.Revocations.Published);
    }

    private sealed class Fixture
    {
        public FakeUsers Users { get; }
        public FakeSessions Sessions { get; }
        public FakeUnitOfWork UnitOfWork { get; } = new();
        public FakeEvents Events { get; } = new();
        public FakeRevocations Revocations { get; }
        public RecordingAuthenticationLog Log { get; } = new();
        public GoogleLoginHandler Handler { get; }

        public Fixture(User user)
        {
            Users = new(user);
            Sessions = new(user);
            Revocations = new(UnitOfWork);
            Handler = new(
                new FakeGoogle(user.Email),
                Users,
                Sessions,
                Events,
                UnitOfWork,
                new FixedClock(),
                new UnusedEmailQueue(),
                Revocations,
                Log
            );
        }
    }

    private sealed class FakeGoogle(string email) : IGoogleIdTokenValidator
    {
        public Task<GoogleIdentity> ValidateAsync(string idToken, CancellationToken ct) =>
            Task.FromResult(new GoogleIdentity("google-subject", email, true, "Owner"));
    }

    private sealed class FixedClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class FakeUsers(User user) : IUserRepository
    {
        public Task<User?> FindAsync(Guid id, CancellationToken ct) =>
            Task.FromResult<User?>(id == user.Id ? user : null);

        public Task<User?> LockAsync(Guid id, CancellationToken ct) => FindAsync(id, ct);

        public Task<Guid[]> ListDueSuspensionsAsync(DateTimeOffset now, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<UserSessionState?> GetSessionStateAsync(Guid id, CancellationToken ct) =>
            Task.FromResult<UserSessionState?>(
                id == user.Id ? new(user.Status, user.TokenVersion) : null
            );

        public Task<Guid?> FindIdByEmailAsync(string normalizedEmail, CancellationToken ct) =>
            Task.FromResult<Guid?>(normalizedEmail == user.Email ? user.Id : null);

        public Task<Guid?> FindIdByGoogleSubjectAsync(string googleSubject, CancellationToken ct) =>
            Task.FromResult<Guid?>(googleSubject == user.GoogleSubject ? user.Id : null);

        public Task<bool> EmailExistsAsync(string normalizedEmail, CancellationToken ct) =>
            Task.FromResult(normalizedEmail == user.Email);

        public Task<bool> HasRoleAsync(Guid userId, string roleCode, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task AddAsync(User newUser, string roleCode, CancellationToken ct) =>
            throw new NotSupportedException();
    }

    private sealed class FakeSessions(User originalUser) : ISessionIssuer
    {
        public AuthRefreshToken OldRefresh { get; } =
            AuthRefreshToken.Issue(originalUser.Id, "old-refresh-hash", Now, Now.AddDays(7), null);
        public bool OldRefreshRevokedAtIssue { get; private set; }
        public int IssuedTokenVersion { get; private set; }

        public Task<SessionResult> IssueAsync(
            User user,
            CancellationToken ct,
            Guid? rotatedFrom = null,
            bool isNew = false
        )
        {
            OldRefreshRevokedAtIssue = OldRefresh.IsRevoked;
            IssuedTokenVersion = user.TokenVersion;
            var me = new MeResponse(
                user.Id.ToString(),
                user.Email,
                user.FullName,
                null,
                user.Status,
                user.EmailVerifiedAt != null,
                [],
                []
            );
            return Task.FromResult(
                new SessionResult(
                    new("new-access", 900, me),
                    "new-refresh",
                    Now.AddDays(7),
                    Guid.Empty
                )
            );
        }

        public Task RevokeAllAsync(User user, string reason, CancellationToken ct)
        {
            user.RevokeAllSessions();
            OldRefresh.Revoke(Now);
            return Task.CompletedTask;
        }
    }

    private sealed class FakeEvents : IAccountEventOutbox
    {
        public int StatusChanges { get; private set; }

        public void StatusChanged(User user, string? status = null) => StatusChanges++;

        public void Appealed(User user) => throw new NotSupportedException();

        public void StaffRecoveryNotice(
            User user,
            bool approved,
            bool rejected = false,
            User? requester = null,
            string? role = null,
            string? reason = null
        ) => throw new NotSupportedException();
    }

    private sealed class FakeUnitOfWork : IUnitOfWork, ITransaction
    {
        public bool Committed { get; private set; }
        public bool FailCommit { get; set; }

        public Task<ITransaction> BeginTransactionAsync(CancellationToken ct) =>
            Task.FromResult<ITransaction>(this);

        public Task SaveChangesAsync(CancellationToken ct) => Task.CompletedTask;

        public Task CommitAsync(CancellationToken ct)
        {
            if (FailCommit)
                throw new InvalidOperationException("Commit failed.");
            Committed = true;
            return Task.CompletedTask;
        }

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }

    private sealed class FakeRevocations(FakeUnitOfWork unitOfWork) : ISessionRevocationStore
    {
        public (Guid UserId, int TokenVersion)? Published { get; private set; }

        public Task RevokeAllAsync(Guid userId, int tokenVersion, CancellationToken ct)
        {
            Assert.True(unitOfWork.Committed);
            Published = (userId, tokenVersion);
            return Task.CompletedTask;
        }

        public Task RevokeTokenAsync(
            string tokenId,
            DateTimeOffset expiresAt,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<bool?> IsRevokedAsync(
            Guid userId,
            int tokenVersion,
            string? tokenId,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }

    private sealed class UnusedEmailQueue : IAccountEmailQueue
    {
        public Task QueueAsync(User user, string purpose, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task QueueAppealAsync(User user, bool onlyIfMissing, CancellationToken ct) =>
            throw new NotSupportedException();
    }
}
