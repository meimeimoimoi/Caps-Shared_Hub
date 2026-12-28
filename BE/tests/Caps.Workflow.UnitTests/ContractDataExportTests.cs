using System.Text;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Features.ReviewCases;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.UnitTests;

public sealed class ContractDataExportTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 20, 8, 0, 0, TimeSpan.Zero);
    private static readonly Guid ExpertUser = Guid.NewGuid();
    private static readonly Guid OtherExpertUser = Guid.NewGuid();
    private static readonly Guid Client = Guid.NewGuid();

    private static ReviewCase Booked(
        Guid client,
        Guid expertUser,
        string serviceCode = "HUMAN_VERIFICATION"
    )
    {
        var reviewCase = ReviewCase
            .Request(
                client,
                "client@caps.test",
                Guid.NewGuid(),
                Guid.NewGuid(),
                Offers.Sample(Guid.NewGuid(), expertUser, serviceCode: serviceCode),
                "Check my CIT return",
                null,
                ReviewCase.ContractVersion,
                Now.AddHours(-3)
            )
            .Case;
        reviewCase.ConfirmPayment(Now.AddHours(-3));
        return reviewCase;
    }

    private static ReviewCase Completed(Guid client, Guid expertUser, string? serviceCode = null)
    {
        var reviewCase = serviceCode is null
            ? Booked(client, expertUser)
            : Booked(client, expertUser, serviceCode);
        reviewCase.Accept(reviewCase.ExpertProfileId, expertUser, Now.AddHours(-2));
        reviewCase.Deliver(
            reviewCase.ExpertProfileId,
            expertUser,
            ReviewCase.Verified,
            "All good",
            null,
            ["Article 9, CIT Law"],
            true,
            Now.AddHours(-1)
        );
        reviewCase.Confirm(client, Now);
        return reviewCase;
    }

    private static async Task<string[]> Export(Guid expertUser, params ReviewCase[] stored)
    {
        var file = await new ExportContractDataHandler(new Cases(stored)).HandleAsync(
            new(expertUser),
            CancellationToken.None
        );
        Assert.Equal(Encoding.UTF8.GetPreamble(), file.Content[..3]);
        return Encoding
            .UTF8.GetString(file.Content[3..])
            .Split("\r\n", StringSplitOptions.RemoveEmptyEntries);
    }

    [Fact]
    public async Task Only_the_contracts_the_expert_accepted_are_exported_with_their_split()
    {
        var mine = Completed(Client, ExpertUser);
        var notAccepted = Booked(Client, ExpertUser);
        var asClient = Completed(ExpertUser, OtherExpertUser);
        var someoneElses = Completed(Client, OtherExpertUser);

        var lines = await Export(ExpertUser, mine, notAccepted, asClient, someoneElses);

        Assert.StartsWith("Mã case,ID case,", lines[0]);
        var row = Assert.Single(lines[1..]).Split(',');
        Assert.Equal(mine.Id.ToString(), row[1]);
        Assert.Equal("1000000", row[6]);
        Assert.Equal("20", row[7]);
        // Accepted at Now-2h = 2026-10-20 06:00 UTC = 13:00 Vietnam time
        Assert.Equal("2026-10-20 13:00:00", row[12]);
        Assert.Equal(ReviewCaseStatus.Completed, row[16]);
        Assert.Equal(["0", "200000", "800000"], row[17..20]);
        // The client's email never leaves the platform
        Assert.DoesNotContain(lines, l => l.Contains("client@caps.test", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_running_case_has_no_split_and_a_formula_like_value_is_defused()
    {
        var running = Booked(Client, ExpertUser, "=HYPERLINK(\"x\")");
        running.Accept(running.ExpertProfileId, ExpertUser, Now);

        var row = (await Export(ExpertUser, running))[1];

        Assert.Contains(",\"'=HYPERLINK(\"\"x\"\")\",", row, StringComparison.Ordinal);
        Assert.EndsWith(",,,", row, StringComparison.Ordinal);
    }

    private sealed class Cases(ReviewCase[] stored) : IReviewCaseRepository
    {
        // Returns every stored case so the handler's own filter is what is tested
        public Task<IReadOnlyList<ReviewCase>> ListForUserAsync(
            Guid userId,
            CancellationToken ct
        ) => Task.FromResult<IReadOnlyList<ReviewCase>>(stored);

        public Task<ReviewCase?> FindAsync(Guid reviewCaseId, CancellationToken ct) =>
            throw new NotSupportedException();

        public void Add(ReviewCase reviewCase) => throw new NotSupportedException();

        public void AddHistory(ReviewStatusHistory history) => throw new NotSupportedException();

        public Task<ReviewCase?> FindForUpdateAsync(Guid reviewCaseId, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<Guid>> ListPendingIdsAsync(
            Guid expertUserId,
            string? serviceCode,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<DateTimeOffset?> FindLastStatusAtAsync(
            Guid reviewCaseId,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }
}
