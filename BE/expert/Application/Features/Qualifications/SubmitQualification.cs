using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Applications;

namespace Caps.Expert.Application.Features.Qualifications;

/// <summary>The expert sends the prepared competency evidence for review.</summary>
public sealed record SubmitQualificationCommand(Applicant Applicant, Guid QualificationId);

/// <summary>PREPARING → COMPETENCY_REVIEW once at least one file is tied to a competency (E5).</summary>
public sealed class SubmitQualificationHandler(
    IApplicantLock locks,
    IQualificationRepository qualifications,
    IExpertApplicationRepository applications,
    IReviewClaimEventRepository claimEvents,
    ICompetencyEvidenceRepository competencyEvidence,
    IQualificationDescriber describer,
    IClientCases clientCases,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IRealtimeNotifier realtime
) : ICommandHandler<SubmitQualificationCommand, ExpertQualificationResponse>
{
    public async Task<ExpertQualificationResponse> HandleAsync(
        SubmitQualificationCommand command,
        CancellationToken ct
    )
    {
        var applicant = command.Applicant;
        applicant.EnsureVerified();
        // Sending Gate 2 closes booking (ExpertServiceQualification.KeepsFromBooking), so no booked case may be open
        var openCases = await clientCases.CountOpenAsync(applicant.UserId, ct);
        if (openCases > 0)
            throw ExpertErrors.ApplicantHasOpenCases(openCases);
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        await locks.AcquireAsync(applicant.UserId, ct);
        var qualification =
            await qualifications.FindOwnedAsync(command.QualificationId, applicant.UserId, ct)
            ?? throw ExpertErrors.QualificationNotFound();
        var links = await competencyEvidence.ListLinksAsync(qualification.Id, ct);
        var tiedFiles = links.Select(x => x.EvidenceId).Distinct().Count();
        var now = clock.GetUtcNow();
        qualifications.AddEvent(qualification.Submit(applicant.UserId, tiedFiles, now));
        // The reviewer who passed Gate 1 gets Gate 2 first, so one person follows the expert
        var gate1Decision = (
            await applications.ListEventsAsync(qualification.ApplicationId, ct)
        ).LastOrDefault(x => x.ToStatus == ExpertApplicationStatus.Eligible);
        var assigned = qualification.AssignToGate1Reviewer(
            gate1Decision?.ActorUserId,
            applicant.UserId,
            now
        );
        if (assigned != null)
            claimEvents.Add(assigned);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        // The qualification joins the Gate 2 queue
        await realtime.ChangedAsync(
            ExpertRealtimeTopics.Qualifications,
            [applicant.UserId],
            [Permission.ExpertReview],
            ct
        );
        return await describer.DescribeAsync(applicant, qualification, ct);
    }
}
