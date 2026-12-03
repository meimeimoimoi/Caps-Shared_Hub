using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Qualifications;

namespace Caps.Expert.Application.Features.Qualifications;

/// <summary>Sets the competencies one of the expert's competency files supports.</summary>
public sealed record SetEvidenceCompetenciesCommand(
    Applicant Applicant,
    Guid QualificationId,
    Guid EvidenceId,
    IReadOnlyList<string>? Competencies
);

/// <summary>
/// Replaces the file's competencies while evidence is accepted; a file already submitted can gain
/// competencies but keeps those it was reviewed under.
/// </summary>
public sealed class SetEvidenceCompetenciesHandler(
    IApplicantLock locks,
    IQualificationRepository qualifications,
    IQualificationEvidenceRepository qualificationEvidence,
    ICompetencyEvidenceRepository competencyEvidence,
    ICompetencyAssessmentRepository assessments,
    IQualificationDescriber describer,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IRealtimeNotifier realtime
) : ICommandHandler<SetEvidenceCompetenciesCommand, ExpertQualificationResponse>
{
    public async Task<ExpertQualificationResponse> HandleAsync(
        SetEvidenceCompetenciesCommand command,
        CancellationToken ct
    )
    {
        var applicant = command.Applicant;
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        await locks.AcquireAsync(applicant.UserId, ct);
        var qualification =
            await qualifications.FindOwnedAsync(command.QualificationId, applicant.UserId, ct)
            ?? throw ExpertErrors.QualificationNotFound();
        var evidence =
            await qualificationEvidence.FindAsync(command.EvidenceId, qualification, ct)
            ?? throw ExpertErrors.EvidenceNotFound();
        // A reused Gate 1 file may be untied from every competency; the expert's own files keep at least one
        var codes =
            qualification.IsGate1File(evidence) && command.Competencies is not { Count: > 0 }
                ? []
                : CompetencyEvidenceRules.CleanCodes(command.Competencies);
        var current = await competencyEvidence.ListLinksForEvidenceAsync(evidence.Id, ct);
        var currentCodes = current.Select(x => x.Competency).ToArray();
        qualification.EnsureCanTie(evidence, currentCodes, codes);
        // Only the competencies being added or removed must be open; a file may stay tied to a passed one
        if (qualification.NeedsInformation)
        {
            CompetencyEvidenceRules.EnsureRequested(
                codes.Except(currentCodes).Concat(currentCodes.Except(codes)),
                await assessments.ListLatestAsync(qualification.Id, ct)
            );
        }
        var now = clock.GetUtcNow();
        competencyEvidence.RemoveLinks(current.Where(x => !codes.Contains(x.Competency)));
        competencyEvidence.AddLinks(
            codes
                .Except(currentCodes)
                .Select(code =>
                    CompetencyEvidenceLink.Create(qualification.Id, evidence.Id, code, now)
                )
        );
        qualification.Touch(now);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await realtime.ChangedAsync(
            ExpertRealtimeTopics.Qualifications,
            [applicant.UserId],
            [Permission.ExpertReview],
            ct
        );
        return await describer.DescribeAsync(applicant, qualification, ct);
    }
}
