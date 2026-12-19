using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.UnitTests;

/// <summary>An expert paid over and over without a result gets looked at; the money never changes (2026-12-19).</summary>
public sealed class EasyPayReportTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 17, 8, 0, 0, TimeSpan.Zero);
    private static readonly Guid Profile = Guid.NewGuid();
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly Guid Client = Guid.NewGuid();

    [Theory]
    [InlineData(ReviewCase.UserNonResponse, 1, 0)]
    [InlineData(ReviewCase.UserNonResponse, 2, 1)]
    [InlineData(ReviewCase.CannotVerify, 1, 0)]
    [InlineData(ReviewCase.CannotVerify, 2, 1)]
    public async Task The_third_case_of_one_kind_is_reported(string kind, int earlier, int expected)
    {
        var reviewCase = kind == ReviewCase.CannotVerify ? CannotVerify() : Silent();
        var split = reviewCase.Settle();
        var reports = new EasyPaid(earlier);

        await Service(reports).ReportIfRepeatedAsync(reviewCase, default);

        Assert.Equal(kind, reports.AskedKind);
        Assert.Equal(Now.AddDays(-90), reports.AskedSince);
        Assert.Equal(expected, reports.Added.Count);
        Assert.Equal(split, reviewCase.Settle());
        if (expected == 1)
        {
            Assert.Equal(Guid.Empty, reports.Added[0].ReporterUserId);
            Assert.Contains("3 hồ sơ", reports.Added[0].Reason);
            Assert.Contains("RC-", reports.Added[0].Reason);
        }
    }

    [Fact]
    public async Task A_verified_result_is_never_counted()
    {
        var reports = new EasyPaid(9);

        await Service(reports).ReportIfRepeatedAsync(Delivered(ReviewCase.Verified), default);

        Assert.Null(reports.AskedKind);
        Assert.Empty(reports.Added);
    }

    // One report per case (unique index): a second one would make the save fail and block the client's acceptance
    [Fact]
    public async Task A_case_the_client_already_reported_gets_no_second_report()
    {
        var reviewCase = CannotVerify();
        var reports = new EasyPaid(5)
        {
            Existing = reviewCase.ReportExpert(Client, "The expert did nothing at all", Now),
        };

        await Service(reports).ReportIfRepeatedAsync(reviewCase, default);

        Assert.Empty(reports.Added);
    }

    private static EasyPayReports Service(EasyPaid reports) =>
        new(reports, reports, new RecordedEvents(), new Clock());

    private static ReviewCase CannotVerify() => Delivered(ReviewCase.CannotVerify);

    private static ReviewCase Delivered(string result)
    {
        var reviewCase = Accepted();
        reviewCase.Deliver(
            Profile,
            Expert,
            result,
            "Result",
            result == ReviewCase.CannotVerify ? "The ledger is missing" : null,
            ["Article 9, CIT Law"],
            true,
            Now
        );
        reviewCase.Confirm(Client, Now);
        return reviewCase;
    }

    private static ReviewCase Silent()
    {
        var reviewCase = Accepted();
        var (request, _) = reviewCase.RequestInformation(Profile, Expert, "Ledger?", Now);
        Assert.NotNull(reviewCase.TerminateForNoResponse(request, Now.AddDays(10)));
        return reviewCase;
    }

    private static ReviewCase Accepted()
    {
        var reviewCase = ReviewCase
            .Request(
                Client,
                "client@caps.test",
                Guid.NewGuid(),
                Guid.NewGuid(),
                Offers.Sample(Profile, Expert),
                "Check my CIT return",
                null,
                ReviewCase.ContractVersion,
                Now
            )
            .Case;
        reviewCase.ConfirmPayment(Now);
        reviewCase.Accept(Profile, Expert, Now);
        return reviewCase;
    }

    private sealed class Clock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }
}

/// <summary>An expert with this many earlier easy-paid cases.</summary>
internal sealed class EasyPaid(int earlier) : IExpertReportRepository, IExpertContacts
{
    public List<ExpertReport> Added { get; } = [];
    public ExpertReport? Existing { get; init; }
    public string? AskedKind { get; private set; }
    public DateTimeOffset? AskedSince { get; private set; }

    public Task<ExpertReport?> FindByCaseAsync(Guid reviewCaseId, CancellationToken ct) =>
        Task.FromResult(Existing);

    public Task<IReadOnlyList<ExpertReport>> ListAsync(bool open, CancellationToken ct) =>
        throw new NotSupportedException();

    public void Add(ExpertReport report) => Added.Add(report);

    public Task<int> CountReturnsAsync(
        Guid expertUserId,
        DateTimeOffset since,
        CancellationToken ct
    ) => throw new NotSupportedException();

    public Task<IReadOnlyList<Guid>> ListEasyPaidAsync(
        Guid expertUserId,
        string kind,
        DateTimeOffset since,
        CancellationToken ct
    )
    {
        (AskedKind, AskedSince) = (kind, since);
        return Task.FromResult<IReadOnlyList<Guid>>([
            .. Enumerable.Range(0, earlier).Select(_ => Guid.NewGuid()),
        ]);
    }

    public Task<(string? Name, string? Email)> FindAsync(
        Guid expertProfileId,
        CancellationToken ct
    ) => Task.FromResult<(string?, string?)>((null, null));
}
