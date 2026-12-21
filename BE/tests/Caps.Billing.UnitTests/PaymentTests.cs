using Caps.Billing.Domain;

namespace Caps.Billing.UnitTests;

public sealed class PaymentTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 18, 8, 0, 0, TimeSpan.Zero);
    private static readonly Guid Buyer = Guid.NewGuid();

    private static PaymentTransaction Topup(long amount = 50_000) =>
        PaymentTransaction.StartTopup(Buyer, amount, 1792261576000123, Now);

    [Fact]
    public void Late_confirmation_overrides_link_expiry_but_never_double_credits()
    {
        var payment = Topup();
        payment.SetCheckout("https://example.invalid/synthetic", Now.AddMinutes(15));
        Assert.Null(payment.ActiveCheckout(Now.AddMinutes(16)));
        var before = FinancialRetention.Evaluate(
            payment,
            FinancialRetention.Purpose.NoMovement,
            Now.AddDays(110),
            reconciled: Now.AddDays(1)
        );
        Assert.Equal(FinancialRetention.State.ReviewAncillary, before.State);
        payment.MarkSucceeded(50000, Now.AddMinutes(16));
        Assert.Null(payment.CheckoutUrl);
        Assert.Equal(
            "PAYMENT_ALREADY_SUCCEEDED",
            Errors.CodeOf(() => payment.MarkSucceeded(50000, Now.AddMinutes(17)))
        );
        Assert.Equal(
            FinancialRetention.State.NeedsClassification,
            FinancialRetention
                .Evaluate(
                    payment,
                    FinancialRetention.Purpose.NoMovement,
                    Now.AddDays(110),
                    reconciled: Now.AddDays(1)
                )
                .State
        );
    }

    [Theory]
    [InlineData(FinancialRetention.Purpose.Management, 2032)]
    [InlineData(FinancialRetention.Purpose.Accounting, 2037)]
    public void Classify_using_fiscal_year_and_never_release_an_open_obligation(
        FinancialRetention.Purpose purpose,
        int year
    )
    {
        var payment = Topup();
        var fiscal = new DateTimeOffset(2026, 12, 31, 0, 0, 0, TimeSpan.FromHours(7));
        var due = new DateTimeOffset(year, 1, 1, 0, 0, 0, TimeSpan.FromHours(7));
        Assert.Equal(due, FinancialRetention.Evaluate(payment, purpose, Now, fiscal).ReviewAt);
        Assert.Equal(
            FinancialRetention.State.Held,
            FinancialRetention.Evaluate(payment, purpose, due, fiscal, open: true).State
        );
        Assert.Equal(
            FinancialRetention.State.NeedsClassification,
            FinancialRetention.Evaluate(payment, purpose, due).State
        );
    }

    [Fact]
    public void A_topup_starts_pending_with_the_order_code_as_text()
    {
        var payment = Topup();

        Assert.Equal(PaymentPurpose.CreditTopup, payment.Purpose);
        Assert.Equal(PaymentStatus.Pending, payment.Status);
        Assert.Equal("1792261576000123", payment.OrderCode);
        Assert.Equal(PaymentProvider.PayOs, payment.Provider);
    }

    [Theory]
    [InlineData(9_999)]
    [InlineData(50_000_001)]
    public void Topup_amounts_outside_the_limits_are_rejected(long amount) =>
        Assert.Equal("INVALID_TOPUP_AMOUNT", Errors.CodeOf(() => Topup(amount)));

    [Fact]
    public void A_payment_succeeds_once_and_only_for_its_exact_amount()
    {
        var payment = Topup();

        Assert.Equal(
            "PAYMENT_AMOUNT_MISMATCH",
            Errors.CodeOf(() => payment.MarkSucceeded(49_000, Now))
        );
        payment.MarkSucceeded(50_000, Now);
        Assert.True(payment.IsSucceeded);
        Assert.Equal(Now, payment.PaidAt);
        Assert.Equal(
            "PAYMENT_ALREADY_SUCCEEDED",
            Errors.CodeOf(() => payment.MarkSucceeded(50_000, Now))
        );
    }

    [Fact]
    public void A_failed_link_can_still_be_paid()
    {
        var payment = Topup();

        payment.MarkFailed();
        Assert.Equal(PaymentStatus.Failed, payment.Status);
        payment.MarkSucceeded(50_000, Now);
        Assert.True(payment.IsSucceeded);
    }

    [Fact]
    public void Crediting_a_wallet_records_the_new_balance_in_the_ledger()
    {
        var payment = Topup();
        var wallet = CreditWallet.Open(Buyer, Now);
        wallet.Credit(20_000, Now);

        wallet.Credit(payment.Amount, Now);
        var entry = CreditLedger.Topup(wallet, payment, Now);

        Assert.Equal(70_000, wallet.Balance);
        Assert.Equal(LedgerEntryType.Topup, entry.EntryType);
        Assert.Equal(50_000, entry.Amount);
        Assert.Equal(70_000, entry.BalanceAfter);
        Assert.Equal("payos:1792261576000123", entry.IdempotencyKey);
        Assert.Equal(payment.Id, entry.RefPaymentId);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public void A_wallet_only_accepts_positive_credits(long amount) =>
        Assert.Equal(
            "INVALID_AMOUNT",
            Errors.CodeOf(() => CreditWallet.Open(Buyer, Now).Credit(amount, Now))
        );
}
