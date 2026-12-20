namespace Caps.Workflow.Domain.Review;

/// <summary>Redacted evidence facts and a time-limited grant for one immutable dispute file.</summary>
public sealed class DisputeFileAccess(Guid disputeId, Guid fileId)
{
    public Guid DisputeId { get; } = disputeId;
    public Guid FileId { get; } = fileId;
    public string? PreviewKind { get; private set; }
    public long? PreviewAmount { get; private set; }
    public int? PreviewPage { get; private set; }
    public Guid? RequesterId { get; private set; }
    public Guid? AssignmentRevision { get; private set; }
    public string? ReasonCode { get; private set; }
    public Guid? RequestId { get; private set; }
    public Guid? ApproverId { get; private set; }
    public DateTimeOffset? ExpiresAt { get; private set; }

    /// <summary>Records only allowed evidence facts, without copying original file content.</summary>
    public void SetPreview(string kind, long? amount, int? page)
    {
        if (
            kind is not ("PAYROLL" or "TAX" or "STATEMENT" or "IDENTITY")
            || amount is < 0 or > 999_999_999_999
            || page is < 1 or > 1000
            || (kind == "IDENTITY" && amount is not null)
        )
        {
            throw WorkflowErrors.InvalidDisputeEvidence();
        }
        PreviewKind = kind;
        PreviewAmount = amount;
        PreviewPage = page;
    }

    /// <summary>Creates a pending request tied to the current assignment.</summary>
    public Guid Request(Guid userId, Guid revision, string reason)
    {
        if (reason is not ("CHECK_ORIGINAL" or "CHECK_SIGNATURE" or "CHECK_AMOUNT"))
        {
            throw WorkflowErrors.InvalidDisputeEvidence();
        }
        RequesterId = userId;
        AssignmentRevision = revision;
        ReasonCode = reason;
        RequestId = Guid.NewGuid();
        ApproverId = null;
        ExpiresAt = null;
        return RequestId.Value;
    }

    /// <summary>Approves exactly the pending request, by a second staff member.</summary>
    public void Approve(Guid actor, Guid request, ReviewDispute dispute, DateTimeOffset now)
    {
        if (
            request == Guid.Empty
            || request != RequestId
            || ApproverId is not null
            || RequesterId is null
            || RequesterId == actor
            || RequesterId != dispute.AssignedStaffId
            || AssignmentRevision is null
            || AssignmentRevision != dispute.FileAccessRevision
        )
        {
            throw WorkflowErrors.DisputeFileAccessDenied();
        }
        ApproverId = actor;
        ExpiresAt = now.AddMinutes(15);
    }

    /// <summary>Checks the original-file grant for the current assignment.</summary>
    public bool CanOpen(Guid actor, ReviewDispute dispute, DateTimeOffset now) =>
        RequesterId == actor
        && dispute.AssignedStaffId == actor
        && AssignmentRevision is not null
        && AssignmentRevision == dispute.FileAccessRevision
        && ApproverId is not null
        && now < ExpiresAt;

    /// <summary>Revokes the original and requires a new request and review.</summary>
    public void Revoke()
    {
        RequestId = null;
        ApproverId = null;
        ExpiresAt = null;
    }
}
