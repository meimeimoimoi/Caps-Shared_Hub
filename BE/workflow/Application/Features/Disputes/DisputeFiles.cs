using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Attachments;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.Disputes;

/// <summary>Checks the active case grant and audits each original file opened by staff.</summary>
public sealed class DisputeFiles(
    IReviewCaseRepository cases,
    IReviewDisputeRepository disputes,
    IReviewAttachmentRepository attachments,
    IDisputeFileRepository files,
    IQueryHandler<OpenSourceFileQuery, AttachmentFile> source,
    IQueryHandler<OpenAttachmentQuery, AttachmentFile> attachment,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IDisputeOriginalAccess originalAccess
)
{
    public async Task<DisputeFilesResponse> ListAsync(
        Guid caseId,
        Guid staffId,
        string sessionScope,
        CancellationToken ct
    )
    {
        var reviewCase =
            await cases.FindAsync(caseId, ct) ?? throw WorkflowErrors.ReviewCaseNotFound();
        var dispute = await FindOpenAsync(reviewCase, ct);
        var grant = await FindGrantAsync(dispute, staffId, sessionScope, ct);
        DisputeFileResponse[] visibleFiles = [];
        if (grant is not null)
        {
            var attachmentIds = (await attachments.ListAsync(caseId, ct)).Select(file => file.Id);
            var dossierIds =
                reviewCase.Dossier?.Rows.SelectMany(row => row.Files).Select(file => file.VersionId)
                ?? [];
            visibleFiles = attachmentIds
                .Concat(dossierIds)
                .Prepend(reviewCase.SourceVersionId)
                .Distinct()
                .Select(id => new DisputeFileResponse(id, id == reviewCase.SourceVersionId))
                .ToArray();
        }

        return new(
            dispute.AssignedStaffId == staffId,
            dispute.AssignedStaffId is null,
            grant?.ExpiresAt,
            visibleFiles
        );
    }

    public async Task ChangeAssignmentAsync(
        Guid caseId,
        Guid staffId,
        bool release,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var (reviewCase, dispute) = await LockAsync(caseId, ct);
        if (staffId == reviewCase.RequesterUserId || staffId == reviewCase.ExpertUserId)
        {
            throw WorkflowErrors.DisputeFileAccessDenied();
        }
        dispute.ChangeAssignment(staffId, release);
        Record(dispute, null, staffId, null, release ? "RELEASE" : "CLAIM", null);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    public async Task UnlockAsync(
        Guid caseId,
        Guid staffId,
        string sessionScope,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var (_, dispute) = await LockAsync(caseId, ct);
        if (dispute.AssignedStaffId != staffId || dispute.FileAccessRevision is not { } revision)
        {
            throw WorkflowErrors.DisputeFileAccessDenied();
        }

        var grant = new DisputeOriginalAccessGrant(
            Guid.NewGuid(),
            clock.GetUtcNow().AddMinutes(15)
        );
        Record(dispute, null, staffId, grant.Id, "AUTHORIZE_ORIGINALS", null);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await originalAccess.SetAsync(new(dispute.Id, revision, sessionScope), grant, ct);
    }

    public async Task<AttachmentFile> OpenAsync(
        Guid caseId,
        Guid? requestedAttachmentId,
        Guid staffId,
        string sessionScope,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(caseId, ct) ?? throw WorkflowErrors.ReviewCaseNotFound();
        var dispute =
            await disputes.FindByCaseAsync(caseId, ct) ?? throw WorkflowErrors.DisputeNotFound();
        var fileId = requestedAttachmentId ?? reviewCase.SourceVersionId;
        var grant =
            dispute.Status == ReviewDispute.Open && reviewCase.Status == ReviewCaseStatus.Disputed
                ? await FindGrantAsync(dispute, staffId, sessionScope, ct)
                : null;
        RecordAccess(
            caseId,
            dispute,
            fileId,
            staffId,
            grant?.Id,
            grant is not null ? "ALLOW_ORIGINAL" : "DENY_ORIGINAL",
            grant is not null ? null : "NO_ACTIVE_GRANT"
        );
        await unitOfWork.SaveChangesAsync(ct);
        if (grant is null)
        {
            await tx.CommitAsync(ct);
            throw WorkflowErrors.DisputeFileAccessDenied();
        }
        AttachmentFile file;
        try
        {
            file = requestedAttachmentId is { } id
                ? await attachment.HandleAsync(
                    new(staffId, caseId, id) { HasDisputeGrant = true },
                    ct
                )
                : await source.HandleAsync(new(staffId, caseId) { HasDisputeGrant = true }, ct);
        }
        catch (Exception) when (!ct.IsCancellationRequested)
        {
            RecordAccess(caseId, dispute, fileId, staffId, grant.Id, "ORIGINAL_READ_FAILED", null);
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            throw;
        }
        try
        {
            var accessId = RecordAccess(
                caseId,
                dispute,
                fileId,
                staffId,
                grant.Id,
                "ORIGINAL_PREPARED",
                null
            );
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return file with
            {
                DisputeDelivery = new(
                    caseId,
                    dispute.Id,
                    fileId,
                    staffId,
                    grant.Id,
                    accessId,
                    null
                ),
            };
        }
        catch
        {
            await file.Content.DisposeAsync();
            throw;
        }
    }

    private async Task<(ReviewCase Case, ReviewDispute Dispute)> LockAsync(
        Guid id,
        CancellationToken ct
    )
    {
        var reviewCase =
            await cases.FindForUpdateAsync(id, ct) ?? throw WorkflowErrors.ReviewCaseNotFound();
        return (reviewCase, await FindOpenAsync(reviewCase, ct));
    }

    private async Task<ReviewDispute> FindOpenAsync(ReviewCase reviewCase, CancellationToken ct)
    {
        var dispute = await disputes.FindByCaseAsync(reviewCase.Id, ct);
        return
            dispute?.Status == ReviewDispute.Open && reviewCase.Status == ReviewCaseStatus.Disputed
            ? dispute
            : throw WorkflowErrors.DisputeNotFound();
    }

    private void Record(
        ReviewDispute dispute,
        Guid? fileId,
        Guid actor,
        Guid? request,
        string action,
        string? reason
    ) =>
        files.Record(
            new(
                Guid.NewGuid(),
                dispute.Id,
                fileId,
                actor,
                request,
                action,
                reason,
                clock.GetUtcNow()
            )
        );

    private Guid RecordAccess(
        Guid caseId,
        ReviewDispute dispute,
        Guid fileId,
        Guid actor,
        Guid? request,
        string action,
        string? reason,
        string? previewRevision = null
    )
    {
        var id = Guid.NewGuid();
        files.RecordAccess(
            caseId,
            new(id, dispute.Id, fileId, actor, request, action, reason, clock.GetUtcNow()),
            previewRevision
        );
        return id;
    }

    private async Task<DisputeOriginalAccessGrant?> FindGrantAsync(
        ReviewDispute dispute,
        Guid staffId,
        string sessionScope,
        CancellationToken ct
    )
    {
        if (dispute.AssignedStaffId != staffId || dispute.FileAccessRevision is not { } revision)
        {
            return null;
        }

        var grant = await originalAccess.FindAsync(new(dispute.Id, revision, sessionScope), ct);
        return grant?.ExpiresAt > clock.GetUtcNow() ? grant : null;
    }
}
