using Caps.Auth.Application;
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

public sealed class LogoutHandlerTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 13, 8, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task Logging_out_a_rotated_token_revokes_its_successors_and_all_other_sessions()
    {
        var fixture = new Fixture();
        var original = fixture.Tokens.Find("original");
        original.Revoke(Now);
        var successor = fixture.Tokens.Issue(fixture.User.Id, "successor", original.Id);
        successor.Revoke(Now);
        fixture.Tokens.Issue(fixture.User.Id, "latest", successor.Id);

        await fixture.LogoutAsync("original");

        Assert.All(
            fixture.Tokens.Items.Where(t => t.UserId == fixture.User.Id),
            token => Assert.True(token.IsRevoked)
        );
        Assert.False(fixture.Tokens.Find("foreign").IsRevoked);
        Assert.Equal(1, fixture.User.TokenVersion);
        Assert.Equal((fixture.User.Id, 1), fixture.Revocations.Published!.Value);
        Assert.Equal((fixture.User.Id, 1), Assert.Single(fixture.Outbox.Accounts));
        Assert.Equal("access-jti", Assert.Single(fixture.Outbox.TokenIds));
        Assert.Equal("access-jti", Assert.Single(fixture.Revocations.TokenIds));
        Assert.Equal(
            [
                ("SESSION_REVOKED", fixture.User.Id, "REFRESH_TOKEN_REUSED"),
                ("LOGOUT", fixture.User.Id, null),
            ],
            fixture.Log.Entries
        );
    }

    [Fact]
    public async Task Normal_logout_keeps_other_devices_signed_in()
    {
        var fixture = new Fixture();

        await fixture.LogoutAsync("original");

        Assert.True(fixture.Tokens.Find("original").IsRevoked);
        Assert.False(fixture.Tokens.Find("other-device").IsRevoked);
        Assert.Equal(0, fixture.User.TokenVersion);
        Assert.Null(fixture.Revocations.Published);
        Assert.Empty(fixture.Outbox.Accounts);
        Assert.Equal("access-jti", Assert.Single(fixture.Outbox.TokenIds));
        Assert.Equal("access-jti", Assert.Single(fixture.Revocations.TokenIds));
        Assert.Equal([("LOGOUT", fixture.User.Id, null)], fixture.Log.Entries);
    }

    [Fact]
    public async Task An_expired_rotated_token_cannot_revoke_newer_sessions_by_refresh_or_logout()
    {
        var fixture = new Fixture();
        var expired = fixture.Tokens.Issue(fixture.User.Id, "expired", expiresAt: Now);
        expired.Revoke(Now);
        fixture.Tokens.Issue(fixture.User.Id, "successor", expired.Id);
        await Assert.ThrowsAsync<AppException>(() =>
            fixture.RefreshHandler.HandleAsync(new("expired"), default)
        );
        await fixture.LogoutAsync("expired");
        Assert.Equal(0, fixture.User.TokenVersion);
        Assert.False(fixture.Tokens.Find("successor").IsRevoked);
        Assert.False(fixture.Tokens.Find("other-device").IsRevoked);
        Assert.Null(fixture.Revocations.Published);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("missing")]
    [InlineData("foreign")]
    public async Task A_missing_or_unowned_refresh_token_only_revokes_the_supplied_access_token(
        string? refreshToken
    )
    {
        var fixture = new Fixture();
        var foreign = fixture.Tokens.Find("foreign");
        fixture.Tokens.Issue(foreign.UserId, "foreign-successor", foreign.Id);

        await fixture.LogoutAsync(refreshToken);

        Assert.All(fixture.Tokens.Items, token => Assert.False(token.IsRevoked));
        Assert.Equal(0, fixture.User.TokenVersion);
        Assert.Null(fixture.Revocations.Published);
        Assert.Equal("access-jti", Assert.Single(fixture.Revocations.TokenIds));
    }

    [Fact]
    public async Task A_failed_commit_does_not_publish_revocation()
    {
        var fixture = new Fixture();
        var original = fixture.Tokens.Find("original");
        original.Revoke(Now);
        fixture.Tokens.Issue(fixture.User.Id, "successor", original.Id);
        fixture.UnitOfWork.FailCommit = true;

        await Assert.ThrowsAsync<InvalidOperationException>(() => fixture.LogoutAsync("original"));

        Assert.Null(fixture.Revocations.Published);
        Assert.Empty(fixture.Revocations.TokenIds);
    }

    private sealed class Fixture
    {
        public User User { get; } = User.Register("owner@caps.test", "Owner", "hash", Now);
        public FakeTokens Tokens { get; } = new();
        public FakeUnitOfWork UnitOfWork { get; } = new();
        public FakeRevocations Revocations { get; }
        public FakeRevocationOutbox Outbox { get; } = new();
        public RecordingAuthenticationLog Log { get; } = new();
        public RefreshSessionHandler RefreshHandler { get; }
        private LogoutHandler Handler { get; }

        public Fixture()
        {
            User.VerifyEmail(Now);
            Tokens.Issue(User.Id, "original");
            Tokens.Issue(User.Id, "other-device");
            Tokens.Issue(Guid.NewGuid(), "foreign");
            var clock = new FixedClock();
            var unused = new UnusedSessionIssuance();
            var outbox = Outbox;
            var sessions = new SessionIssuer(
                unused,
                unused,
                Tokens,
                outbox,
                Log,
                new AuthOptions(),
                clock
            );
            Revocations = new(UnitOfWork);
            RefreshHandler = new(
                new FakeUsers(User),
                Tokens,
                sessions,
                Revocations,
                UnitOfWork,
                clock
            );
            Handler = new(
                new FakeUsers(User),
                Tokens,
                sessions,
                outbox,
                Revocations,
                UnitOfWork,
                clock,
                Log
            );
        }

        public Task LogoutAsync(string? refreshToken) =>
            Handler.HandleAsync(
                new(User.Id, refreshToken, "access-jti", Now.AddMinutes(15)),
                default
            );
    }

    private sealed class FixedClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class FakeRevocationOutbox : ISessionRevocationOutbox
    {
        public List<(Guid, int)> Accounts { get; } = [];
        public List<string> TokenIds { get; } = [];

        public void RevokeAll(Guid userId, int tokenVersion, DateTimeOffset expiresAt) =>
            Accounts.Add((userId, tokenVersion));

        public void RevokeToken(Guid userId, string tokenId, DateTimeOffset expiresAt) =>
            TokenIds.Add(tokenId);
    }

    private sealed class FakeTokens : IRefreshTokenRepository
    {
        public List<AuthRefreshToken> Items { get; } = [];

        public AuthRefreshToken Issue(
            Guid userId,
            string raw,
            Guid? rotatedFrom = null,
            DateTimeOffset? expiresAt = null
        )
        {
            var token = AuthRefreshToken.Issue(
                userId,
                OpaqueTokens.Hash(raw),
                Now,
                expiresAt ?? Now.AddDays(7),
                rotatedFrom
            );
            Items.Add(token);
            return token;
        }

        public AuthRefreshToken Find(string raw) =>
            Items.Single(t => t.TokenHash == OpaqueTokens.Hash(raw));

        public Task<AuthRefreshToken?> FindForUserAsync(
            string tokenHash,
            Guid userId,
            CancellationToken ct
        ) =>
            Task.FromResult(
                Items.SingleOrDefault(t => t.TokenHash == tokenHash && t.UserId == userId)
            );

        public Task<bool> HasSuccessorAsync(Guid id, CancellationToken ct) =>
            Task.FromResult(Items.Any(t => t.RotatedFrom == id));

        public Task RevokeAllActiveAsync(Guid userId, DateTimeOffset now, CancellationToken ct)
        {
            foreach (var token in Items.Where(t => t.UserId == userId && !t.IsRevoked))
                token.Revoke(now);
            return Task.CompletedTask;
        }

        public Task<(Guid Id, Guid UserId)?> FindByHashAsync(
            string tokenHash,
            CancellationToken ct
        ) =>
            Task.FromResult<(Guid Id, Guid UserId)?>(
                Items.FirstOrDefault(t => t.TokenHash == tokenHash) is { } found
                    ? (found.Id, found.UserId)
                    : null
            );

        public Task<AuthRefreshToken> GetAsync(Guid id, CancellationToken ct) =>
            Task.FromResult(Items.Single(t => t.Id == id));

        public void Add(AuthRefreshToken token) => throw new NotSupportedException();
    }

    private sealed class FakeUsers(User user) : IUserRepository
    {
        public Task<User?> LockAsync(Guid id, CancellationToken ct) =>
            Task.FromResult<User?>(id == user.Id ? user : null);

        public Task<Guid[]> ListDueSuspensionsAsync(DateTimeOffset now, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<User?> FindAsync(Guid id, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<UserSessionState?> GetSessionStateAsync(Guid id, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<Guid?> FindIdByEmailAsync(string normalizedEmail, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<Guid?> FindIdByGoogleSubjectAsync(string googleSubject, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<bool> EmailExistsAsync(string normalizedEmail, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<bool> HasRoleAsync(Guid userId, string roleCode, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task AddAsync(User newUser, string roleCode, CancellationToken ct) =>
            throw new NotSupportedException();
    }

    private sealed class UnusedSessionIssuance : IUserProfileReader, IAccessTokenIssuer
    {
        public Task<MeResponse> DescribeAsync(
            User user,
            CancellationToken ct,
            bool isNew = false
        ) => throw new NotSupportedException();

        public AccessToken Issue(
            User user,
            IReadOnlyCollection<string> roles,
            IReadOnlyCollection<string> permissions,
            Guid? sessionId = null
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
        public List<string> TokenIds { get; } = [];

        public Task RevokeAllAsync(Guid userId, int tokenVersion, CancellationToken ct)
        {
            Assert.True(unitOfWork.Committed);
            Published = (userId, tokenVersion);
            return Task.CompletedTask;
        }

        public Task RevokeTokenAsync(string tokenId, DateTimeOffset expiresAt, CancellationToken ct)
        {
            TokenIds.Add(tokenId);
            return Task.CompletedTask;
        }

        public Task<bool?> IsRevokedAsync(
            Guid userId,
            int tokenVersion,
            string? tokenId,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }
}
