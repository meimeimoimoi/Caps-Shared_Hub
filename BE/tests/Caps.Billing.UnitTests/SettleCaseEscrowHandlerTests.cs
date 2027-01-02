using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Billing.Application.Features.Escrows;
using Caps.Billing.Domain;
using Caps.Common.Application;
using Caps.Common.Domain;

namespace Caps.Billing.UnitTests;

/// <summary>The settlement the workflow service asks for when a review case closes, against in-memory stores.</summary>
public sealed class SettleCaseEscrowHandlerTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 15, 8, 0, 0, TimeSpan.Zero);
    private const long Price = 1_000_000;

    [Fact]
    public async Task Staff_list_the_escrows_page_by_page_with_when_they_were_paid()
    {
        var escrow = Escrow.Hold(Guid.NewGuid(), Guid.NewGuid(), Price, Now);
        var handler = new ListEscrowsHandler(new Escrows(escrow));

        var page = await handler.HandleAsync(new(1, 20), default);

        var item = Assert.Single(page.Items);
        Assert.Equal(
            (1, escrow.ReviewCaseId.ToString(), Price, Now),
            (page.Total, item.ReviewCaseId, item.Amount, item.CreatedAt)
        );
        var e = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(new(1, ListEscrowsHandler.MaxPageSize + 1), default)
        );
        Assert.Equal("INVALID_PAGING", e.Code);
    }

    // Staff see the split billing really made (fee of the case, late refund), not one guessed from a fixed fee
    [Fact]
    public async Task The_escrow_list_shows_the_settled_split_and_none_while_held()
    {
        var escrow = Escrow.Hold(Guid.NewGuid(), Guid.NewGuid(), Price, Now);
        var held = Assert.Single(
            (
                await new ListEscrowsHandler(new Escrows(escrow)).HandleAsync(new(1, 20), default)
            ).Items
        );
        var split = Settlement.ForSplit(escrow, 100_000, 270_000, 630_000, Now);

        var item = Assert.Single(
            (
                await new ListEscrowsHandler(new Escrows(escrow) { Split = split }).HandleAsync(
                    new(1, 20),
                    default
                )
            ).Items
        );

        Assert.Null(held.ExpertPayoutAmount);
        Assert.Equal(
            (100_000L, 630_000L, 270_000L),
            (item.UserRefundAmount, item.ExpertPayoutAmount, item.PlatformFeeAmount)
        );
    }

    // The escrow list says a case is paid out only once every transfer out of it went through
    [Fact]
    public async Task The_escrow_list_shows_the_expert_payout_and_when_the_money_left()
    {
        var escrow = Escrow.Hold(Guid.NewGuid(), Guid.NewGuid(), Price, Now);
        var sent = Now.AddDays(9);
        CaseTransfer Transfer(string type, string status, DateTimeOffset? at) =>
            new(escrow.ReviewCaseId, type, status, at);

        var partly = await new ListEscrowsHandler(
            new Escrows(
                escrow,
                Transfer(PayoutType.ExpertPayout, PayoutStatus.Succeeded, sent),
                Transfer(PayoutType.UserRefund, PayoutStatus.Pending, null)
            )
        ).HandleAsync(new(1, 20), default);
        var paid = await new ListEscrowsHandler(
            new Escrows(escrow, Transfer(PayoutType.ExpertPayout, PayoutStatus.Succeeded, sent))
        ).HandleAsync(new(1, 20), default);

        var p = Assert.Single(partly.Items);
        Assert.Equal(
            (PayoutStatus.Succeeded, PayoutStatus.Pending, (DateTimeOffset?)null),
            (p.PayoutStatus, p.RefundStatus, p.TransferredAt)
        );
        Assert.Equal(sent, Assert.Single(paid.Items).TransferredAt);
    }

    // The expert hears the income is recorded, with the 7-day hold, at the email from the review case
    [Fact]
    public async Task Settling_tells_the_expert_the_income_is_recorded()
    {
        var run = new Run();

        await run.SettleAsync(0, 400_000, 600_000);

        var notice = Assert.Single(run.Outbox.Sent);
        Assert.Equal(
            ("RECORDED", run.Expert, "expert@caps.test", 600_000L),
            (notice.Change, notice.ExpertUserId, notice.Email, notice.Amount)
        );
        Assert.Equal(Now.AddDays(PayoutTransaction.HoldDays), notice.TransferableFrom);
    }

    // Locked on the 10th, a case accepted on the 12th: that income must wait for the admin too (2026-12-19)
    [Fact]
    public async Task Income_settled_while_the_expert_is_locked_is_held()
    {
        var run = new Run();
        var admin = Guid.NewGuid();
        await run.Suspended.SaveAsync(
            SuspendedAccount.Of(run.Expert, "gian lận", admin, Now.AddDays(-2)),
            default
        );

        await run.SettleAsync(100_000, 300_000, 600_000);

        var payouts = Assert.Single(run.Settlements.Added).PayoutTransactions;
        var income = payouts.Single(x => x.PayoutType == PayoutType.ExpertPayout);
        Assert.Equal((admin, "Tài khoản bị khóa: gian lận"), (income.HeldBy, income.HoldReason));
        // The client is not locked: their refund goes out as usual
        Assert.False(payouts.Single(x => x.PayoutType == PayoutType.UserRefund).IsHeld);
        Assert.Equal(["RECORDED", "HELD"], run.Outbox.Sent.Select(x => x.Change));
    }

    [Fact]
    public async Task An_on_time_case_pays_the_expert_and_empties_the_held_credits()
    {
        var run = new Run();
        run.BankAccounts.Add(Account(run.Expert, isDefault: false, "1111"));
        run.BankAccounts.Add(Account(run.Expert, isDefault: true, "2345"));

        await run.SettleAsync(refund: 0, fee: 400_000, payout: 600_000);

        Assert.Equal(EscrowStatus.Released, run.Escrow.Status);
        Assert.Equal(0, run.Wallet.Held);
        Assert.Equal(0, run.Wallet.Balance);
        var settlement = Assert.Single(run.Settlements.Added);
        Assert.Equal(400_000, settlement.PlatformFeeAmount);
        var payout = Assert.Single(settlement.PayoutTransactions);
        Assert.Equal(600_000, payout.Amount);
        Assert.Equal(run.Expert, payout.RecipientUserId);
        Assert.Equal(PayoutStatus.Pending, payout.Status);
        Assert.Equal("2345", payout.SnapAccountLast4);
        Assert.Single(run.Ledger.Added);
        Assert.Equal(1, run.UnitOfWork.Saves);
        Assert.Equal(1, run.UnitOfWork.Commits);
    }

    // The accept reached billing but the workflow failed to save it; the client then disputes and wins 50%:
    // the dispute's split replaces the unsent one instead of leaving the case stuck (AUD-006)
    [Fact]
    public async Task A_different_split_before_any_money_left_replaces_the_old_one()
    {
        var run = new Run();
        await run.SettleAsync(0, 400_000, 600_000);
        await run.SettleAsync(0, 400_000, 600_000);

        // Closed by the deadline: the client's refund waits while the expert may contest it
        var refundFrom = Now.AddDays(2);
        await run.Handler.HandleAsync(
            new(run.CaseId, run.Expert, 500_000, 500_000, 0, RefundFrom: refundFrom),
            default
        );

        var settlement = Assert.Single(run.Settlements.Added);
        Assert.Equal(
            (500_000L, 500_000L, 0L),
            (
                settlement.UserRefundAmount,
                settlement.PlatformFeeAmount,
                settlement.ExpertPayoutAmount
            )
        );
        Assert.Equal(PayoutStatus.Cancelled, Assert.Single(settlement.PayoutTransactions).Status);
        var refund = Assert.Single(run.Payouts.Added);
        Assert.Equal((500_000L, refundFrom), (refund.Amount, refund.TransferableFrom));
    }

    // Refunded, but the workflow failed to save it and the client later accepts: the refund stays a refund
    [Fact]
    public async Task A_refunded_fee_is_never_split_again()
    {
        var run = new Run();
        run.Escrow.Refund(Now);
        run.Settlements.Add(Settlement.ForRefund(run.Escrow, Now));

        var e = await Assert.ThrowsAsync<AppException>(() => run.SettleAsync(0, 400_000, 600_000));

        Assert.Equal("ESCROW_NOT_HELD", e.Code);
        Assert.Empty(run.Payouts.Added);
    }

    [Fact]
    public async Task A_late_delivery_refunds_the_client_by_bank_not_as_credits()
    {
        var run = new Run();

        await run.SettleAsync(refund: 500_000, fee: 400_000, payout: 100_000);

        // The fee was paid by bank: nothing comes back to the wallet
        Assert.Equal(0, run.Wallet.Balance);
        Assert.Equal(0, run.Wallet.Held);
        Assert.Single(run.Ledger.Added);
        var settlement = Assert.Single(run.Settlements.Added);
        Assert.Equal(500_000, settlement.UserRefundAmount);
        var refund = Assert.Single(
            settlement.PayoutTransactions,
            x => x.PayoutType == PayoutType.UserRefund
        );
        Assert.Equal(500_000, refund.Amount);
        Assert.Equal(run.Escrow.UserId, refund.RecipientUserId);
        // Owed at once: no 7-day hold like an expert's share
        Assert.Equal(refund.CreatedAt, refund.TransferableFrom);
        Assert.Equal(
            100_000,
            Assert
                .Single(settlement.PayoutTransactions, x => x.PayoutType == PayoutType.ExpertPayout)
                .Amount
        );
        // The client hears the refund is recorded (with its kind, so the notice points at their wallet)
        var notice = Assert.Single(run.Outbox.Sent, x => x.PayoutType == PayoutType.UserRefund);
        Assert.Equal(run.Escrow.UserId, notice.ExpertUserId);
        Assert.Equal("RECORDED", notice.Change);
        // Mailed to the email the fee was paid with, so the client also hears it outside the site
        Assert.Equal(Payers.Email, refund.RecipientEmail);
        Assert.Equal(Payers.Email, notice.Email);
    }

    [Fact]
    public async Task A_full_refund_creates_only_the_client_refund()
    {
        var run = new Run();

        await run.SettleAsync(refund: Price, fee: 0, payout: 0);

        Assert.Equal(0, run.Wallet.Balance);
        var payout = Assert.Single(Assert.Single(run.Settlements.Added).PayoutTransactions);
        Assert.Equal(PayoutType.UserRefund, payout.PayoutType);
        Assert.Equal(Price, payout.Amount);
        Assert.Single(run.Ledger.Added);
    }

    [Fact]
    public async Task An_expert_without_a_default_account_still_gets_a_pending_payout()
    {
        var run = new Run();
        run.BankAccounts.Add(Account(run.Expert, isDefault: false, "1111"));

        await run.SettleAsync(refund: 0, fee: 400_000, payout: 600_000);

        var payout = Assert.Single(Assert.Single(run.Settlements.Added).PayoutTransactions);
        Assert.Null(payout.BankAccountId);
        Assert.Null(payout.SnapAccountLast4);
    }

    [Fact]
    public async Task Settling_again_pays_nothing_twice()
    {
        var run = new Run();
        await run.SettleAsync(refund: 0, fee: 400_000, payout: 600_000);

        await run.SettleAsync(refund: 0, fee: 400_000, payout: 600_000);

        Assert.Single(run.Settlements.Added);
        Assert.Single(run.Ledger.Added);
        Assert.Equal(1, run.UnitOfWork.Saves);
    }

    [Fact]
    public async Task A_split_that_does_not_add_up_moves_no_credits()
    {
        var run = new Run();

        var error = await Assert.ThrowsAsync<AppException>(() =>
            run.SettleAsync(refund: 0, fee: 400_000, payout: 700_000)
        );

        Assert.Equal("SETTLEMENT_MISMATCH", error.Code);
        Assert.Equal(EscrowStatus.Held, run.Escrow.Status);
        Assert.Equal(Price, run.Wallet.Held);
        Assert.Empty(run.Settlements.Added);
        Assert.Equal(0, run.UnitOfWork.Commits);
    }

    [Fact]
    public async Task A_case_without_an_escrow_is_reported()
    {
        var run = new Run();

        var error = await Assert.ThrowsAsync<AppException>(() =>
            run.Handler.HandleAsync(
                new(Guid.NewGuid(), run.Expert, 0, 400_000, 600_000),
                CancellationToken.None
            )
        );

        Assert.Equal("ESCROW_NOT_FOUND", error.Code);
        Assert.Equal(0, run.UnitOfWork.Commits);
    }

    // A wrong expert id in the admin's final split must not order money for someone else
    [Fact]
    public async Task A_reviewed_split_naming_another_expert_is_refused()
    {
        var run = new Run();
        await run.SettleAsync(0, 400_000, 600_000);
        var commits = run.UnitOfWork.Commits;

        var error = await Assert.ThrowsAsync<AppException>(() =>
            run.EndReview.HandleAsync(new(run.CaseId, Guid.NewGuid(), 0, 300_000, 700_000), default)
        );

        Assert.Equal("SETTLEMENT_EXPERT_MISMATCH", error.Code);
        Assert.Equal(commits, run.UnitOfWork.Commits);
        Assert.Equal(600_000, Assert.Single(run.Settlements.Added).ExpertPayoutAmount);
    }

    private static BankAccount Account(Guid owner, bool isDefault, string last4) =>
        BankAccount.Register(
            owner,
            new BankAccountDetails("970436", "Vietcombank", "NGUYEN VAN A"),
            new ProtectedAccountNumber("cipher", "hash" + last4, last4),
            isDefault,
            Now
        );

    /// <summary>One client with the case price held in escrow, and the handler wired to in-memory stores.</summary>
    private sealed class Run
    {
        public Guid Expert { get; } = Guid.NewGuid();
        public Guid CaseId { get; } = Guid.NewGuid();
        public CreditWallet Wallet { get; }
        public Escrow Escrow { get; }
        public Settlements Settlements { get; } = new();
        public Ledger Ledger { get; } = new();
        public BankAccounts BankAccounts { get; } = new();
        public UnitOfWork UnitOfWork { get; } = new();
        public FakeNotificationOutbox Outbox { get; } = new();
        public FakeSuspendedAccounts Suspended { get; } = new();
        public Payouts Payouts { get; } = new();
        public EndCaseReviewHandler EndReview { get; }
        public SettleCaseEscrowHandler Handler { get; }

        public Run()
        {
            var client = Guid.NewGuid();
            Wallet = CreditWallet.Open(client, Now);
            Wallet.Credit(Price, Now);
            Wallet.Hold(Price, Now);
            Escrow = Escrow.Hold(client, CaseId, Price, Now);
            EndReview = new EndCaseReviewHandler(
                new Escrows(Escrow),
                Settlements,
                Payouts,
                BankAccounts,
                new Payers(),
                Outbox,
                Suspended.Payouts,
                UnitOfWork,
                new FixedClock()
            );
            Handler = new SettleCaseEscrowHandler(
                new Escrows(Escrow),
                new Wallets(Wallet),
                Ledger,
                Settlements,
                BankAccounts,
                new Payers(),
                new UserLock(),
                UnitOfWork,
                new FixedClock(),
                Outbox,
                Suspended.Payouts,
                EndReview
            );
        }

        public Task SettleAsync(long refund, long fee, long payout) =>
            Handler.HandleAsync(
                new(CaseId, Expert, refund, fee, payout, "expert@caps.test"),
                CancellationToken.None
            );
    }

    private sealed class FixedClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class Escrows(Escrow escrow, params CaseTransfer[] transfers) : IEscrowRepository
    {
        public Task<Escrow?> LockByReviewCaseAsync(Guid reviewCaseId, CancellationToken ct) =>
            Task.FromResult(escrow.ReviewCaseId == reviewCaseId ? escrow : null);

        public void Add(Escrow added) => throw new NotSupportedException();

        public Task<int> CountAsync(CancellationToken ct) => Task.FromResult(1);

        public Task<IReadOnlyList<Escrow>> ListAsync(int skip, int take, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<Escrow>>(skip == 0 && take > 0 ? [escrow] : []);

        public Task<IReadOnlyList<CaseTransfer>> TransfersAsync(
            IReadOnlyCollection<Guid> reviewCaseIds,
            CancellationToken ct
        ) => Task.FromResult<IReadOnlyList<CaseTransfer>>(transfers);

        public Settlement? Split { get; init; }

        public Task<IReadOnlyList<Settlement>> SettlementsAsync(
            IReadOnlyCollection<Guid> reviewCaseIds,
            CancellationToken ct
        ) => Task.FromResult<IReadOnlyList<Settlement>>(Split is { } s ? [s] : []);
    }

    private sealed class Wallets(CreditWallet wallet) : ICreditWalletRepository
    {
        public Task<CreditWallet?> FindAsync(Guid userId, CancellationToken ct) =>
            FindForUpdateAsync(userId, ct);

        public Task<CreditWallet?> FindForUpdateAsync(Guid userId, CancellationToken ct) =>
            Task.FromResult(wallet.UserId == userId ? wallet : null);

        public void Add(CreditWallet added) => throw new NotSupportedException();
    }

    private sealed class Ledger : ICreditLedgerRepository
    {
        public List<CreditLedger> Added { get; } = [];

        public Task<IReadOnlyList<CreditLedger>> ListAsync(
            Guid userId,
            int skip,
            int take,
            CancellationToken ct
        ) => Task.FromResult<IReadOnlyList<CreditLedger>>(Added);

        public Task<int> CountAsync(Guid userId, CancellationToken ct) =>
            Task.FromResult(Added.Count);

        public Task<CreditLedger?> FindByIdempotencyKeyAsync(
            string idempotencyKey,
            CancellationToken ct
        ) => Task.FromResult(Added.FirstOrDefault(x => x.IdempotencyKey == idempotencyKey));

        public void Add(CreditLedger entry) => Added.Add(entry);
    }

    private sealed class Settlements : ISettlementRepository
    {
        public List<Settlement> Added { get; } = [];

        public void Add(Settlement settlement) => Added.Add(settlement);

        public Task<Settlement?> FindByReviewCaseAsync(Guid reviewCaseId, CancellationToken ct) =>
            Task.FromResult(Added.SingleOrDefault(x => x.ReviewCaseId == reviewCaseId));

        public Task<Settlement?> LockWithPayoutsAsync(Guid reviewCaseId, CancellationToken ct) =>
            FindByReviewCaseAsync(reviewCaseId, ct);
    }

    private sealed class BankAccounts : IBankAccountRepository
    {
        private readonly List<BankAccount> accounts = [];

        public Task<IReadOnlyList<BankAccount>> ListAsync(Guid userId, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<BankAccount>>(
                accounts.Where(x => x.UserId == userId).ToList()
            );

        public Task<IReadOnlyList<BankAccount>> ListForUpdateAsync(
            Guid userId,
            CancellationToken ct
        ) => ListAsync(userId, ct);

        public void Add(BankAccount account) => accounts.Add(account);

        public Task<BankAccount?> FindAsync(Guid id, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<BankAccount>> ListByStatusAsync(
            string? status,
            string? ownerKind,
            int skip,
            int take,
            string? sortBy,
            bool descending,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<int> CountByStatusAsync(
            string? status,
            string? ownerKind,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }

    /// <summary>Only new orders are kept; nothing else is read in these tests.</summary>
    private sealed class Payouts : IPayoutRepository
    {
        public List<PayoutTransaction> Added { get; } = [];

        public void Add(PayoutTransaction payout) => Added.Add(payout);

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

        public Task<IReadOnlyDictionary<string, long>> SumByStatusForAsync(
            Guid recipientUserId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<PayoutTransaction?> LockAsync(Guid id, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<PayoutTransaction?> GetAsync(Guid id, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<bool> ProviderRefExistsAsync(string providerRef, CancellationToken ct) =>
            throw new NotSupportedException();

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

        public Task<IReadOnlyList<Guid>> ListUnsentIdsForAsync(
            Guid recipientUserId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<PayoutRecipientResponse>> ListRecipientsAsync(
            CancellationToken ct
        ) => throw new NotSupportedException();
    }

    private sealed class Payers : ICasePayerEmail
    {
        public const string Email = "client@example.test";

        public Task<string?> FindPayerEmailAsync(
            Guid reviewCaseId,
            Guid userId,
            CancellationToken ct
        ) => Task.FromResult<string?>(Email);
    }

    private sealed class UserLock : IBillingUserLock
    {
        public Task AcquireAsync(Guid userId, CancellationToken ct) => Task.CompletedTask;
    }

    private sealed class UnitOfWork : IUnitOfWork
    {
        public int Saves { get; private set; }
        public int Commits { get; private set; }

        public Task<ITransaction> BeginTransactionAsync(CancellationToken ct) =>
            Task.FromResult<ITransaction>(new Transaction(this));

        public Task SaveChangesAsync(CancellationToken ct)
        {
            Saves++;
            return Task.CompletedTask;
        }

        private sealed class Transaction(UnitOfWork owner) : ITransaction
        {
            public Task CommitAsync(CancellationToken ct)
            {
                owner.Commits++;
                return Task.CompletedTask;
            }

            public ValueTask DisposeAsync() => ValueTask.CompletedTask;
        }
    }
}
