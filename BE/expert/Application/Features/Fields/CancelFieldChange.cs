using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Domain;

namespace Caps.Expert.Application.Features.Fields;

/// <summary>The expert drops one of their open field requests.</summary>
public sealed record CancelFieldChangeCommand(Applicant Applicant, Guid RequestId);

/// <summary>Takes the request out of the reviewers' queue; the expert may ask again at any time.</summary>
public sealed class CancelFieldChangeHandler(
    IApplicantLock locks,
    IFieldChangeRequests requests,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IRealtimeNotifier realtime
) : ICommandHandler<CancelFieldChangeCommand>
{
    public async Task HandleAsync(CancelFieldChangeCommand command, CancellationToken ct)
    {
        var userId = command.Applicant.UserId;
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        await locks.AcquireAsync(userId, ct);
        var request = await requests.FindAsync(command.RequestId, ct);
        if (request?.ExpertProfile.UserId != userId)
            throw ExpertErrors.FieldChangeNotFound();
        request.Cancel(clock.GetUtcNow());
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await realtime.ChangedAsync(
            ExpertRealtimeTopics.Qualifications,
            [userId],
            [Permission.ExpertReview],
            ct
        );
    }
}
