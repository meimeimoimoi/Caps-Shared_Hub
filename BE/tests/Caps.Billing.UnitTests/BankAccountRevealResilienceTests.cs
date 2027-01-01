using System.Security.Cryptography;
using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.Common;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Billing.Application.Features.BankAccounts;
using Caps.Billing.Application.Features.Payouts;
using Caps.Billing.Domain;
using Caps.Billing.Infrastructure.Security;
using Caps.Common.Application;
using Caps.Common.Domain;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Logging;

namespace Caps.Billing.UnitTests;

public sealed class BankAccountRevealResilienceTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 16, 10, 0, 0, TimeSpan.Zero);
    private static readonly AccountNumberProtectionOptions HashOptions = new()
    {
        HashKey = "0123456789abcdef0123456789abcdef",
    };

    [Fact]
    public void TryReveal_returns_clear_number_when_key_is_available_and_logs_nothing()
    {
        var logger = new RecordingLogger<AccountNumberProtector>();
        var protector = new AccountNumberProtector(
            new EphemeralDataProtectionProvider(),
            HashOptions,
            logger
        );
        var protectedNumber = protector.Protect("0123456789");

        var revealed = protector.TryReveal(protectedNumber.Encrypted, Guid.NewGuid());

        Assert.Equal("0123456789", revealed);
        Assert.Empty(logger.Entries);
    }

    [Fact]
    public void TryReveal_returns_null_and_logs_warning_with_account_id_only_when_key_unavailable()
    {
        const string clearNumber = "0123456789";
        var oldProtector = new AccountNumberProtector(
            new EphemeralDataProtectionProvider(),
            HashOptions
        );
        var protectedNumber = oldProtector.Protect(clearNumber);

        var logger = new RecordingLogger<AccountNumberProtector>();
        var rotatedProtector = new AccountNumberProtector(
            new EphemeralDataProtectionProvider(),
            HashOptions,
            logger
        );
        var accountId = Guid.NewGuid();

        Assert.Throws<CryptographicException>(() =>
            rotatedProtector.Reveal(protectedNumber.Encrypted)
        );
        var revealed = rotatedProtector.TryReveal(protectedNumber.Encrypted, accountId);

        Assert.Null(revealed);
        var entry = Assert.Single(logger.Entries);
        Assert.Equal(LogLevel.Warning, entry.Level);
        Assert.Contains(accountId.ToString(), entry.Message, StringComparison.Ordinal);
        Assert.DoesNotContain(protectedNumber.Encrypted, entry.Message, StringComparison.Ordinal);
        Assert.DoesNotContain(clearNumber, entry.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Listing_bank_accounts_for_review_keeps_valid_rows_and_masks_unreadable_rows()
    {
        var owner = Guid.NewGuid();
        var oldProtector = new AccountNumberProtector(
            new EphemeralDataProtectionProvider(),
            HashOptions
        );
        var currentProtector = new AccountNumberProtector(
            new EphemeralDataProtectionProvider(),
            HashOptions
        );

        var unreadable = BankAccount.Register(
            owner,
            new("970422", "Vietcombank", "NGUYEN VAN A"),
            oldProtector.Protect("111122223333"),
            isDefault: false,
            Now
        );
        var readable = BankAccount.Register(
            owner,
            new("970436", "Techcombank", "NGUYEN VAN A"),
            currentProtector.Protect("999988887777"),
            isDefault: true,
            Now.AddMinutes(1)
        );

        var store = new Store([unreadable, readable]);
        var handler = new ListBankAccountsForReviewHandler(store, currentProtector);

        var page = await handler.HandleAsync(new(null, 1, 20), default);

        Assert.Equal(2, page.Total);
        Assert.Equal(2, page.Items.Length);
        var maskedItem = Assert.Single(page.Items, x => x.Id == unreadable.Id.ToString());
        var validItem = Assert.Single(page.Items, x => x.Id == readable.Id.ToString());
        Assert.Equal(ReviewBankAccountResponse.UnavailableAccountNumber, maskedItem.AccountNumber);
        Assert.Equal("999988887777", validItem.AccountNumber);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Reviewing_an_unreadable_bank_account_succeeds_and_returns_masked_placeholder(
        bool verify
    )
    {
        var owner = Guid.NewGuid();
        var oldProtector = new AccountNumberProtector(
            new EphemeralDataProtectionProvider(),
            HashOptions
        );
        var currentProtector = new AccountNumberProtector(
            new EphemeralDataProtectionProvider(),
            HashOptions
        );

        var unreadable = BankAccount.Register(
            owner,
            new("970422", "Vietcombank", "NGUYEN VAN A"),
            oldProtector.Protect("111122223333"),
            isDefault: true,
            Now,
            "expert@caps.test"
        );
        var store = new Store([unreadable]);
        var handler = new ReviewBankAccountHandler(
            store,
            currentProtector,
            store,
            store,
            new FixedClock(),
            store,
            store.Outbox
        );

        var response = await handler.HandleAsync(
            new(unreadable.Id, Guid.NewGuid(), verify, verify ? null : "Wrong holder name"),
            default
        );

        Assert.Equal(ReviewBankAccountResponse.UnavailableAccountNumber, response.AccountNumber);
        Assert.Equal(
            verify ? BankAccountStatus.Verified : BankAccountStatus.Rejected,
            response.Status
        );
        Assert.Equal(1, store.Saves);
        Assert.Equal(1, store.Commits);
    }

    [Fact]
    public async Task Getting_manual_payout_transfer_info_throws_conflict_when_key_is_unavailable()
    {
        var owner = Guid.NewGuid();
        var oldProtector = new AccountNumberProtector(
            new EphemeralDataProtectionProvider(),
            HashOptions
        );
        var currentProtector = new AccountNumberProtector(
            new EphemeralDataProtectionProvider(),
            HashOptions
        );

        var account = BankAccount.Register(
            owner,
            new("970422", "Vietcombank", "NGUYEN VAN A"),
            oldProtector.Protect("0123456789"),
            isDefault: true,
            Now
        );
        account.Verify(Guid.NewGuid(), Now);

        var store = new Store([account], payoutAccount: account);
        var handler = new GetPayoutTransferInfoHandler(store, store, currentProtector);

        var error = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(new(store.Payout.Id), default)
        );

        Assert.Equal(ErrorType.Conflict, error.Type);
        Assert.Equal("BANK_ACCOUNT_NUMBER_UNAVAILABLE", error.Code);
    }

    [Fact]
    public async Task Transferring_payout_throws_conflict_before_mutating_payout_or_calling_gateway()
    {
        var owner = Guid.NewGuid();
        var oldProtector = new AccountNumberProtector(
            new EphemeralDataProtectionProvider(),
            HashOptions
        );
        var currentProtector = new AccountNumberProtector(
            new EphemeralDataProtectionProvider(),
            HashOptions
        );

        var defaultAccount = BankAccount.Register(
            owner,
            new("970422", "Vietcombank", "NGUYEN VAN A"),
            oldProtector.Protect("0123456789"),
            isDefault: true,
            Now
        );
        defaultAccount.Verify(Guid.NewGuid(), Now);

        // Payout has no snapshot account yet, so PayoutAccounts.PickAsync selects defaultAccount.
        // TryReveal must run before PayoutAccounts.Use / StartAttempt so payout stays untouched.
        var store = new Store([defaultAccount], payoutAccount: null, expertId: owner);
        var handler = new TransferPayoutHandler(
            store,
            store,
            currentProtector,
            store.Gateway,
            store,
            new FixedClock(),
            WorkCalendar.WeekendsOnly,
            store.Outbox,
            new PayoutFeePolicy(3_300)
        );

        var error = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(new(store.Payout.Id, Guid.NewGuid()), default)
        );

        Assert.Equal(ErrorType.Conflict, error.Type);
        Assert.Equal("BANK_ACCOUNT_NUMBER_UNAVAILABLE", error.Code);
        Assert.Equal(PayoutStatus.Pending, store.Payout.Status);
        Assert.Equal(0, store.Payout.AttemptCount);
        Assert.Null(store.Payout.BankAccountId);
        Assert.Equal(0, store.Saves);
        Assert.Equal(0, store.Commits);
        Assert.Empty(store.Outbox.Audits);
        Assert.Empty(store.Gateway.SubmittedOrders);
    }

    private sealed class RecordingLogger<T> : ILogger<T>
    {
        public List<(LogLevel Level, string Message)> Entries { get; } = [];

        public IDisposable? BeginScope<TState>(TState state)
            where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(
            LogLevel logLevel,
            EventId eventId,
            TState state,
            Exception? exception,
            Func<TState, Exception?, string> formatter
        ) => Entries.Add((logLevel, formatter(state, exception)));
    }

    private sealed class FixedClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class FakeGateway : IPayoutGateway
    {
        public List<PayoutOrder> SubmittedOrders { get; } = [];

        public bool IsAvailable => true;

        public Task<long?> GetBalanceAsync(CancellationToken ct) => Task.FromResult<long?>(null);

        public Task<PayoutSubmission> SubmitAsync(PayoutOrder order, CancellationToken ct)
        {
            SubmittedOrders.Add(order);
            return Task.FromResult(
                new PayoutSubmission(new("po_1", PayoutStatus.Processing, null), null)
            );
        }

        public Task<PayoutReport?> FindAsync(
            string? providerRef,
            string reference,
            CancellationToken ct
        ) => Task.FromResult<PayoutReport?>(null);
    }

    private sealed class Store
        : IBankAccountRepository,
            IPayoutRepository,
            IBillingUserLock,
            IUnitOfWork,
            ITransaction
    {
        void IPayoutRepository.Add(PayoutTransaction payout) => throw new NotSupportedException();

        private readonly List<BankAccount> bankAccounts;

        public Store(
            IEnumerable<BankAccount> bankAccounts,
            BankAccount? payoutAccount = null,
            Guid? expertId = null
        )
        {
            this.bankAccounts = [.. bankAccounts];
            var recipient =
                expertId ?? this.bankAccounts.FirstOrDefault()?.UserId ?? Guid.NewGuid();
            var escrow = Escrow.Hold(Guid.NewGuid(), Guid.NewGuid(), 500_000, Now);
            var settlement = Settlement.ForRelease(escrow, 10, Now);
            Payout = PayoutTransaction.ToExpert(
                settlement,
                recipient,
                "expert@caps.test",
                payoutAccount,
                Now.AddDays(-PayoutTransaction.HoldDays)
            );
        }

        public PayoutTransaction Payout { get; }
        public FakeGateway Gateway { get; } = new();
        public FakeNotificationOutbox Outbox { get; } = new();
        public int Saves { get; private set; }
        public int Commits { get; private set; }

        public Task<IReadOnlyList<BankAccount>> ListAsync(Guid userId, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<BankAccount>>(
                bankAccounts.Where(x => x.UserId == userId && !x.IsDeleted).ToList()
            );

        public Task<IReadOnlyList<BankAccount>> ListForUpdateAsync(
            Guid userId,
            CancellationToken ct
        ) => ListAsync(userId, ct);

        public void Add(BankAccount account) => bankAccounts.Add(account);

        public Task<BankAccount?> FindAsync(Guid id, CancellationToken ct) =>
            Task.FromResult(bankAccounts.FirstOrDefault(x => x.Id == id));

        public Task<IReadOnlyList<BankAccount>> ListByStatusAsync(
            string? status,
            string? ownerKind,
            int skip,
            int take,
            string? sortBy,
            bool descending,
            CancellationToken ct
        ) =>
            Task.FromResult<IReadOnlyList<BankAccount>>(
                bankAccounts.Skip(skip).Take(take).ToList()
            );

        public Task<int> CountByStatusAsync(
            string? status,
            string? ownerKind,
            CancellationToken ct
        ) => Task.FromResult(bankAccounts.Count);

        public Task<PayoutTransaction?> LockAsync(Guid id, CancellationToken ct) =>
            Task.FromResult<PayoutTransaction?>(Payout.Id == id ? Payout : null);

        public Task<PayoutTransaction?> GetAsync(Guid id, CancellationToken ct) =>
            LockAsync(id, ct);

        public Task<IReadOnlyList<PayoutTransaction>> ListUnsentAsync(CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<PayoutTransaction>>([]);

        public Task<IReadOnlyList<PayoutTransaction>> ListUnsentForAsync(
            Guid recipientUserId,
            CancellationToken ct
        ) => Task.FromResult<IReadOnlyList<PayoutTransaction>>([]);

        public Task<IReadOnlyList<PayoutRecipientResponse>> ListRecipientsAsync(
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<Guid>> ListUnsentIdsForAsync(
            Guid recipientUserId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<bool> ProviderRefExistsAsync(string providerRef, CancellationToken ct) =>
            Task.FromResult(false);

        public Task<IReadOnlyList<PayoutTransaction>> ListPaidAsync(
            DateTimeOffset from,
            DateTimeOffset to,
            CancellationToken ct
        ) => throw new NotSupportedException();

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

        public Task AcquireAsync(Guid userId, CancellationToken ct) => Task.CompletedTask;

        public Task<ITransaction> BeginTransactionAsync(CancellationToken ct) =>
            Task.FromResult<ITransaction>(this);

        public Task SaveChangesAsync(CancellationToken ct)
        {
            Saves++;
            return Task.CompletedTask;
        }

        public Task CommitAsync(CancellationToken ct)
        {
            Commits++;
            return Task.CompletedTask;
        }

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }
}
