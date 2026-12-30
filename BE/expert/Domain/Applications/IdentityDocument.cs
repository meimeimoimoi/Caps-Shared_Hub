using Caps.Common.Domain;

namespace Caps.Expert.Domain.Applications;

/// <summary>
/// One identity image for EV-01: a CCCD side, the passport information page, or a residence paper the reviewer
/// asked for. The bytes stay encrypted in the separate identity store; the row keeps the reference and, once the
/// image is erased, the deletion receipt. No document number, original file name, OCR text or portrait is stored.
/// </summary>
public sealed class IdentityDocument
{
    public const string Front = EvidenceRetention.Front;
    public const string Back = EvidenceRetention.Back;
    public const string Passport = EvidenceRetention.Passport;

    /// <summary>Taken only while EV-01 was raised with a reason; never replaces the identity paper.</summary>
    public const string Residence = "RESIDENCE";

    public static readonly string[] Kinds = [Front, Back, Passport, Residence];

    /// <summary>An image not submitted in time is erased, even while the draft itself is kept.</summary>
    public static readonly TimeSpan UnsubmittedLifetime = TimeSpan.FromHours(24);

    public const int MaxBytes = 5 * 1024 * 1024;

    private IdentityDocument() { }

    /// <summary>Also the version id shown to reviewers and recorded in the access log.</summary>
    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid ApplicationId { get; private set; }
    public Guid ExpertProfileId { get; private set; }
    public string Kind { get; private set; } = default!;

    /// <summary>Object key in the identity store; kept after erasure so the receipt names what was deleted.</summary>
    public string StorageKey { get; private set; } = default!;
    public string ContentType { get; private set; } = default!;
    public long SizeBytes { get; private set; }
    public DateTimeOffset UploadedAt { get; private set; }

    /// <summary>Set when the application (or its supplement) carrying the image was sent.</summary>
    public DateTimeOffset? SubmittedAt { get; private set; }
    public DateTimeOffset? ErasedAt { get; private set; }

    /// <summary>Why the image was erased (<see cref="EraseReasons"/>).</summary>
    public string? EraseReason { get; private set; }

    public bool IsErased => ErasedAt != null;
    public bool CanRemove => !IsErased && SubmittedAt == null;
    public DateTimeOffset? ExpiresAt =>
        SubmittedAt == null ? UploadedAt + UnsubmittedLifetime : null;

    /// <summary>Records an uploaded image; its storage key is derived from the ids.</summary>
    /// <param name="contentType">Detected from the bytes (see <see cref="ValidateImage"/>).</param>
    public static IdentityDocument Create(
        ExpertApplication application,
        Guid userId,
        string kind,
        string contentType,
        long sizeBytes,
        DateTimeOffset now
    )
    {
        if (!Kinds.Contains(kind))
            throw ExpertErrors.IdentityKindInvalid();
        var document = new IdentityDocument
        {
            ApplicationId = application.Id,
            ExpertProfileId = application.ExpertProfileId,
            Kind = kind,
            ContentType = contentType,
            SizeBytes = sizeBytes,
            UploadedAt = now,
        };
        document.StorageKey = $"identity/{userId}/{application.Id}/{document.Id}";
        return document;
    }

    /// <summary>
    /// A draft takes the identity images. While more information is requested they come back only when the
    /// reviewer raised EV-01 (with the reason the decision requires), and only then a residence paper.
    /// </summary>
    public static void EnsureAccepted(
        ExpertApplication application,
        string kind,
        IEnumerable<EligibilityCheck> latest
    )
    {
        if (!Kinds.Contains(kind))
            throw ExpertErrors.IdentityKindInvalid();
        application.EnsureAcceptsFile(false);
        if (application.NeedsInformation)
            ApplicationRules.EnsureGroupRequested(EligibilityCriteria.LegalEligibility, latest);
        else if (kind == Residence)
            throw ExpertErrors.ResidenceNotRequested();
    }

    /// <summary>PNG or JPG up to 5 MB, judged by the bytes; returns the detected content type.</summary>
    public static string ValidateImage(byte[] content)
    {
        if (content.Length == 0)
            throw ExpertErrors.EvidenceRequired();
        if (content.Length > MaxBytes)
            throw ExpertErrors.IdentityTooLarge();
        var type = FileSignature.Detect(content);
        return type is FileSignature.Jpeg or FileSignature.Png
            ? type
            : throw ExpertErrors.IdentityInvalidType();
    }

