using Caps.Common.Application;
using Caps.Contracts;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Applications;

namespace Caps.Expert.Application.Features.Applications;

/// <summary>
/// The extra information a reviewer asked for: an explanation, files uploaded beforehand and/or changed
/// details, with the statements agreed to again for this submission.
/// </summary>
public sealed record SupplementApplicationCommand(
    Applicant Applicant,
    string? Note,
    string[]? DeclarationCodes = null,
    string? Language = null
);

/// <summary>Resubmits after more information was requested, once something new was provided.</summary>
public sealed class SupplementApplicationHandler(
    IApplicantLock locks,
    IApplicationLoader loader,
    IExpertApplicationRepository applications,
    IExpertEvidenceRepository evidences,
    IIdentityDocumentRepository identityDocuments,
    IExpertNotificationOutbox outbox,
    IKnownReviewerRepository reviewers,
    IApplicationDescriber describer,
    IScreeningCoordinator screening,
    IScreeningWakeup wakeup,
    ExpertPolicyOptions policy,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IRealtimeNotifier realtime
) : ICommandHandler<SupplementApplicationCommand, ExpertApplicationResponse>
{
    public async Task<ExpertApplicationResponse> HandleAsync(
        SupplementApplicationCommand command,
        CancellationToken ct
    )
    {
        var applicant = command.Applicant;
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        await locks.AcquireAsync(applicant.UserId, ct);
        var (profile, application) = await loader.GetCurrentAsync(applicant.UserId, ct);
        if (!application.NeedsInformation)
            throw ExpertErrors.ApplicationLocked(application.Status);
        applicant.EnsureVerified();
        var note = string.IsNullOrWhiteSpace(command.Note) ? null : command.Note.Trim();
        var identity = await identityDocuments.ListTrackedAsync(application.Id, ct);
        var addedFiles =
            await evidences.AnyAddedAfterAsync(application.Id, application.SubmittedAt, ct)
            || identity.Any(x => !x.IsErased && x.UploadedAt > application.SubmittedAt);
        // Changed details count as new information too (edited in the form or in the expert settings)
        var history = await applications.ListEventsAsync(application.Id, ct);
        var detailsChanged =
            ExpertApplicationEvent.LatestSnapshot(history) is not { } previous
            || !previous.HasSameDetails(profile);
        if (note == null && !addedFiles && !detailsChanged)
            throw ExpertErrors.SupplementEmpty();

        var submission = policy.Submission;
        var files = await evidences.ListTrackedAsync(application.Id, ct);
        var missing = profile.MissingRequirements(
            IdentityDocument.EvidenceCodes(files, identity, clock.GetUtcNow()),
            submission
        );
        if (missing.Length > 0)
            throw ExpertErrors.ApplicationIncomplete(missing);
        var declarations = submission.Resolve(command.DeclarationCodes, command.Language);

        var now = clock.GetUtcNow();
        var submissionNumber = history.Count(x => x.ProfileSnapshot != null) + 1;
        var snapshot = ProfileSnapshot.Of(profile, applicant.Email, declarations);
        var resubmitted = application.Resubmit(applicant.UserId, note, now, snapshot);
        applications.AddEvent(resubmitted);
        foreach (var document in identity)
            document.MarkSubmitted(now);
        // The reviewer who asked keeps the application (Resubmit), so tell them it is back
        if (application.ClaimedByUserId is { } reviewer)
        {
            outbox.Enqueue(
                new ExpertApplicationSupplementedEvent(
                    Guid.NewGuid(),
                    reviewer,
                    application.Id,
                    profile.DisplayName,
                    now,
                    (await reviewers.FindAsync(reviewer, ct))?.Email
                ),
                now
            );
        }
        var run = await screening.StartForSubmissionAsync(
            application,
            resubmitted,
            submissionNumber,
            files,
            snapshot,
            applicant.UserId,
            now,
            ct
        );
        profile.RecordContactEmail(applicant.Email);
        profile.RecordAccountStatus(applicant.AccountStatus);
        profile.MirrorStatus(application.Status, now);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        if (run.Status == ScreeningRunStatuses.Running)
            wakeup.Notify();
        await realtime.ChangedAsync(
            ExpertRealtimeTopics.Applications,
            [applicant.UserId],
            [Permission.ExpertReview],
            ct
        );
        return await describer.DescribeAsync(applicant, profile, application, ct);
    }
}
