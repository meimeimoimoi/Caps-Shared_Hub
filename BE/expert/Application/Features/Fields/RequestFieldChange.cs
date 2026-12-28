using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Profiles;

namespace Caps.Expert.Application.Features.Fields;

/// <summary>The signed-in expert asks to add a field or swap one for another.</summary>
/// <param name="Replaces">The field to give up for it; null when adding.</param>
/// <param name="Files">Name and bytes of each evidence file, 1 to 5.</param>
public sealed record RequestFieldChangeCommand(
    Applicant Applicant,
    string? Field,
    string? Replaces,
    string? Explanation,
    IReadOnlyList<(string FileName, byte[] Content)> Files
);

/// <summary>Puts the request in the reviewers' queue; the profile does not change yet.</summary>
public sealed class RequestFieldChangeHandler(
    IApplicantLock locks,
    IExpertProfileRepository profiles,
    IQualificationRepository qualifications,
    IFieldChangeRequests requests,
    IObjectStorage storage,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IRealtimeNotifier realtime
) : ICommandHandler<RequestFieldChangeCommand>
{
    public async Task HandleAsync(RequestFieldChangeCommand command, CancellationToken ct)
    {
        var applicant = command.Applicant;
        applicant.EnsureVerified();
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        // One change at a time per expert, so two tabs cannot pass the field limit together
        await locks.AcquireAsync(applicant.UserId, ct);
        var profile =
            await profiles.FindByUserAsync(applicant.UserId, ct)
            ?? throw ExpertErrors.ExpertNotFound();
        var files = FieldChangeFiles.Check(profile.Id, command.Files);
        profile.RecordContactEmail(applicant.Email);
        profile.RecordAccountStatus(applicant.AccountStatus);
        requests.Add(
            FieldChangeRequest.Open(
                profile,
                command.Field,
                command.Replaces,
                command.Explanation,
                files.ConvertAll(x => x.File),
                await qualifications.ListApprovedAsync(profile.Id, ct),
                await requests.ListByProfileAsync(profile.Id, ct),
                clock.GetUtcNow()
            )
        );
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
