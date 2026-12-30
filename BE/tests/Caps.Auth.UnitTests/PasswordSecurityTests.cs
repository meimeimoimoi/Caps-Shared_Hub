using Caps.Auth.Application;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Abstractions.Security;
using Caps.Auth.Application.Common;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Application.Features.Passwords;
using Caps.Auth.Domain.Users;
using Caps.Auth.Domain.Verification;
using Caps.Common.Application;
using Caps.Common.Domain;

namespace Caps.Auth.UnitTests;

public sealed class PasswordSecurityTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 14, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task Wrong_current_passwords_are_committed_and_lock_further_checks()
    {
        var fixture = new Fixture();
        for (var attempt = 0; attempt < 3; attempt++)
            await Assert.ThrowsAsync<AppException>(() => fixture.Change("wrong"));

        Assert.True(fixture.User.IsLockedOut(Now));
        Assert.Equal(3, fixture.Hasher.Checks);
        Assert.Equal(3, fixture.Work.Commits);
        await Assert.ThrowsAsync<AppException>(() => fixture.Change("current"));
        Assert.Equal(3, fixture.Hasher.Checks);
        Assert.Equal("current", fixture.User.PasswordHash);
        Assert.False(fixture.Sessions.Revoked);
    }

    [Fact]
    public async Task Successful_change_invalidates_reset_links_before_commit_and_clears_attempts()
    {
        var fixture = new Fixture();
        await Assert.ThrowsAsync<AppException>(() => fixture.Change("wrong"));

        await fixture.Change("current");

        Assert.Equal("new-password", fixture.User.PasswordHash);
        Assert.Equal(0, fixture.User.FailedLoginAttempts);
        Assert.Equal(
            (fixture.User.Id, VerificationPurpose.ResetPassword, Now),
            fixture.Tokens.Invalidated!.Value
        );
        Assert.True(fixture.Sessions.Revoked);
        Assert.True(fixture.Revocations.Published);
    }

    private sealed class Fixture
    {
        public User User { get; } = User.Register("owner@caps.test", "Owner", "current", Now);
        public Work Work { get; } = new();
        public Hasher Hasher { get; } = new();
        public Sessions Sessions { get; } = new();
        public Tokens Tokens { get; }
        public Revocations Revocations { get; }
        private ChangePasswordHandler Handler { get; }

        public Fixture()
        {
            User.VerifyEmail(Now);
            Tokens = new(Work);
            Revocations = new(Work);
            Handler = new(
                new Users(User),
                Hasher,
                Tokens,
                Sessions,
                Revocations,
                Work,
                new AuthOptions { MaxFailedAttempts = 3 },
                new Clock()
            );
        }

        public Task<SessionResult> Change(string password) =>
            Handler.HandleAsync(new(User.Id, password, "new-password"), default);
    }

    private sealed class Clock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class Hasher : IPasswordHasher
    {
        public int Checks { get; private set; }

        public string Hash(string password) => password;

        public PasswordCheck Verify(string hash, string password)
        {
            Checks++;
            return hash == password ? PasswordCheck.Success : PasswordCheck.Failed;
        }

        public void VerifyAgainstDummy(string password) => throw new NotSupportedException();
    }

    private sealed class Sessions : ISessionIssuer
    {
        public bool Revoked { get; private set; }

        public Task RevokeAllAsync(User user, string reason, CancellationToken ct)
        {
            Revoked = true;
            user.RevokeAllSessions();
            return Task.CompletedTask;
        }

        public Task<SessionResult> IssueAsync(
            User user,
            CancellationToken ct,
            Guid? rotatedFrom = null,
            bool isNew = false
        ) =>
            Task.FromResult(
                new SessionResult(
                    new(
                        "access",
                        900,
                        new(
                            user.Id.ToString(),
                            user.Email,
                            user.FullName,
                            null,
                            user.Status,
                            true,
                            [],
                            []
                        )
                    ),
                    "refresh",
                    Now.AddDays(7),
                    Guid.Empty
                )
            );
    }

    private sealed class Users(User user) : IUserRepository
    {
        public Task<User?> LockAsync(Guid id, CancellationToken ct) =>
            Task.FromResult<User?>(user.Id == id ? user : null);

        public Task<Guid[]> ListDueSuspensionsAsync(DateTimeOffset now, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<User?> FindAsync(Guid id, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<UserSessionState?> GetSessionStateAsync(Guid id, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<Guid?> FindIdByEmailAsync(string email, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<Guid?> FindIdByGoogleSubjectAsync(string subject, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<bool> EmailExistsAsync(string email, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<bool> HasRoleAsync(Guid id, string role, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task AddAsync(User value, string role, CancellationToken ct) =>
            throw new NotSupportedException();
    }

    private sealed class Tokens(Work work) : IVerificationTokenRepository
    {
        public (Guid UserId, string Purpose, DateTimeOffset At)? Invalidated { get; private set; }

        public Task InvalidateUnusedAsync(
            Guid userId,
            string purpose,
            DateTimeOffset now,
            CancellationToken ct
        )
        {
            Assert.False(work.Committed);
            Invalidated = (userId, purpose, now);
            return Task.CompletedTask;
        }

        public Task<(Guid Id, Guid UserId)?> FindByHashAsync(
            string hash,
            string purpose,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<VerificationToken> GetAsync(Guid id, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<VerificationToken?> FindLatestActiveAsync(
            Guid userId,
            string purpose,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<bool> AnyCreatedSinceAsync(
            Guid userId,
            string purpose,
            DateTimeOffset since,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public void Add(VerificationToken token) => throw new NotSupportedException();
    }

    private sealed class Work : IUnitOfWork, ITransaction
    {
        public int Commits { get; private set; }
        public bool Committed { get; private set; }

        public Task<ITransaction> BeginTransactionAsync(CancellationToken ct)
        {
            Committed = false;
            return Task.FromResult<ITransaction>(this);
        }

        public Task SaveChangesAsync(CancellationToken ct) => Task.CompletedTask;

        public Task CommitAsync(CancellationToken ct)
        {
            Committed = true;
            Commits++;
            return Task.CompletedTask;
        }

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }

    private sealed class Revocations(Work work) : ISessionRevocationStore
    {
        public bool Published { get; private set; }

        public Task RevokeAllAsync(Guid userId, int version, CancellationToken ct)
        {
            Assert.True(work.Committed);
            Published = true;
            return Task.CompletedTask;
        }

        public Task RevokeTokenAsync(string id, DateTimeOffset expiresAt, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<bool?> IsRevokedAsync(
            Guid userId,
            int version,
            string? id,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }
}
