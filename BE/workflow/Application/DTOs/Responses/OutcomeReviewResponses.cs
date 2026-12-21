using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.DTOs.Responses;

/// <summary>A request to look again at how a case ended, as both parties and the admin see it.</summary>
/// <param name="ByClient">Who asked: the client, or else the expert.</param>
public sealed record OutcomeReviewResponse(
    string Id,
    string Status,
    bool ByClient,
    string Reason,
    DateTimeOffset RequestedAt,
    DateTimeOffset DecideBy,
    string? DecisionNote,
    DateTimeOffset? DecidedAt
)
{
    public static OutcomeReviewResponse From(OutcomeReview r, ReviewCase c) =>
        new(
            r.Id.ToString(),
            r.Status,
            r.RequestedBy == c.RequesterUserId,
            r.Reason,
            r.RequestedAt,
            r.DecideBy,
            r.DecisionNote,
            r.DecidedAt
        );
}

/// <summary>What a party can do about the outcome.</summary>
/// <param name="AskUntil">The caller may ask until then; null when they may not.</param>
/// <param name="Review">The request, from either party; null when nobody asked.</param>
public sealed record MyOutcomeReviewResponse(
    DateTimeOffset? AskUntil,
    OutcomeReviewResponse? Review
);

/// <summary>One way to split the fee, in VND.</summary>
/// <param name="Row">ON_TIME, LATE, UPHELD or NO_DELIVERY; CURRENT for the split that stands now.</param>
public sealed record OutcomeSplitResponse(
    string Row,
    long ClientRefund,
    long PlatformFee,
    long ExpertAmount
)
{
    public static OutcomeSplitResponse Of(string row, ReviewSettlement s) =>
        new(row, s.ClientRefund, s.PlatformFee, s.ExpertAmount);
}

/// <summary>A review in the admin queue, with who the parties are, how the case ended and the splits to choose from.</summary>
/// <param name="Splits">The current split first, then every row that gives other amounts.</param>
public sealed record AdminOutcomeReviewResponse(
    string ReviewCaseId,
    string CaseStatus,
    string? RequesterEmail,
    string ExpertUserId,
    long Fee,
    OutcomeSplitResponse[] Splits,
    OutcomeReviewResponse Review
)
{
    public static AdminOutcomeReviewResponse From(OutcomeReview r, ReviewCase c)
    {
        var now = c.Settle();
        return new(
            c.Id.ToString(),
            c.Status,
            c.RequesterEmail,
            c.ExpertUserId.ToString(),
            c.Fee,
            [
                OutcomeSplitResponse.Of("CURRENT", now),
                .. ReviewCase
                    .SplitRows.Select(row => (row, split: c.SplitOf(row)))
                    .Where(x => x.split != now)
                    .Select(x => OutcomeSplitResponse.Of(x.row, x.split)),
            ],
            OutcomeReviewResponse.From(r, c)
        );
    }
}
