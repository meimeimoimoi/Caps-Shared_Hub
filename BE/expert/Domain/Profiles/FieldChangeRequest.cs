using Caps.Common.Domain;
using Caps.Expert.Domain.Applications;
using Caps.Expert.Domain.Qualifications;
using Caps.Expert.Domain.Reviews;

namespace Caps.Expert.Domain.Profiles;

/// <summary>
/// An approved expert asks to add one expertise field or swap one for another. A reviewer runs a short Gate 2
/// on the competencies that depend on the field; until it passes, the profile and the approved services stay
/// as they are.
/// </summary>
public sealed class FieldChangeRequest
{
    private FieldChangeRequest() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid ExpertProfileId { get; private set; }
    public ExpertProfile ExpertProfile { get; private set; } = default!;

    /// <summary>The field asked for (codes of ApplicationRules).</summary>
    public string Field { get; private set; } = default!;

    /// <summary>The field it takes the place of; null when adding.</summary>
    public string? ReplacesField { get; private set; }
    public string Status { get; private set; } = FieldChangeStatus.PendingReview;

    /// <summary>The expert's experience in the field, with each supplement added below.</summary>
    public string Explanation { get; private set; } = default!;
    public List<ExcuseFile> Files { get; private set; } = [];

    /// <summary>Results of the latest decision; earlier rounds are in the audit log.</summary>
    public List<FieldChangeResult> Results { get; private set; } = [];

    /// <summary>How many times more information was asked for.</summary>
    public int InformationRounds { get; private set; }
    public Guid? ReviewerUserId { get; private set; }
    public DateTimeOffset SubmittedAt { get; private set; }
    public DateTimeOffset? DecidedAt { get; private set; }
    public DateTimeOffset? EarliestReapplyAt { get; private set; }
    public DateTimeOffset CreatedAt { get; private set; }

    public bool IsOpen =>
        Status is FieldChangeStatus.PendingReview or FieldChangeStatus.NeedMoreInformation;

    /// <summary>Opens a request after checking the limits against the profile and its other requests.</summary>
    /// <param name="approvedServices">Codes of the services the expert is approved for.</param>
    /// <param name="requests">The expert's earlier requests, in any status.</param>
    public static FieldChangeRequest Open(
        ExpertProfile profile,
        string? field,
        string? replaces,
        string? explanation,
        IReadOnlyList<ExcuseFile> files,
        IReadOnlyCollection<string> approvedServices,
        IReadOnlyCollection<FieldChangeRequest> requests,
        DateTimeOffset now
    )
    {
        if (approvedServices.Count == 0)
            throw ExpertErrors.FieldChangeNotAllowed();
        var code = ApplicationRules.NormalizeFields([field ?? ""]).Single();
        replaces = string.IsNullOrWhiteSpace(replaces) ? null : replaces.Trim();
        if (string.IsNullOrWhiteSpace(explanation))
            throw ExpertErrors.FieldChangeExplanationRequired();
        if (files.Count == 0)
            throw ExpertErrors.EvidenceRequired();
        if (files.Count > FieldChangeRules.MaxFiles)
            throw ExpertErrors.FieldChangeFileLimit(FieldChangeRules.MaxFiles);
        if (profile.Fields.Contains(code))
            throw ExpertErrors.FieldAlreadyHeld(code);
        var open = requests.Where(x => x.IsOpen).ToArray();
        if (open.Any(x => x.Field == code))
            throw ExpertErrors.FieldChangePending(code);
        if (replaces == null)
        {
            var adding = open.Count(x => x.ReplacesField == null);
            if (profile.Fields.Length + adding >= FieldChangeRules.MaxFields)
                throw ExpertErrors.FieldLimit(FieldChangeRules.MaxFields);
        }
        else
        {
            if (!profile.Fields.Contains(replaces))
                throw ExpertErrors.InvalidField(replaces);
            if (FieldChangeRules.RequiredFields(approvedServices).Contains(replaces))
                throw ExpertErrors.FieldInUse(replaces);
            if (open.Any(x => x.ReplacesField == replaces))
                throw ExpertErrors.FieldChangePending(replaces);
        }
        // Same rule as Gate 2: after a FAIL, wait for the policy interval and bring something new (BR-E22)
        var rejected = LatestRejection(requests, code);
        if (rejected?.EarliestReapplyAt > now)
            throw ExpertErrors.ReapplyTooEarly(rejected.EarliestReapplyAt.Value);
        var turnedDown = requests.Where(x =>
            x.Field == code && x.Status == FieldChangeStatus.Rejected
        );
        if (rejected != null && !HasNewFile(files, turnedDown.SelectMany(x => x.Files)))
            throw ExpertErrors.NewEvidenceRequired();
        // Cancelling and sending again continues the same review: it must not buy more information rounds
        // or hide from the next reviewer what was asked
        var last = requests.Where(x => x.Field == code).MaxBy(x => x.CreatedAt);
        var resumed = last?.Status == FieldChangeStatus.Cancelled ? last : null;
        return new()
        {
            ExpertProfileId = profile.Id,
            ExpertProfile = profile,
            Field = code,
            ReplacesField = replaces,
            Explanation = explanation.Trim(),
            Files = [.. files],
            InformationRounds = resumed?.InformationRounds ?? 0,
            Results =
            [
                .. (resumed?.Results ?? []).Select(x =>
                    FieldChangeResult.Create(x.Code, x.Result, x.Note)
                ),
            ],
            SubmittedAt = now,
            CreatedAt = now,
        };
    }

