using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Applications;

namespace Caps.Expert.Application.Features.Applications;

/// <summary>Submits the applicant's draft for review with the statements agreed to.</summary>
/// <param name="DeclarationCodes">Codes of the statements ticked; the stored wording always comes from the server.</param>
/// <param name="Language">Language the statements were shown in (vi or en).</param>
public sealed record SubmitApplicationCommand(
    Applicant Applicant,
    string[]? DeclarationCodes = null,
    string? Language = null
);

/// <summary>Submits a complete draft from a verified account and locks it.</summary>
public sealed class SubmitApplicationHandler(
    IApplicantLock locks,
    IApplicationLoader loader,
    IExpertApplicationRepository applications,
    IExpertEvidenceRepository evidences,
    IIdentityDocumentRepository identityDocuments,
    IReapplicationChecker reapplication,
    IApplicationDescriber describer,
    IScreeningCoordinator screening,
    IScreeningWakeup wakeup,
    ExpertPolicyOptions policy,
    IExpertPolicyProvider policies,
    IClientCases clientCases,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IRealtimeNotifier realtime
) : ICommandHandler<SubmitApplicationCommand, ExpertApplicationResponse>
{
    public async Task<ExpertApplicationResponse> HandleAsync(
        SubmitApplicationCommand command,
        CancellationToken ct
    )
    {
        var applicant = command.Applicant;
        // A client with a running case cannot become an expert (2026-12-26); once sent, booking is refused
        // (GetReviewOffer), so no case can start between here and the review.
        // ponytail: a booking sent in the same second as this check slips through; lock across services if it ever matters
        var openCases = await clientCases.CountOpenAsync(applicant.UserId, ct);
        if (openCases > 0)
            throw ExpertErrors.ApplicantHasOpenCases(openCases);
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        await locks.AcquireAsync(applicant.UserId, ct);
        var (profile, application) = await loader.GetCurrentAsync(applicant.UserId, ct);
        application.EnsureEditable();
        applicant.EnsureVerified();
        applicant.EnsureNotStaff();
        var submission = policy.Submission;
        var files = await evidences.ListTrackedAsync(application.Id, ct);
        var identity = await identityDocuments.ListTrackedAsync(application.Id, ct);
        if (files.Count(x => x.EvidenceType == ApplicationRules.CvCode) > 1)
            throw ExpertErrors.CvLimit();
        var evidenceCodes = IdentityDocument.EvidenceCodes(files, identity, clock.GetUtcNow());
        var missing = profile.MissingRequirements(evidenceCodes, submission);
        if (missing.Length > 0)
            throw ExpertErrors.ApplicationIncomplete(missing);
        // Declared years below the minimum can never pass EV-06 at Gate 1 (EligibilityRules), so refuse
        // now instead of after a review and a 30-day wait
        var eligibility = await policies.GetEligibilityAsync(ct);
        if ((profile.YearsExperience ?? 0) < eligibility.MinYearsExperience)
            throw ExpertErrors.ExperienceBelowMinimum(eligibility.MinYearsExperience);
        // After NOT_ELIGIBLE, waiting is not enough: each failed criterion needs a change (POL-EXP-REAPP)
        var unchanged = await reapplication.MissingChangesAsync(
            application,
            profile,
            evidenceCodes,
            ct
        );
        if (unchanged.Length > 0)
            throw ExpertErrors.MaterialChangeRequired(unchanged);
        var declarations = submission.Resolve(command.DeclarationCodes, command.Language);

        var now = clock.GetUtcNow();
        var existingEvents = await applications.ListEventsAsync(application.Id, ct);
        var submissionNumber = existingEvents.Count(x => x.ProfileSnapshot != null) + 1;
        var snapshot = ProfileSnapshot.Of(profile, applicant.Email, declarations);
        var submitted = application.Submit(applicant.UserId, now, snapshot);
        applications.AddEvent(submitted);
        foreach (var document in identity)
            document.MarkSubmitted(now);
        var run = await screening.StartForSubmissionAsync(
            application,
            submitted,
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
