namespace Caps.Workflow.Domain.Review;

// Files the parties add to a case
public sealed partial class ReviewCase
{
    /// <summary>Days after a case closes that its expert can still open its files (the payout hold).</summary>
    public const int ExpertFileAccessDays = 7;

    /// <summary>
    /// True while the expert has not signed: before accepting they see the booking brief only, never the files
    /// (decision of 2026-12-08), so a contract binds them before any client data reaches them. A request they turned
    /// down, let lapse or saw withdrawn stays locked: they never signed.
    /// </summary>
    public bool FilesLockedFor(Guid userId) => userId == ExpertUserId && AcceptedAt is null;

    /// <summary>
    /// A party may open the case's files; the expert only once they accepted, and loses them
    /// ExpertFileAccessDays after the case closes, or at once when they hand it back or withdraw, unless a
    /// compensation claim is open, while the client keeps them.
    /// UpdatedAt is the closing time once the case is closed.
    /// </summary>
    public void EnsureFilesOpenableBy(Guid userId, DateTimeOffset now)
    {
        EnsureVisibleTo(userId);
        if (!MayOpenFiles(userId, now))
        {
            throw WorkflowErrors.AttachmentNotFound();
        }
    }

    /// <summary>
    /// The same rule with the closing time and the retention days that apply: the expert's files also stay
    /// while a compensation claim is open, and end at once after a hand-back.
    /// </summary>
    /// <summary>Whether a visible party may open files at the supplied time.</summary>
    public bool CanOpenFiles(
        Guid userId,
        DateTimeOffset now,
        DateTimeOffset? closedAt,
        int accessDays = ExpertFileAccessDays
    )
    {
        EnsureVisibleTo(userId);
        return userId == RequesterUserId
            || (
                AcceptedAt is not null
                && (
                    OpenStatuses.Contains(Status)
                    || ClaimOpen
                    || (
                        Status != ReviewCaseStatus.ExpertDeclined
                        && closedAt is { } closed
                        && now < closed.AddDays(Math.Clamp(accessDays, 0, ExpertFileAccessDays))
                    )
                )
            );
    }

    /// <summary>The time rule above for a party, also for what the client typed in the app instead of uploading.</summary>
    public bool MayOpenFiles(Guid userId, DateTimeOffset now) =>
        !FilesLockedFor(userId)
        && (
            userId != ExpertUserId
            || OpenStatuses.Contains(Status)
            || ClaimOpen
            || (
                Status != ReviewCaseStatus.ExpertDeclined
                && now <= UpdatedAt.AddDays(ExpertFileAccessDays)
            )
        );

    /// <summary>
    /// The paper of a claim that no admin accepted: hidden from the expert like the claim itself. Only a claim
    /// adds files after the case ended.
    /// </summary>
    public bool HidesFrom(Guid userId, ReviewAttachment attachment) =>
        userId == ExpertUserId
        && !OpenStatuses.Contains(Status)
        && !ClaimOpen
        && attachment.UploadedAt > UpdatedAt;

    /// <summary>
    /// A party adds a file while the review runs or a dispute is open (the client, outside a dispute, only while
    /// the expert waits for more information); the caller stores the bytes under the
    /// attachment's FileUrl. To anyone else the case does not exist. The same file twice (same bytes) is
    /// refused, so a double click or a second drop does not fill the uploader's limit.
    /// </summary>
    /// <param name="existing">The files the case already holds.</param>
    public ReviewAttachment AddAttachment(
        Guid userId,
        string? fileName,
        byte[] content,
        IReadOnlyCollection<ReviewAttachment> existing,
        DateTimeOffset now,
        ReviewDispute? dispute = null
    )
    {
        var role = ParticipantRoleOf(userId);
        // Evidence closes with the statement window for both parties, so neither answers after the other
        if (dispute?.EvidenceOpen(now) == false)
        {
            throw WorkflowErrors.DisputeEvidenceClosed();
        }
        if (
            Status
            is not (
                ReviewCaseStatus.InReview
                or ReviewCaseStatus.AwaitingUserInformation
                or ReviewCaseStatus.AwaitingAcceptance
                or ReviewCaseStatus.AwaitingFix
                or ReviewCaseStatus.Disputed
            )
        )
        {
            throw WorkflowErrors.AttachmentsClosed(Status);
        }
        // The expert works on the platform: in a dispute they answer in writing, pointing at the locked versions
        if (role == CaseParticipant.Expert && Status == ReviewCaseStatus.Disputed)
        {
            throw WorkflowErrors.AttachmentsClosed(Status);
        }
        // Outside a dispute the client sends files only when the expert asks for more information
        if (
            role == CaseParticipant.Client
            && Status is not (ReviewCaseStatus.AwaitingUserInformation or ReviewCaseStatus.Disputed)
        )
        {
            throw WorkflowErrors.AttachmentsClosed(Status);
        }
        // A dispute has its own limit, so papers sent to answer the expert do not use up the client's evidence
        var counted = existing.Count(x =>
            x.UploadedBy == userId && (dispute is null || x.UploadedAt >= dispute.OpenedAt)
        );
        if (counted >= ReviewAttachment.MaxPerParty)
        {
            throw WorkflowErrors.AttachmentLimit(ReviewAttachment.MaxPerParty);
        }
        var attachment = ReviewAttachment.Create(Id, userId, fileName, content, now);
        // Files sent before the hash was stored are compared by name and size
        if (
            existing.Any(x =>
                x.ContentHash is null
                    ? x.FileName == attachment.FileName && x.SizeBytes == attachment.SizeBytes
                    : x.ContentHash == attachment.ContentHash
            )
        )
        {
            throw WorkflowErrors.AttachmentDuplicate(attachment.FileName);
        }
        return attachment;
    }

    /// <summary>Minutes after upload during which the uploader can take a file back.</summary>
    public const int AttachmentRemoveMinutes = 15;

    /// <summary>
    /// The uploader takes back a file sent by mistake: the client within AttachmentRemoveMinutes of uploading, the
    /// expert any time until the delivery it belongs to; a delivered file is evidence and stays. Never another
    /// party's file, during a dispute or once the case is closed.
    /// </summary>
    public void EnsureAttachmentRemovable(
        Guid userId,
        ReviewAttachment attachment,
        DateTimeOffset now
    )
    {
        var role = ParticipantRoleOf(userId);
        var open =
            Status
            is ReviewCaseStatus.InReview
                or ReviewCaseStatus.AwaitingUserInformation
                or ReviewCaseStatus.AwaitingAcceptance;
        var removable =
            role == CaseParticipant.Expert
                ? Status is ReviewCaseStatus.InReview or ReviewCaseStatus.AwaitingUserInformation
                    || (
                        Status == ReviewCaseStatus.AwaitingFix
                        && attachment.UploadedAt >= FixRequestedAt
                    )
                : open && now <= attachment.UploadedAt.AddMinutes(AttachmentRemoveMinutes);
        if (attachment.UploadedBy != userId || !removable)
        {
            throw WorkflowErrors.AttachmentNotRemovable(AttachmentRemoveMinutes);
        }
    }
}
