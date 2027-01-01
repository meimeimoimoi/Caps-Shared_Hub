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
    /// adds files after the case ended. The client's unsent answer files (drafts) are hidden from the expert too,
    /// also after a case ended unanswered.
    /// </summary>
    public bool HidesFrom(Guid userId, ReviewAttachment attachment) =>
        userId == ExpertUserId
        && (
            attachment.IsDraft
            || (!OpenStatuses.Contains(Status) && !ClaimOpen && attachment.UploadedAt > UpdatedAt)
        );

    /// <summary>
    /// A party adds a file while the review runs or a dispute is open (the client, outside a dispute, only while
    /// the expert waits for more information); the caller stores the bytes under the
    /// attachment's FileUrl. To anyone else the case does not exist. The same file twice (same bytes) is
    /// refused, so a double click or a second drop does not fill the uploader's limit.
    /// </summary>
    /// <param name="existing">The files the case already holds.</param>
    /// <param name="question">The open question; the client's file then stays a draft until the answer is sent.</param>
    public ReviewAttachment AddAttachment(
        Guid userId,
        string? fileName,
        byte[] content,
        IReadOnlyCollection<ReviewAttachment> existing,
        DateTimeOffset now,
        ReviewDispute? dispute = null,
        InfoRequest? question = null
    )
    {
        var role = ParticipantRoleOf(userId);
        // Evidence closes with the statement window for both parties, so neither answers after the other
        if (dispute?.EvidenceOpen(now) == false)
        {
            throw WorkflowErrors.DisputeEvidenceClosed();
        }
        // The expert works on the platform and never sends a file: the review is the template and the revised
        // document, and in a dispute they answer in writing (2026-12-23). Outside a dispute the client sends files
        // only when the expert asks for more information.
        if (
            role == CaseParticipant.Expert
            || Status is not (ReviewCaseStatus.AwaitingUserInformation or ReviewCaseStatus.Disputed)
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
        var answering =
            Status == ReviewCaseStatus.AwaitingUserInformation
            && question is { Status: InfoRequest.Open }
            && question.ReviewCaseId == Id
                ? question
                : null;
        var attachment = ReviewAttachment.Create(Id, userId, fileName, content, now, answering);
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

    /// <summary>
    /// The client removes their own draft while the question is open. Once the answer is sent the file stays
    /// (the expert saw it and the log recorded it); dispute evidence and claim papers are never drafts.
    /// </summary>
    public void EnsureAttachmentRemovable(Guid userId, ReviewAttachment attachment)
    {
        if (
            attachment.UploadedBy != userId
            || ParticipantRoleOf(userId) != CaseParticipant.Client
            || Status != ReviewCaseStatus.AwaitingUserInformation
            || !attachment.IsDraft
        )
        {
            throw WorkflowErrors.AttachmentNotRemovable();
        }
    }
}
