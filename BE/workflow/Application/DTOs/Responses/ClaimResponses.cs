using Caps.Common.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.DTOs.Responses;

/// <summary>A client's compensation claim, as both parties and the admin see it. Amounts are in VND.</summary>
/// <param name="ReplyDueBy">When the expert should have answered; a later answer counts until the admin goes on.</param>
/// <param name="NegotiateBy">End of the 30 days the parties have to agree.</param>
/// <param name="Agreed">Once closed: true when the parties settled, false when they go to mediation or court.</param>
/// <param name="CheckDueBy">While the papers wait: when the admin should have checked them (2 working days).</param>
/// <param name="CanSendAgain">On a refused claim: false once the case used all its refusals.</param>
public sealed record ClaimResponse(
    string Id,
    string Status,
    string Description,
    long FineAmount,
    long LateInterestAmount,
    long FixingCostAmount,
    string DocumentId,
    string DocumentName,
    DateTimeOffset SubmittedAt,
    DateTimeOffset? CheckedAt,
    string? CheckNote,
    DateTimeOffset? ReplyDueBy,
    string? ExpertReply,
    DateTimeOffset? ExpertReplyAt,
    string? SecondOpinion,
    DateTimeOffset? SecondOpinionAt,
    DateTimeOffset? NegotiateBy,
    bool? Agreed,
    string? OutcomeNote,
    DateTimeOffset? ClosedAt,
    DateTimeOffset? CheckDueBy = null,
    bool? CanSendAgain = null
)
{
    public static ClaimResponse From(CompensationClaim c, WorkCalendar? calendar = null) =>
        new(
            c.Id.ToString(),
            c.Status,
            c.Description,
            c.FineAmount,
            c.LateInterestAmount,
            c.FixingCostAmount,
            c.DocumentId.ToString(),
            c.DocumentName,
            c.SubmittedAt,
            c.CheckedAt,
            c.CheckNote,
            c.ReplyDueBy,
            c.ExpertReply,
            c.ExpertReplyAt,
            c.SecondOpinion,
            c.SecondOpinionAt,
            c.NegotiateBy,
            c.Agreed,
            c.OutcomeNote,
            c.ClosedAt,
            c.CheckDueBy(calendar ?? WorkCalendar.WeekendsOnly)
        );
}

/// <summary>A claim in the admin queue, with who the parties are.</summary>
/// <param name="Others">
/// The same client's claims on other cases, so one damage is not paid twice; only the admin's detail fills it.
/// </param>
public sealed record AdminClaimResponse(
    string ReviewCaseId,
    string? RequesterEmail,
    string RequesterUserId,
    string ExpertUserId,
    long Fee,
    ClaimResponse Claim,
    AdminClaimResponse[]? Others = null
);