    private static bool HasNewFile(
        IEnumerable<ExcuseFile> files,
        IEnumerable<ExcuseFile> earlier
    ) => files.ExceptBy(earlier.Select(x => x.Sha256), x => x.Sha256).Any();

    /// <summary>The last time the field was turned down, if ever.</summary>
    public static FieldChangeRequest? LatestRejection(
        IEnumerable<FieldChangeRequest> requests,
        string field
    ) =>
        requests
            .Where(x => x.Field == field && x.Status == FieldChangeStatus.Rejected)
            .MaxBy(x => x.DecidedAt);

    /// <summary>Sends what the reviewer asked for: an explanation, files or both.</summary>
    public void Supplement(string? note, IReadOnlyList<ExcuseFile> files, DateTimeOffset now)
    {
        if (Status != FieldChangeStatus.NeedMoreInformation)
            throw ExpertErrors.FieldChangeLocked(Status);
        if (string.IsNullOrWhiteSpace(note) && files.Count == 0)
            throw ExpertErrors.SupplementEmpty();
        if (string.IsNullOrWhiteSpace(note) && !HasNewFile(files, Files))
            throw ExpertErrors.NewEvidenceRequired();
        if (files.Count > FieldChangeRules.MaxFiles)
            throw ExpertErrors.FieldChangeFileLimit(FieldChangeRules.MaxFiles);
        if (!string.IsNullOrWhiteSpace(note))
            Explanation = $"{Explanation}\n\n{note.Trim()}";
        Files.AddRange(files);
        SubmittedAt = now;
        Status = FieldChangeStatus.PendingReview;
    }

    /// <summary>The expert drops the request; there is no waiting time before asking again.</summary>
    public void Cancel(DateTimeOffset now)
    {
        if (!IsOpen)
            throw ExpertErrors.FieldChangeLocked(Status);
        Status = FieldChangeStatus.Cancelled;
        DecidedAt = now;
    }

    /// <summary>
    /// Short Gate 2 decision: any FAIL rejects, otherwise any NEED_MORE_INFORMATION goes back to the expert,
    /// all PASS approves and puts the field on the profile. There is no final approval: the service itself was
    /// already approved.
    /// </summary>
    /// <param name="seenSubmittedAt">SubmittedAt of the version the reviewer read.</param>
    /// <param name="isExpertActive">False while the account or every service is suspended.</param>
    /// <param name="maxRounds">How many times more information may be asked for.</param>
    public void Decide(
        Guid reviewerUserId,
        IReadOnlyCollection<CompetencyResult> results,
        DateTimeOffset seenSubmittedAt,
        bool isExpertActive,
        int maxRounds,
        TimeSpan reapplyAfter,
        DateTimeOffset now
    )
    {
        if (Status != FieldChangeStatus.PendingReview)
            throw ExpertErrors.FieldChangeLocked(Status);
        if (reviewerUserId == ExpertProfile.UserId)
            throw ExpertErrors.SelfReviewNotAllowed();
        if (!isExpertActive)
            throw ExpertErrors.FieldChangeOnHold();
        // Another reviewer may have asked for more and got it since this one opened the page
        // (the database keeps microseconds only, so allow for rounding)
        if ((SubmittedAt - seenSubmittedAt).Duration() > TimeSpan.FromMilliseconds(1))
            throw ExpertErrors.FieldChangeUpdated();
        var codes = FieldChangeRules.Competencies;
        if (results.Count != codes.Length || codes.Except(results.Select(x => x.Code)).Any())
            throw ExpertErrors.FieldChangeCriteriaInvalid(string.Join(", ", codes));
        foreach (var result in results)
        {
            if (!CompetencyCriteria.Results.Contains(result.Result))
                throw ExpertErrors.InvalidCompetencyResult(result.Code);
            if (string.IsNullOrWhiteSpace(result.Note))
                throw ExpertErrors.CompetencyNoteRequired(result.Code);
        }
        var outcome = CompetencyRules.Outcome(results);
        InformationRequestRules.EnsureAllowed(
            outcome,
            InformationRounds,
            maxRounds,
            QualificationStatus.NeedMoreInformation
        );
        Results =
        [
            .. results
                .OrderBy(x => x.Code)
                .Select(x => FieldChangeResult.Create(x.Code, x.Result, x.Note!.Trim())),
        ];
        ReviewerUserId = reviewerUserId;
        DecidedAt = now;
        switch (outcome)
        {
            case QualificationStatus.Fail:
                Status = FieldChangeStatus.Rejected;
                EarliestReapplyAt = now + reapplyAfter;
                break;
            case QualificationStatus.NeedMoreInformation:
                Status = FieldChangeStatus.NeedMoreInformation;
                InformationRounds++;
                break;
            default:
                Status = FieldChangeStatus.Approved;
                ExpertProfile.ApplyFieldChange(Field, ReplacesField, now);
                break;
        }
    }
}
