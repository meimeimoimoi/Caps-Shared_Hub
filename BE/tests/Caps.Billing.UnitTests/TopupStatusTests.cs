using System.Reflection;
using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.Common;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Billing.Application.Features.Payments;
using Caps.Billing.Domain;
using Caps.Common.Application;
using Caps.Common.Domain;

namespace Caps.Billing.UnitTests;

public sealed class TopupStatusTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 20, 8, 0, 0, TimeSpan.Zero);
    private static readonly Guid Buyer = Guid.NewGuid();
    private const long OrderCode = 1792261576000123;

    [Fact]
    public async Task The_buyer_sees_the_status_and_when_the_qr_expires()
    {
        var store = new Store();

        var status = await store.Status(Buyer);

        Assert.Equal(PaymentStatus.Pending, status.Status);
        Assert.Equal(OrderCode, status.OrderCode);
        Assert.Equal(Now + PaymentRules.LinkLifetime, status.ExpiresAt);
    }

    [Fact]
    public async Task A_paid_case_fee_goes_straight_into_escrow_and_leaves_the_balance_unchanged()
    {
        var caseId = Guid.NewGuid();
        var store = new Store(
            PaymentTransaction.StartCaseFee(Buyer, caseId, 50_000, OrderCode, Now)
        );
        store.Gateway.Report = new(OrderCode, 50_000, Paid: true);

        var status = await store.Status(Buyer);

        Assert.Equal(PaymentStatus.Succeeded, status.Status);
        Assert.Equal(0, store.Wallet!.Balance);
        Assert.Equal(caseId, Assert.Single(store.Escrows).ReviewCaseId);
        Assert.Equal(caseId, Assert.Single(store.Outbox.CaseFees).ReviewCaseId);
    }

    [Fact]
    public async Task Another_users_payment_is_not_found_and_payos_is_not_asked()
    {
        var store = new Store();

        var e = await Assert.ThrowsAsync<AppException>(() => store.Status(Guid.NewGuid()));

        Assert.Equal("PAYMENT_NOT_FOUND", e.Code);
        Assert.Equal(0, store.Gateway.Lookups);
    }

    [Theory]
    [InlineData("PENDING", 1, "PENDING", true)]
    [InlineData("PENDING", -1, "EXPIRED", false)]
    [InlineData("CANCELLED", 1, "CANCELLED", false)]
    public async Task Only_an_active_pending_order_can_be_resumed(
        string providerStatus,
        int expiresInMinutes,
        string expectedStatus,
        bool canResume
    )
    {
        const string checkout = "https://example.com/fake-checkout";
        var payment = PaymentTransaction.StartTopup(Buyer, 50_000, OrderCode, Now.AddMinutes(-2));
        payment.SetCheckout(checkout, Now.AddMinutes(expiresInMinutes));
        var store = new Store(payment);
        store.Gateway.Report = new(OrderCode, 0, Paid: false, ProviderStatus: providerStatus);

        var status = await store.Status(Buyer);

        Assert.Equal(expectedStatus, status.Status);
        Assert.Equal(canResume ? checkout : null, status.CheckoutUrl);
        if (status.Status != PaymentStatus.Pending)
        {
            Assert.Null(payment.CheckoutUrl);
            payment.MarkSucceeded(50_000, Now.AddMinutes(3));
            Assert.True(payment.IsSucceeded);
            Assert.Null(payment.CheckoutUrl);
        }
    }

    [Fact]
    public async Task A_payment_payos_reports_paid_is_credited_once_without_the_webhook()
    {
        var store = new Store();
        store.Gateway.Report = new(OrderCode, 50_000, Paid: true);

        var status = await store.Status(Buyer);

        Assert.Equal(PaymentStatus.Succeeded, status.Status);
        Assert.Equal(Now, status.PaidAt);
        Assert.Equal(50_000, store.Wallet!.Balance);
        Assert.Single(store.Ledger);

        // Further polls neither ask PayOS again nor credit twice
        await store.Status(Buyer);
        Assert.Equal(1, store.Gateway.Lookups);
        Assert.Single(store.Ledger);
    }

    [Fact]
    public async Task An_unpaid_answer_or_an_unreachable_payos_keeps_the_stored_status()
    {
        var store = new Store();
        store.Gateway.Report = new(OrderCode, 0, Paid: false);
        Assert.Equal(PaymentStatus.Pending, (await store.Status(Buyer)).Status);

        store.Gateway.Report = null; // throws PAYMENT_UNAVAILABLE
        Assert.Equal(PaymentStatus.Pending, (await store.Status(Buyer)).Status);
        Assert.Null(store.Wallet);
    }

    [Fact]
    public async Task The_job_moves_a_paid_case_fee_to_escrow_after_the_dialog_was_closed()
    {
        var caseId = Guid.NewGuid();
        var store = new Store(
            PaymentTransaction.StartCaseFee(Buyer, caseId, 50_000, OrderCode, Now)
        );
        store.Gateway.Report = new(OrderCode, 50_000, Paid: true);

        await store.CheckPending();

        Assert.Equal(caseId, Assert.Single(store.Escrows).ReviewCaseId);
        Assert.Equal(caseId, Assert.Single(store.Outbox.CaseFees).ReviewCaseId);
    }

    [Fact]
    public async Task The_job_leaves_unpaid_and_unreachable_payments_pending()
    {
        var store = new Store();
        store.Gateway.Report = null; // throws PAYMENT_UNAVAILABLE

        await store.CheckPending();

        Assert.Null(store.Wallet);
        Assert.Equal(1, store.Gateway.Lookups);
    }

    // The client scans an old QR code again (sapo.vn describes it): the same case is paid twice
    [Fact]
    public async Task A_second_payment_of_a_case_goes_back_by_bank_and_never_into_the_wallet()
    {
        var caseId = Guid.NewGuid();
        var store = new Store(CaseFee(caseId));
        store.Escrows.Add(Escrow.Hold(Buyer, caseId, 50_000, Now));
        store.Gateway.Report = new(OrderCode, 50_000, Paid: true);

        Assert.Equal(PaymentStatus.Succeeded, (await store.Status(Buyer)).Status);

        Assert.Null(store.Wallet);
        Assert.Empty(store.Ledger);
        Assert.Empty(store.Outbox.CaseFees);
        var refund = Assert.Single(store.Payouts.Added);
        Assert.Equal((50_000, PayoutType.UserRefund), (refund.Amount, refund.PayoutType));
        Assert.Equal((caseId, true), (refund.ReviewCaseId, refund.IsExtra));
        var notice = Assert.Single(store.Outbox.Sent);
        Assert.Equal(("EXTRA_RECORDED", "client@caps.test"), (notice.Change, notice.Email));
    }

    [Fact]
    public async Task Too_much_pays_the_case_and_the_rest_goes_back()
    {
        var caseId = Guid.NewGuid();
        var store = new Store(CaseFee(caseId));
        store.Gateway.Report = new(OrderCode, 60_000, Paid: true);

        await store.CheckPending();

        Assert.Equal(50_000, Assert.Single(store.Escrows).Amount);
        Assert.Equal(0, store.Wallet!.Balance);
        Assert.Equal(10_000, Assert.Single(store.Payouts.Added).Amount);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Too_little_waits_for_the_rest_then_goes_back_once_the_link_ended(bool paid)
    {
        var store = new Store(CaseFee(Guid.NewGuid()));
        store.Gateway.Report = new(OrderCode, 20_000, paid);

        await store.CheckPending();
        Assert.Empty(store.Payouts.Added);

        store.Clock.Time = Now.AddMinutes(21);
        await store.CheckPending();
        // Closed for good: neither another run nor a late notice pays it again
        await store.CheckPending();
        store.Gateway.Report = new(OrderCode, 50_000, Paid: true);
        Assert.Equal(PaymentStatus.Refunded, (await store.Status(Buyer)).Status);

        Assert.Equal(20_000, Assert.Single(store.Payouts.Added).Amount);
        Assert.Empty(store.Escrows);

        // The hourly check sends back only what came on top, once
        await store.CheckPending(closed: true);
        await store.CheckPending(closed: true);
        Assert.Equal([20_000, 30_000], store.Payouts.Added.Select(x => x.Amount));
        Assert.Empty(store.Escrows);
    }

    [Fact]
    public async Task Part_of_the_fee_arriving_after_the_link_closed_unpaid_goes_back_once()
    {
        var store = new Store(CaseFee(Guid.NewGuid()));
        store.Clock.Time = Now.AddMinutes(21);
        await store.CheckPending();

        store.Gateway.Report = new(OrderCode, 20_000, Paid: false);
        await store.CheckPending(closed: true);
        await store.CheckPending(closed: true);

        Assert.Equal(20_000, Assert.Single(store.Payouts.Added).Amount);
        Assert.Equal(PaymentStatus.Refunded, (await store.Status(Buyer)).Status);
    }

    [Fact]
    public async Task The_full_fee_arriving_after_the_link_closed_still_pays_the_case()
    {
        var store = new Store(CaseFee(Guid.NewGuid()));
        store.Clock.Time = Now.AddMinutes(21);
        await store.CheckPending();

        store.Gateway.Report = new(OrderCode, 50_000, Paid: true);
        await store.CheckPending(closed: true);

        Assert.Single(store.Escrows);
        Assert.Empty(store.Payouts.Added);
    }

    [Fact]
    public async Task One_qr_code_paid_twice_sends_the_second_payment_back_and_a_normal_one_nothing()
    {
        var store = new Store(CaseFee(Guid.NewGuid()));
        store.Gateway.Report = new(OrderCode, 50_000, Paid: true);
        await store.CheckPending();
        store.Clock.Time = Now.AddMinutes(21);
        await store.CheckPending(closed: true);
        Assert.Empty(store.Payouts.Added);

        store.Gateway.Report = new(OrderCode, 100_000, Paid: true);
        await store.CheckPending(closed: true);
        await store.CheckPending(closed: true);

        Assert.Equal(50_000, Assert.Single(store.Payouts.Added).Amount);
        Assert.Single(store.Escrows);
    }

    // AUD-001 (2026-12-30): a second payment of a case was sent back whole, so more money on its link goes back too
    [Fact]
    public async Task More_money_on_a_second_payment_sent_back_whole_goes_back_once()
    {
        var caseId = Guid.NewGuid();
        var store = new Store(CaseFee(caseId));
        store.Escrows.Add(Escrow.Hold(Buyer, caseId, 50_000, Now));
        store.Gateway.Report = new(OrderCode, 50_000, Paid: true);
        await store.CheckPending();

        store.Clock.Time = Now.AddMinutes(21);
        store.Gateway.Report = new(OrderCode, 70_000, Paid: true);
        await store.CheckPending(closed: true);
        await store.CheckPending(closed: true);

        Assert.Equal([50_000, 20_000], store.Payouts.Added.Select(x => x.Amount));
        Assert.Empty(store.Ledger);
    }

    // The webhook's amount is one transfer; only the lookup's total paid credits the case (2026-12-30)
    [Fact]
    public async Task The_webhook_credits_what_payos_reports_paid_in_total()
    {
        var store = new Store(CaseFee(Guid.NewGuid()));
        store.Gateway.Notice = new(OrderCode, 50_000, Paid: true);
        store.Gateway.Report = new(OrderCode, 20_000, Paid: true);
        await store.Webhook();
        Assert.Empty(store.Escrows);

        // PayOS unreachable: the notice is acknowledged and the pending check credits it later
        store.Gateway.Report = null;
        await store.Webhook();
        Assert.Empty(store.Escrows);

        store.Gateway.Report = new(OrderCode, 50_000, Paid: true);
        await store.Webhook();
        Assert.Equal(50_000, Assert.Single(store.Escrows).Amount);
    }

    [Fact]
    public async Task An_unpaid_link_is_closed_so_payos_is_not_asked_forever()
    {
        var store = new Store();
        store.Clock.Time = Now.AddMinutes(21);

        await store.CheckPending();
        await store.CheckPending();

        Assert.Equal(1, store.Gateway.Lookups);
        Assert.Empty(store.Payouts.Added);
    }

    [Fact]
    public async Task A_new_qr_code_ends_the_older_one_of_the_case()
    {
        var caseId = Guid.NewGuid();
        var store = new Store(CaseFee(caseId));

        await store.PayAgain(caseId);

        Assert.Equal([$"cancel {OrderCode}", "create"], store.Gateway.Links);
    }

    [Fact]
    public async Task No_new_qr_code_when_the_older_one_was_just_paid()
    {
        var caseId = Guid.NewGuid();
        var store = new Store(CaseFee(caseId));
        store.Gateway.Report = new(OrderCode, 50_000, Paid: true);

        var e = await Assert.ThrowsAsync<AppException>(() => store.PayAgain(caseId));

        Assert.Equal("PAYMENT_ALREADY_SUCCEEDED", e.Code);
        Assert.Empty(store.Gateway.Links);
        Assert.Single(store.Escrows);
    }

    private static PaymentTransaction CaseFee(Guid caseId) =>
        PaymentTransaction.StartCaseFee(Buyer, caseId, 50_000, OrderCode, Now, "client@caps.test");

    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Time { get; set; } = Now;

        public override DateTimeOffset GetUtcNow() => Time;
    }

    /// <summary>Records the orders added; every other call answers an empty list.</summary>
    public class Payouts : DispatchProxy
    {
        public List<PayoutTransaction> Added { get; } = [];

        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args)
        {
            if (targetMethod!.Name == "Add")
            {
                Added.Add((PayoutTransaction)args![0]!);
                return null;
            }
            return targetMethod.Name == "ListAsync"
                ? Task.FromResult<IReadOnlyList<BankAccount>>([])
                : throw new NotSupportedException(targetMethod.Name);
        }
    }

    private sealed class Gateway : IPaymentGateway
    {
        public PaymentNotice? Report { get; set; } = new(OrderCode, 0, Paid: false);
        public int Lookups { get; private set; }

        public Task<PaymentNotice> FindPaymentAsync(long orderCode, CancellationToken ct)
        {
            Lookups++;
            return Report is { } r ? Task.FromResult(r) : throw BillingErrors.PaymentUnavailable();
        }

        public List<string> Links { get; } = [];

        public Task CancelLinkAsync(long orderCode, CancellationToken ct)
        {
            Links.Add($"cancel {orderCode}");
            return Task.CompletedTask;
        }

        public Task<PaymentLink> CreateLinkAsync(PaymentLinkRequest request, CancellationToken ct)
        {
            Links.Add("create");
            return Task.FromResult(new PaymentLink("https://pay.test", "qr", "link", null));
        }

        public PaymentNotice? Notice { get; set; }

        public PaymentNotice ReadNotice(string body) => Notice ?? throw new NotSupportedException();
    }

    private sealed class Store
        : IPaymentTransactionRepository,
            ICreditWalletRepository,
            ICreditLedgerRepository,
            IBillingUserLock,
            IEscrowRepository,
            IUnitOfWork,
            ITransaction
    {
        private readonly PaymentTransaction payment;

        public Store(PaymentTransaction? start = null) => payment = start ?? DefaultTopup();

        public List<Escrow> Escrows { get; } = [];
        public Clock Clock { get; } = new();
        private readonly IPayoutRepository payoutRepository = DispatchProxy.Create<
            IPayoutRepository,
            Payouts
        >();
        public Payouts Payouts => (Payouts)(object)payoutRepository;

        private static PaymentTransaction DefaultTopup() =>
            PaymentTransaction.StartTopup(Buyer, 50_000, OrderCode, Now);

        public Gateway Gateway { get; } = new();
        public FakeNotificationOutbox Outbox { get; } = new();
        public CreditWallet? Wallet { get; private set; }
        public List<CreditLedger> Ledger { get; } = [];

        public Task<TopupStatusResponse> Status(Guid userId)
        {
            return new GetTopupStatusHandler(this, Gateway, Crediting(), Clock).HandleAsync(
                new(userId, payment.Id),
                CancellationToken.None
            );
        }

        public Task Webhook() =>
            new HandlePaymentNoticeHandler(Gateway, Crediting()).HandleAsync(
                new("{}"),
                CancellationToken.None
            );

        public Task CheckPending(bool closed = false) =>
            new CheckPendingPaymentsHandler(this, Gateway, Crediting(), Clock).HandleAsync(
                new(closed),
                CancellationToken.None
            );

        private TopupCrediting Crediting() =>
            new(
                this,
                this,
                this,
                this,
                this,
                this,
                Clock,
                Outbox,
                payoutRepository,
                DispatchProxy.Create<IBankAccountRepository, Payouts>(),
                new FakeSuspendedAccounts().Payouts
            );

        public Task<TopupResponse> PayAgain(Guid caseId) =>
            new CreateTopupHandler(this, Gateway, Crediting(), this, Clock).HandleAsync(
                new(Buyer, 50_000, caseId),
                CancellationToken.None
            );

        public Task<IReadOnlyList<PaymentTransaction>> ListSinceAsync(
            DateTimeOffset since,
            bool closed,
            CancellationToken ct
        ) =>
            Task.FromResult<IReadOnlyList<PaymentTransaction>>(
                (payment.Status != PaymentStatus.Pending) != closed || payment.CreatedAt < since
                    ? []
                    : [payment]
            );

        public Task ClearCheckoutAsync(Guid id, CancellationToken ct)
        {
            Assert.Equal(payment.Id, id);
            payment.ClearCheckout();
            return Task.CompletedTask;
        }

        public Task<PaymentTransaction?> FindAsync(Guid id, CancellationToken ct) =>
            Task.FromResult(id == payment.Id ? payment : null);

        public Task<PaymentTransaction?> LockByOrderCodeAsync(
            string orderCode,
            CancellationToken ct
        ) => Task.FromResult(orderCode == payment.OrderCode ? payment : null);

        public Task<IReadOnlyList<PaymentTransaction>> ListPendingForCaseAsync(
            Guid reviewCaseId,
            CancellationToken ct
        ) => ListSinceAsync(DateTimeOffset.MinValue, closed: false, ct);

        public Task<long> SentBackAsync(Guid paymentId, CancellationToken ct) =>
            Task.FromResult(Payouts.Added.Where(x => x.PaymentId == paymentId).Sum(x => x.Amount));

        public void Add(PaymentTransaction p) { }

        Task<CreditWallet?> ICreditWalletRepository.FindAsync(Guid userId, CancellationToken ct) =>
            Task.FromResult(Wallet);

        public Task<CreditWallet?> FindForUpdateAsync(Guid userId, CancellationToken ct) =>
            Task.FromResult(Wallet);

        public void Add(CreditWallet wallet) => Wallet = wallet;

        public Task<IReadOnlyList<CreditLedger>> ListAsync(
            Guid userId,
            int skip,
            int take,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<int> CountAsync(Guid userId, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<CreditLedger?> FindByIdempotencyKeyAsync(
            string idempotencyKey,
            CancellationToken ct
        ) => Task.FromResult(Ledger.SingleOrDefault(x => x.IdempotencyKey == idempotencyKey));

        public void Add(CreditLedger entry) => Ledger.Add(entry);

        public Task<Escrow?> LockByReviewCaseAsync(Guid reviewCaseId, CancellationToken ct) =>
            Task.FromResult(Escrows.Find(e => e.ReviewCaseId == reviewCaseId));

        public void Add(Escrow escrow) => Escrows.Add(escrow);

        public Task<int> CountAsync(CancellationToken ct) => throw new NotSupportedException();

        public Task<IReadOnlyList<Escrow>> ListAsync(int skip, int take, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<CaseTransfer>> TransfersAsync(
            IReadOnlyCollection<Guid> reviewCaseIds,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<Settlement>> SettlementsAsync(
            IReadOnlyCollection<Guid> reviewCaseIds,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task AcquireAsync(Guid userId, CancellationToken ct) => Task.CompletedTask;

        public Task<ITransaction> BeginTransactionAsync(CancellationToken ct) =>
            Task.FromResult<ITransaction>(this);

        public Task SaveChangesAsync(CancellationToken ct) => Task.CompletedTask;

        public Task CommitAsync(CancellationToken ct) => Task.CompletedTask;

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }
}
