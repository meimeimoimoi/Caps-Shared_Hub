namespace Caps.Expert.Domain.Applications;

/// <summary>Classifies evidence by purpose. A due decision requires separate copy verification before removal.</summary>
public static class EvidenceRetention
{
    public const string Front = "IDENTITY_FRONT";
    public const string Back = "IDENTITY_BACK";
    public const string Passport = "PASSPORT";

    /// <summary>Availability of a purpose-specific evidence file for erasure review.</summary>
    public enum Disposition
    {
        NeedsClassification,
        Held,
        InUse,
        ReviewDue,
    }

    /// <summary>Evidence dates come from the application and the specific verification round.</summary>
    public sealed record Facts(
        string Type,
        string Status,
        DateTimeOffset Uploaded,
        DateTimeOffset? LastSave = null,
        DateTimeOffset? Submitted = null,
        DateTimeOffset? Decision = null,
        DateTimeOffset? ResponseDeadline = null,
        DateTimeOffset? Withdrawn = null,
        DateTimeOffset? PurposeEnded = null,
        bool Held = false,
        bool OtherActiveUse = false
    );

    /// <summary>A review date is not permission to destroy a file or its verification result.</summary>
    public sealed record Result(
        Disposition State,
        DateTimeOffset? ReviewAt,
        bool PendingWarning,
        bool ExcludeFromBackup
    );

    /// <summary>Approved limits for each purpose. Identity upload and pending-review limits have hard ceilings.</summary>
    public sealed record Limits(
        int Identity = 24,
        int Pending = 7,
        int Backlog = 30,
        int Application = 90,
        int Rejected = 90,
        int Withdrawn = 30,
        int Cv = 180,
        int Certificate = 180
    );

    public static Result Evaluate(Facts item, DateTimeOffset now, Limits? limits = null)
    {
        var settings = limits ?? new Limits();
        var identity = item.Type is Front or Back or Passport;
        var cv = item.Type == ApplicationRules.CvCode;
        var known =
            identity
            || cv
            || item.Type == ApplicationRules.CompetencyCode
            || ApplicationRules.EvidenceCodes.Contains(item.Type);
        Result Missing() => new(Disposition.NeedsClassification, null, false, true);
        Result Due(DateTimeOffset? at) =>
            at is null
                ? Missing()
                : new(at <= now ? Disposition.ReviewDue : Disposition.InUse, at, false, identity);

        if (item.Held)
            return new(Disposition.Held, null, false, identity || !known);
        if (
            !known
            || item.Uploaded > now
            || item.Decision > now
            || item.Withdrawn > now
            || item.PurposeEnded > now
            || item.LastSave > now
            || item.Submitted > now
        )
        {
            return Missing();
        }
        if (item.OtherActiveUse)
            return new(Disposition.InUse, null, false, identity);
        if (item.PurposeEnded is { } end)
        {
            return Due(
                identity || cv ? end : end.AddDays(Math.Clamp(settings.Certificate, 0, 180))
            );
        }
        if (item.Withdrawn is { } withdrawn)
        {
            return Due(
                identity ? withdrawn : withdrawn.AddDays(Math.Clamp(settings.Withdrawn, 0, 30))
            );
        }
        if (item.Status == ExpertApplicationStatus.Draft && item.Submitted is null)
        {
            return Due(
                identity
                    ? item.Uploaded.AddHours(Math.Clamp(settings.Identity, 1, 24))
                    : (item.LastSave ?? item.Uploaded).AddDays(
                        Math.Clamp(settings.Application, 30, 180)
                    )
            );
        }
        if (item.Submitted is not { } submitted)
            return Missing();
        if (item.Status == ExpertApplicationStatus.NeedMoreInformation)
        {
            if (item.ResponseDeadline is not { } deadline)
                return Missing();
            return identity
                ? Due(deadline)
                : new(Disposition.InUse, deadline, now >= deadline, false);
        }
        if (item.Status is ExpertApplicationStatus.Rejected or ExpertApplicationStatus.NotEligible)
        {
            if (
                item.Decision is not { } decision
                || item.ResponseDeadline is not { } response
                || response < decision
            )
            {
                return Missing();
            }
            return Due(
                identity ? response : response.AddDays(Math.Clamp(settings.Rejected, 0, 90))
            );
        }
        if (item.Status is ExpertApplicationStatus.Eligible or ExpertApplicationStatus.Approved)
        {
            if (item.Decision is not { } verified)
                return Missing();
            if (identity || cv)
                return Due(identity ? verified : verified.AddDays(Math.Clamp(settings.Cv, 0, 180)));
            return new(Disposition.InUse, null, false, false);
        }
        if (
            item.Status
            is ExpertApplicationStatus.Submitted
                or ExpertApplicationStatus.AiScreening
                or ExpertApplicationStatus.CapabilityReview
        )
        {
            return new(
                Disposition.InUse,
                submitted.AddDays(Math.Clamp(settings.Backlog, 7, 30)),
                now >= submitted.AddDays(Math.Clamp(settings.Pending, 1, 14)),
                identity
            );
        }
        return Missing();
    }
}
