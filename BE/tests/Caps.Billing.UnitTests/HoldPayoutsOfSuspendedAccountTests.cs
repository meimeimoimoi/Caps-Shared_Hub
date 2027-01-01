using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Billing.Application.Features.Payouts;
using Caps.Billing.Domain;
using Caps.Common.Application;

namespace Caps.Billing.UnitTests;

public sealed class HoldPayoutsOfSuspendedAccountTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 29, 9, 0, 0, TimeSpan.Zero);
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly Guid Admin = Guid.NewGuid();

    [Fact]
    public async Task Holds_pending_and_failed_payouts_for_the_admin_for_30_days()
    {
        var store = new Store();
        var pending = store.Add(Payout());
        var failed = store.Add(Payout(p => p.Fail("bank down", Now)));

        var held = await store.Run(Suspend("gian lận hồ sơ"));

        Assert.Equal(2, held);
        foreach (var p in new[] { pending, failed })
        {
            Assert.True(p.IsHeld);
            Assert.Equal(Admin, p.HeldBy);
            Assert.Equal("Tài khoản bị khóa: gian lận hồ sơ", p.HoldReason);
            Assert.Equal(Now.AddDays(PayoutTransaction.MaxHoldReviewDays), p.HoldReviewBy);
        }
        Assert.Equal(["HELD", "HELD"], store.Outbox.Sent.Select(x => x.Change));
    }

    [Fact]
    public async Task Skips_processing_succeeded_and_already_held_payouts()
    {
        var store = new Store();
        var processing = store.Add(Payout(_ => { }));
        var succeeded = store.Add(
            Payout(p => p.ConfirmManual(Admin, "FT123", p.Amount, Now, 0, Now), start: false)
        );
        var earlier = Guid.NewGuid();
        var alreadyHeld = store.Add(Payout());
        alreadyHeld.Hold(earlier, "staff review earlier", 7, Now);

        var held = await store.Run(Suspend("gian lận"));

        Assert.Equal(0, held);
        Assert.False(processing.IsHeld);
        Assert.False(succeeded.IsHeld);
        Assert.Equal(earlier, alreadyHeld.HeldBy);
        Assert.Empty(store.Outbox.Sent);
    }

    [Theory]
    [InlineData("ACTIVE", true)]
    [InlineData("SUSPENDED", false)]
    public async Task Does_nothing_when_not_suspended_by_an_admin(string status, bool withAdmin)
    {
        var store = new Store();
        var pending = store.Add(Payout());

        var held = await store.Run(new(Expert, status, "lý do", withAdmin ? Admin : null, Now));

        Assert.Equal(0, held);
        Assert.False(pending.IsHeld);
        Assert.Empty(store.Outbox.Sent);
    }

    [Fact]
    public async Task Running_twice_holds_once_and_uses_a_default_reason()
    {
        var store = new Store();
        var pending = store.Add(Payout());

        await store.Run(Suspend(null));
        var again = await store.Run(Suspend(null));

        Assert.Equal(0, again);
        Assert.Equal("Tài khoản chuyên gia bị khóa", pending.HoldReason);
        Assert.Single(store.Outbox.Sent);
    }

    // An announced lock is not an unlock: it must not lift a lock already in force
    [Fact]
    public async Task An_announced_lock_lifts_nothing()
    {
        var store = new Store();
        await store.Run(Suspend("gian lận"));

        await store.Run(new(Expert, "LOCK_SCHEDULED", "vi phạm", Admin, Now.AddDays(1)));

        Assert.NotNull(await store.Accounts.FindAsync(Expert, default));
    }

    // Unlocked since: the same event delivered again must not lock the account back
    [Fact]
    public async Task A_lock_event_delivered_again_after_the_unlock_holds_nothing()
    {
        var store = new Store();
        await store.Run(Suspend("gian lận"));
        await store.Run(new(Expert, "ACTIVE", null, null, Now.AddDays(1)));
        var payout = store.Add(Payout());

        await store.Run(Suspend("gian lận"));

        Assert.False(payout.IsHeld);
        Assert.Null(await store.Accounts.FindAsync(Expert, default));
    }

    private static HoldPayoutsOfSuspendedAccountCommand Suspend(string? reason) =>
        new(Expert, "SUSPENDED", reason, Admin, Now);

    // PENDING by default; with a change, the attempt is started first (PROCESSING) unless start is false
    private static PayoutTransaction Payout(
        Action<PayoutTransaction>? change = null,
        bool start = true
    )
    {
        var account = PayoutTestAccounts.Account(Expert, Now, verified: true);
        var escrow = Escrow.Hold(Guid.NewGuid(), Guid.NewGuid(), 500_000, Now);
        var payout = PayoutTransaction
            .ToExpert(
                Settlement.ForRelease(escrow, 10, Now),
                Expert,
                null,
                account,
                Now.AddDays(-PayoutTransaction.HoldDays)
            )
            .WithAccount(account);
        if (change != null)
        {
            if (start)
                payout.StartAttempt(Guid.NewGuid(), Now);
            change(payout);
        }
        return payout;
    }

    private sealed class Clock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class Store : IPayoutRepository, IUnitOfWork, ITransaction
    {
        void IPayoutRepository.Add(PayoutTransaction payout) => throw new NotSupportedException();

        private readonly List<PayoutTransaction> payouts = [];

        public FakeNotificationOutbox Outbox { get; } = new();
        public FakeSuspendedAccounts Accounts { get; } = new();

        public PayoutTransaction Add(PayoutTransaction payout)
        {
            payouts.Add(payout);
            return payout;
        }

        public Task<int> Run(HoldPayoutsOfSuspendedAccountCommand command) =>
            new HoldPayoutsOfSuspendedAccountHandler(
                this,
                Accounts,
                Accounts,
                Outbox,
                this,
                new Clock()
            ).HandleAsync(command, default);

        // Every id regardless of status, as if staff changed them after the list was read
        public Task<IReadOnlyList<PayoutRecipientResponse>> ListRecipientsAsync(
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<Guid>> ListUnsentIdsForAsync(
            Guid recipientUserId,
            CancellationToken ct
        ) =>
            Task.FromResult<IReadOnlyList<Guid>>(
                payouts.Where(x => x.RecipientUserId == recipientUserId).Select(x => x.Id).ToList()
            );

        public Task<PayoutTransaction?> LockAsync(Guid id, CancellationToken ct) =>
            Task.FromResult(payouts.SingleOrDefault(x => x.Id == id));

        public Task<IReadOnlyList<PayoutTransaction>> ListAsync(
            PayoutFilter filter,
            int skip,
            int take,
            CancellationToken ct,
            string sortBy = "due",
            bool descending = true
        ) => throw new NotSupportedException();

        public Task<int> CountAsync(PayoutFilter filter, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<PayoutTransaction?> GetAsync(Guid id, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<bool> ProviderRefExistsAsync(string providerRef, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<IReadOnlyDictionary<string, long>> SumByStatusForAsync(
            Guid recipientUserId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<PayoutTransaction>> ListPaidAsync(
            DateTimeOffset paidFrom,
            DateTimeOffset paidTo,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<PayoutTransaction>> ListUnsentAsync(CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<PayoutTransaction>> ListUnsentForAsync(
            Guid recipientUserId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<ITransaction> BeginTransactionAsync(CancellationToken ct) =>
            Task.FromResult<ITransaction>(this);

        public Task SaveChangesAsync(CancellationToken ct) => Task.CompletedTask;

        public Task CommitAsync(CancellationToken ct) => Task.CompletedTask;

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }
}
