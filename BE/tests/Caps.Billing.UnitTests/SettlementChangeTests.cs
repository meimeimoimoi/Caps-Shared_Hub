using Caps.Billing.Domain;

namespace Caps.Billing.UnitTests;

/// <summary>Another split of a settled case (AUD-006), a refund that waits, and the 30-day limit of a hold.</summary>
public sealed class SettlementChangeTests
{
    private const long Fee = 1_000_000;
    private static readonly DateTimeOffset Now = new(2026, 12, 21, 3, 0, 0, TimeSpan.Zero);
    private static readonly Guid Staff = Guid.NewGuid();

    [Fact]
    public void Another_split_cancels_the_expert_payout_and_owes_the_client()
    {
        var (settlement, payout) = PaidExpert();

        var owed = settlement.EndReview(Fee, 0, 0, Now);

        Assert.Equal((Fee, 0), owed);
        Assert.Equal((PayoutStatus.Cancelled, false), (payout.Status, payout.CanTransfer));
        Assert.Equal((Fee, 0, 0), Split(settlement));
        // The answer of the first call was lost: the same decision again orders nothing more
        Assert.Equal((0, 0), settlement.EndReview(Fee, 0, 0, Now));
    }

    // 20% for lateness was sent back on day 2; on day 5 the admin decides 50%: only the other 30% is owed
    [Fact]
    public void A_refund_already_sent_counts_and_is_never_taken_back()
    {
        var settlement = Settle(200_000, 200_000, 600_000);
        var refund = PayoutTransaction.ToClient(settlement, Guid.NewGuid(), Account(), Now);
        settlement.PayoutTransactions.Add(refund);
        refund.ConfirmManual(Staff, "FT1", 200_000, Now, 0, Now);

        Assert.Equal((300_000, 0), settlement.EndReview(500_000, 500_000, 0, Now));
        Assert.Equal(200_000, refund.Amount);

        var again = Settle(200_000, 200_000, 600_000);
        again.PayoutTransactions.Add(refund);
        Assert.Equal(
            "PAYOUT_ALREADY_SENT",
            Errors.CodeOf(() => again.EndReview(0, 400_000, 600_000, Now))
        );
    }

    [Fact]
    public void A_split_that_does_not_add_up_is_refused()
    {
        var (settlement, _) = PaidExpert();

        Assert.Equal(
            "SETTLEMENT_MISMATCH",
            Errors.CodeOf(() => settlement.EndReview(Fee, 0, 600_000, Now))
        );
    }

    // The expert never delivered: they may contest until the next working day, so the refund waits that long
    [Fact]
    public void A_refund_the_expert_may_contest_waits()
    {
        var until = Now.AddDays(1);
        var refund = PayoutTransaction.ToClient(
            Settle(Fee, 0, 0),
            Guid.NewGuid(),
            Account(),
            Now,
            until
        );

        Assert.Equal(until, refund.TransferableFrom);
        Assert.Equal(
            "PAYOUT_ON_HOLD",
            Errors.CodeOf(() => refund.StartAttempt(Staff, until.AddSeconds(-1)))
        );
        refund.StartAttempt(Staff, until);
    }

    // Held 20 days, released, held again: 10 days are left in all, then only an authority or both parties extend it
    [Fact]
    public void Holds_last_30_days_in_all_unless_an_authority_or_both_parties_ask()
    {
        var (_, payout) = PaidExpert();
        const string why = "Khách phản ánh gian lận";
        payout.Hold(Staff, why, 20, Now);
        payout.Release(Staff, null, Now.AddDays(20));
        Assert.Equal(10, payout.HoldDaysLeft);
        var again = Now.AddDays(21);

        Assert.Equal(
            "PAYOUT_HOLD_INVALID",
            Errors.CodeOf(() => payout.Hold(Staff, why, 11, again))
        );
        payout.Hold(Staff, why, 10, again);

        // Day 30: it stays held until staff decide, and going on needs a ground
        var end = again.AddDays(10);
        Assert.Equal("PAYOUT_HELD", Errors.CodeOf(() => payout.StartAttempt(Staff, end)));
        Assert.Equal("PAYOUT_HOLD_INVALID", Errors.CodeOf(() => payout.Hold(Staff, why, 1, end)));
        Assert.Equal(
            "PAYOUT_HOLD_INVALID",
            Errors.CodeOf(() => payout.Hold(Staff, why, 5, end, "BECAUSE"))
        );
        payout.Hold(Staff, "Công văn 12/TA", 30, end, "AUTHORITY_REQUEST");
        Assert.Equal(end.AddDays(30), payout.HoldReviewBy);
        Assert.StartsWith("Tòa án hoặc cơ quan có thẩm quyền yêu cầu: ", payout.HoldReason);
        Assert.Equal(0, payout.HoldDaysLeft);
    }

    private static (long, long, long) Split(Settlement s) =>
        (s.UserRefundAmount, s.PlatformFeeAmount, s.ExpertPayoutAmount);

    private static Settlement Settle(long refund, long fee, long payout) =>
        Settlement.ForSplit(
            Escrow.Hold(Guid.NewGuid(), Guid.NewGuid(), Fee, Now),
            refund,
            fee,
            payout,
            Now
        );

    private static (Settlement, PayoutTransaction) PaidExpert()
    {
        var settlement = Settle(0, 400_000, 600_000);
        var payout = PayoutTransaction.ToExpert(settlement, Guid.NewGuid(), null, Account(), Now);
        settlement.PayoutTransactions.Add(payout);
        return (settlement, payout);
    }

    private static BankAccount Account() =>
        BankAccount.Register(
            Guid.NewGuid(),
            new BankAccountDetails("970436", "Vietcombank", "NGUYEN VAN A"),
            new ProtectedAccountNumber("cipher", "hash", "1234"),
            true,
            Now
        );
}
