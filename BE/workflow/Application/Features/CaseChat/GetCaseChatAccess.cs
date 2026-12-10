using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.CaseChat;

/// <summary>Requests chat authorization and the other participant for an open review case.</summary>
public sealed record GetCaseChatAccessQuery(Guid UserId, Guid ReviewCaseId);

/// <summary>Authorizes transient chat activity using the same participant and status rules as messages.</summary>
public sealed class GetCaseChatAccessHandler(IReviewCaseRepository cases)
    : IQueryHandler<GetCaseChatAccessQuery, Guid>
{
    public async Task<Guid> HandleAsync(GetCaseChatAccessQuery query, CancellationToken ct)
    {
        var reviewCase =
            await cases.FindAsync(query.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        reviewCase.ParticipantRoleOf(query.UserId);
        reviewCase.EnsureChatOpen();
        return reviewCase.RequesterUserId == query.UserId
            ? reviewCase.ExpertUserId
            : reviewCase.RequesterUserId;
    }
}
