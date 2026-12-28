using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Domain;

namespace Caps.Expert.Application.Features.Fields;

/// <summary>The expert sends what the reviewer asked for: an explanation, files or both.</summary>
public sealed record SupplementFieldChangeCommand(
    Applicant Applicant,
    Guid RequestId,
    string? Note,
    IReadOnlyList<(string FileName, byte[] Content)> Files
);

/// <summary>Sends the same request back to the reviewers' queue.</summary>
public sealed class SupplementFieldChangeHandler(
    IApplicantLock locks,
    IFieldChangeRequests requests,
    IObjectStorage storage,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IRealtimeNotifier realtime
) : ICommandHandler<SupplementFieldChangeCommand>
{
    public async Task HandleAsync(SupplementFieldChangeCommand command, CancellationToken ct)
    {
        var applicant = command.Applicant;
        applicant.EnsureVerified();
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        await locks.AcquireAsync(applicant.UserId, ct);
        var request = await requests.FindAsync(command.RequestId, ct);
        if (request?.ExpertProfile.UserId != applicant.UserId)
            throw ExpertErrors.FieldChangeNotFound();
        var files = FieldChangeFiles.Check(request.ExpertProfileId, command.Files);
        request.Supplement(command.Note, files.ConvertAll(x => x.File), clock.GetUtcNow());
        await storage.StoreAsync(
            files,
            async () =>
            {
                await unitOfWork.SaveChangesAsync(ct);
                await tx.CommitAsync(ct);
            },
            ct
        );
        await realtime.ChangedAsync(
            ExpertRealtimeTopics.Qualifications,
            [applicant.UserId],
            [Permission.ExpertReview],
            ct
        );
    }
}
