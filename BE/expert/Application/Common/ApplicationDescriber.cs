using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain.Applications;
using Caps.Expert.Domain.Profiles;
using Caps.Expert.Domain.Reviews;

namespace Caps.Expert.Application.Common;

/// <summary>Combines the application, profile, files and history, and works out the allowed actions.</summary>
public sealed class ApplicationDescriber(
    IExpertApplicationRepository applications,
    IExpertEvidenceRepository evidences,
    IIdentityDocumentRepository identityDocuments,
    IEligibilityCheckRepository eligibility,
    IReapplicationChecker reapplication,
    IExpertPolicyProvider policies,
    ExpertPolicyOptions policy,
    TimeProvider clock
) : IApplicationDescriber
{
    public async Task<ExpertApplicationResponse> DescribeAsync(
        Applicant applicant,
        ExpertProfile profile,
        ExpertApplication application,
        CancellationToken ct
    )
    {
        var files = await evidences.ListAsync(application.Id, ct);
        var history = await applications.ListEventsAsync(application.Id, ct);
        var checks = await eligibility.ListLatestAsync(application.Id, ct);
        var submission = policy.Submission;
        var now = clock.GetUtcNow();
        var identity = (await identityDocuments.ListAsync(application.Id, ct))
            .Where(x => x.CountsAt(now))
            .ToArray();
        var evidenceCodes = IdentityDocument.EvidenceCodes(files, identity, now);
        var missing = profile.MissingRequirements(evidenceCodes, submission);
        var changesRequired = await reapplication.MissingChangesAsync(
            application,
            profile,
            evidenceCodes,
            ct
        );
        var eligibilityPolicy = await policies.GetEligibilityAsync(ct);
        var work = await policies.GetReviewWorkAsync(ct);
        // Gate 1 deadline for the information asked for (2026-12-26); past it the reviewer may conclude
        var supplementDueAt = application.NeedsInformation
            ? InformationRequestRules.SupplementDueAt(
                history.Select(x => (x.FromStatus, x.ToStatus, x.CreatedAt)),
                ExpertApplicationStatus.NeedMoreInformation,
                work.SupplementDays
            )
            : null;
        var verified = applicant.EmailVerified;
        var maxFiles = ApplicationRules.MaxFilesPerApplication;
        return new(
            application.Id.ToString(),
            application.Status,
            application.SubmittedAt,
            application.DecidedAt,
            application.DecisionNote,
            application.EarliestReapplyAt,
            application.CreatedAt,
            application.UpdatedAt,
            new(
                profile.DisplayName,
                applicant.Email,
                profile.Phone,
                profile.BirthDate,
                profile.Title,
                profile.Company,
                profile.Location,
                profile.Bio,
                profile.YearsExperience,
                profile.Fields,
                profile.Highlights
            ),
            files
                .Select(x => new ExpertEvidenceResponse(
                    x.Id.ToString(),
                    x.EvidenceType,
                    x.FileName,
                    x.ContentType,
                    x.SizeBytes,
                    x.CreatedAt,
                    application.CanRemove(x),
                    x.SourceUrl
                ))
                .ToArray(),
            history
                .Select(x => new ExpertApplicationEventResponse(
                    x.FromStatus,
                    x.ToStatus,
                    x.Note,
                    x.CreatedAt,
                    x.ActorUserId == applicant.UserId
                ))
                .ToArray(),
            checks
                .Select(x => new EligibilityCheckResponse(
                    x.Criterion,
                    x.Result,
                    x.Note,
                    x.CreatedAt,
                    x.AppliedMinYearsExperience
                ))
                .ToArray(),
            missing,
            verified,
            application.CanEdit,
            application.AcceptsFiles && files.Count < maxFiles,
            application.CanEdit && verified && missing.Length == 0 && changesRequired.Length == 0,
            application.NeedsInformation && verified,
            maxFiles,
            submission.RequiredEvidenceCodes,
            submission
                .Declarations.Select(x => new DeclarationResponse(x.Code, x.Language, x.Text))
                .ToArray(),
            eligibilityPolicy.MinYearsExperience,
            changesRequired,
            CompetencySubmissions.Rounds(
                history.Select(x => (x.FromStatus, x.ToStatus)),
                work.MaxInformationRequests,
                ExpertApplicationStatus.NeedMoreInformation
            ) with
            {
                SupplementDueAt = supplementDueAt,
            },
            identity.Select(IdentityResponses.Of).ToArray()
        );
    }
}