    /// <summary>Usable for a submission: already sent, or uploaded less than 24 hours ago and not erased.</summary>
    public bool CountsAt(DateTimeOffset now) =>
        SubmittedAt != null || (!IsErased && now < UploadedAt + UnsubmittedLifetime);

    /// <summary>Binds the image to the submission; an expired image stays unsent and is erased.</summary>
    public void MarkSubmitted(DateTimeOffset now)
    {
        if (SubmittedAt == null && !IsErased && CountsAt(now))
            SubmittedAt = now;
    }

    /// <summary>Records the receipt once the stored image is gone; the first reason wins.</summary>
    public void MarkErased(string reason, DateTimeOffset now)
    {
        if (IsErased)
            return;
        ErasedAt = now;
        EraseReason = reason;
    }

    /// <summary>
    /// The reason to erase the image now, or null to keep it: unsubmitted images last 24 hours from upload and
    /// never outlive the draft or the request they answer; submitted ones stay while Gate 1 is still open and,
    /// after NOT_ELIGIBLE, until the applicant may apply again (the window to explain or contest the result).
    /// </summary>
    /// <param name="applicationStatus">Status of the application the image belongs to.</param>
    /// <param name="earliestReapplyAt">The application's earliest re-application time, set on NOT_ELIGIBLE.</param>
    /// <param name="now">Current time.</param>
    public string? DueErasure(
        string applicationStatus,
        DateTimeOffset? earliestReapplyAt,
        DateTimeOffset now
    )
    {
        if (IsErased)
            return null;
        var open =
            applicationStatus
            is ExpertApplicationStatus.Submitted
                or ExpertApplicationStatus.AiScreening
                or ExpertApplicationStatus.NeedMoreInformation;
        if (SubmittedAt == null)
        {
            if (now >= UploadedAt + UnsubmittedLifetime)
                return EraseReasons.Expired;
            return open || applicationStatus == ExpertApplicationStatus.Draft
                ? null
                : EraseReasons.PurposeEnded;
        }
        var explaining =
            applicationStatus == ExpertApplicationStatus.NotEligible && now < earliestReapplyAt;
        return open || explaining ? null : EraseReasons.PurposeEnded;
    }

    /// <summary>
    /// EV-01 is complete with both CCCD sides or the passport page; a residence paper alone never is. Images
    /// erased after submission still count, so a decided application never turns incomplete after cleanup.
    /// </summary>
    public static bool CompletesLegalEvidence(
        IEnumerable<IdentityDocument> documents,
        DateTimeOffset now
    )
    {
        var kinds = documents.Where(x => x.CountsAt(now)).Select(x => x.Kind).ToHashSet();
        return kinds.Contains(Passport)
            ? !kinds.Contains(Front) && !kinds.Contains(Back)
            : kinds.Contains(Front) && kinds.Contains(Back);
    }

    /// <summary>Changing paper type requires removing the other draft images explicitly.</summary>
    public static void EnsureCompatible(
        IEnumerable<IdentityDocument> documents,
        string kind,
        DateTimeOffset now
    )
    {
        if (kind == Residence)
            return;
        if (
            documents.Any(x =>
                x.CountsAt(now) && x.Kind != Residence && (x.Kind == Passport) != (kind == Passport)
            )
        )
        {
            throw ExpertErrors.IdentityMixed();
        }
    }

    /// <summary>Evidence groups held for submission: EV-01 counts only through the identity store.</summary>
    public static string[] EvidenceCodes(
        IEnumerable<ExpertEvidence> files,
        IEnumerable<IdentityDocument> identity,
        DateTimeOffset now
    ) =>
        files
            .Select(x => x.EvidenceType)
            .Where(x => x != EligibilityCriteria.LegalEligibility)
            .Concat(
                CompletesLegalEvidence(identity, now) ? [EligibilityCriteria.LegalEligibility] : []
            )
            .Distinct()
            .ToArray();

    /// <summary>Values of <see cref="EraseReason"/>.</summary>
    public static class EraseReasons
    {
        public const string Removed = "REMOVED";
        public const string Replaced = "REPLACED";
        public const string Expired = "EXPIRED";
        public const string PurposeEnded = "PURPOSE_ENDED";
    }
}
