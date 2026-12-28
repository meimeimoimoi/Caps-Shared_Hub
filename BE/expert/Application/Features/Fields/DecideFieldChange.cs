using Caps.Common.Application;
using Caps.Contracts;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Qualifications;

namespace Caps.Expert.Application.Features.Fields;

/// <summary>A reviewer's results for the competencies that depend on the field.</summary>
/// <param name="SeenSubmittedAt">SubmittedAt of the version the reviewer read.</param>
public sealed record DecideFieldChangeCommand(
    Guid ReviewerUserId,
    Guid RequestId,
    IReadOnlyList<CompetencyResult> Competencies,
    DateTimeOffset SeenSubmittedAt
);

/// <summary>
/// Records the decision under the expert's lock, so of two reviewers deciding at once the second one finds the
/// request already decided. Approval changes the profile in the same transaction.
/// </summary>
public sealed class DecideFieldChangeHandler(
    IApplicantLock locks,
    IFieldChangeRequests requests,
    IQualificationRepository qualifications,
    IExpertPolicyProvider policies,
    IAuditTrail audit,
    IExpertNotificationOutbox outbox,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IRealtimeNotifier realtime
) : ICommandHandler<DecideFieldChangeCommand>
{
    public async Task HandleAsync(DecideFieldChangeCommand command, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var expertUserId =
            await requests.FindExpertUserIdAsync(command.RequestId, ct)
            ?? throw ExpertErrors.FieldChangeNotFound();
        await locks.AcquireAsync(expertUserId, ct);
        // Loaded after the lock so the status check sees the latest committed state
        var request =
            await requests.FindAsync(command.RequestId, ct)
            ?? throw ExpertErrors.FieldChangeNotFound();
        var now = clock.GetUtcNow();
        request.Decide(
            command.ReviewerUserId,
            command.Competencies,
            command.SeenSubmittedAt,
            await qualifications.IsActiveExpertAsync(request.ExpertProfile, ct),
            (await policies.GetReviewWorkAsync(ct)).MaxInformationRequests,
            (await policies.GetCompetencyAsync(ct)).ReapplyAfterFail,
            now
        );
        audit.Record(
            AuditActions.FieldChange,
            request.Id,
            AuditActions.FieldChangeDecided,
            command.ReviewerUserId,
            now,
            new
            {
                expertProfileId = request.ExpertProfileId,
                field = request.Field,
                replaces = request.ReplacesField,
                status = request.Status,
                results = request.Results.Select(x => new
                {
                    x.Code,
                    x.Result,
                    x.Note,
                }),
            }
        );
        // Tell the expert (email + in-app); older profiles without an email are skipped
        var expert = request.ExpertProfile;
        if (expert.ContactEmail != null)
        {
            outbox.Enqueue(
                new ExpertFieldChangeDecidedEvent(
                    Guid.NewGuid(),
                    expert.UserId,
                    expert.ContactEmail,
                    expert.DisplayName ?? expert.ContactEmail,
                    request.Id,
                    request.Field,
                    request.ReplacesField,
                    request.Status,
                    now,
                    request.EarliestReapplyAt,
                    request
                        .Results.Where(x => x.Result != CompetencyCriteria.Pass)
                        .Select(x => new CompetencyIssue(x.Code, x.Result, x.Note))
                        .ToArray()
                ),
                now
            );
        }
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await realtime.ChangedAsync(
            ExpertRealtimeTopics.Qualifications,
            [expertUserId],
            [Permission.ExpertReview],
            ct
        );
    }
}
