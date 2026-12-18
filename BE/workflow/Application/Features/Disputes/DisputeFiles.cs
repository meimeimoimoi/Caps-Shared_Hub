using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Attachments;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.Disputes;

/// <summary>Checks assignment and per-file approval before exposing dispute evidence.</summary>
public sealed class DisputeFiles(
    IReviewCaseRepository cases,
    IReviewDisputeRepository disputes,
    IReviewAttachmentRepository attachments,
    IDisputeFileRepository files,
    IQueryHandler<OpenSourceFileQuery, AttachmentFile> source,
    IQueryHandler<OpenAttachmentQuery, AttachmentFile> attachment,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IDisputeImagePreview? imagePreview = null,
    IEnumerable<IBusinessErasure>? erasureRequests = null
)
{
    public async Task<DisputeFilesResponse> ListAsync(
        Guid caseId,
        Guid staffId,
        CancellationToken ct
    )
    {
        var reviewCase =
            await cases.FindAsync(caseId, ct) ?? throw WorkflowErrors.ReviewCaseNotFound();
        var dispute = await FindOpenAsync(reviewCase, ct);
        var mine = dispute.AssignedStaffId == staffId;
        var rows = await files.ListAsync(dispute.Id, ct);
        var candidates = mine
            ? (await attachments.ListAsync(caseId, ct))
                .Select(x => x.Id)
                .Prepend(reviewCase.SourceVersionId)
            : rows.Where(x => CanApprove(x, dispute, staffId) || IsGrantIssuer(x, dispute, staffId))
                .Select(x => x.FileId);
        var byId = rows.ToDictionary(x => x.FileId);
        var now = clock.GetUtcNow();
        var response = new DisputeFilesResponse(
            mine,
            dispute.AssignedStaffId is null,
            candidates
                .Select(id =>
                {
                    byId.TryGetValue(id, out var row);
                    var pending = row is not null && CanApprove(row, dispute, staffId);
                    var issuer = row is not null && IsGrantIssuer(row, dispute, staffId);
                    var current = row?.AssignmentRevision == dispute.FileAccessRevision;
                    return new DisputeFileResponse(
                        id,
                        id == reviewCase.SourceVersionId,
                        mine && row?.PreviewKind is { } kind
                            ? new(kind, row.PreviewAmount, row.PreviewPage)
                            : null,
                        (mine && current) || pending || issuer ? row?.RequestId : null,
                        (mine && current) || pending || issuer ? row?.ReasonCode : null,
                        mine && current ? row?.ExpiresAt : null,
                        mine && row?.CanOpen(staffId, dispute, now) == true,
                        pending,
                        issuer || (mine && current && row?.RequestId is not null)
                    );
                })
                .ToArray()
        );
        var hasSummary = false;
        foreach (var file in response.Files)
        {
            if (file.Preview is null)
            {
                continue;
            }
            RecordAccess(
                caseId,
                dispute,
                file.FileId,
                staffId,
                null,
                "OPEN_REDACTED_SUMMARY",
                null
            );
            hasSummary = true;
        }
        if (hasSummary)
        {
            await unitOfWork.SaveChangesAsync(ct);
        }
        return response;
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

    public async Task SavePreviewAsync(
        Guid caseId,
        Guid fileId,
        Guid owner,
        DisputeEvidencePreview preview,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var (reviewCase, dispute) = await LockAsync(caseId, ct);
        reviewCase.EnsureRequester(owner);
        await EnsureFileAsync(reviewCase, fileId, ct);
        var row = await FindOrAddAsync(dispute.Id, fileId, ct);
        row.SetPreview(preview.Kind, preview.Amount, preview.Page);
        Record(dispute, fileId, owner, null, "SAVE_PREVIEW", null);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    /// <summary>Renders a page for the customer to select what may be shared.</summary>
    public async Task<byte[]> RenderOwnerPageAsync(
        Guid caseId,
        Guid fileId,
        Guid owner,
        int page,
        DisputeImageRegion? region,
        CancellationToken ct
    )
    {
        var reviewCase =
            await cases.FindAsync(caseId, ct) ?? throw WorkflowErrors.ReviewCaseNotFound();
        reviewCase.EnsureRequester(owner);
        await FindOpenAsync(reviewCase, ct);
        if (page is < 1 or > 1000 || region?.IsPartial == false)
        {
            throw WorkflowErrors.InvalidDisputeEvidence();
        }
        await EnsureFileAsync(reviewCase, fileId, ct);
        if (
            fileId == reviewCase.SourceVersionId
            && (await attachments.FindSourceAsync(fileId, ct))?.FileUrl is null
        )
        {
            throw WorkflowErrors.InvalidDisputeEvidence();
        }
        var file =
            fileId == reviewCase.SourceVersionId
                ? await source.HandleAsync(new(owner, caseId), ct)
                : await attachment.HandleAsync(new(owner, caseId, fileId), ct);
        await using var content = file.Content;
        return await ImagePreview.RenderAsync(content, file.ContentType, page, region, ct);
    }

    /// <summary>Publishes only the selected pixels as a private image.</summary>
    public async Task PublishImageAsync(
        Guid caseId,
        Guid fileId,
        Guid owner,
        int page,
        DisputeImageRegion region,
        CancellationToken ct
    )
    {
        var pixels = await RenderOwnerPageAsync(caseId, fileId, owner, page, region, ct);
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var (reviewCase, dispute) = await LockAsync(caseId, ct);
        reviewCase.EnsureRequester(owner);
        await EnsureFileAsync(reviewCase, fileId, ct);
        var image = Guid.NewGuid().ToString("N");
        var previous = await files.FindPublishedImageAsync(dispute.Id, fileId, ct);
        await ImagePreview.SaveAsync(ImageKey(caseId, fileId, image), pixels, ct);
        Record(dispute, fileId, owner, null, "PUBLISH_IMAGE_PREVIEW", image);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        if (previous is not null && erasureRequests?.Any() != true)
        {
            await ImagePreview.DeleteQuietlyAsync(ImageKey(caseId, fileId, previous));
        }
    }

    /// <summary>Opens a published crop only for the current assignee of an open dispute.</summary>
    public async Task<AttachmentFile> OpenImageAsync(
        Guid caseId,
        Guid fileId,
        Guid staff,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var (reviewCase, dispute) = await LockAsync(caseId, ct);
        if (dispute.AssignedStaffId != staff)
        {
            RecordAccess(
                caseId,
                dispute,
                fileId,
                staff,
                null,
                "DENY_IMAGE_PREVIEW",
                "NOT_ASSIGNED"
            );
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            throw WorkflowErrors.DisputeFileAccessDenied();
        }
        await EnsureFileAsync(reviewCase, fileId, ct);
        var revision =
            await files.FindPublishedImageAsync(dispute.Id, fileId, ct)
            ?? throw WorkflowErrors.AttachmentNotFound();
        Stream image;
        try
        {
            image = await ImagePreview.OpenAsync(ImageKey(caseId, fileId, revision), ct);
        }
        catch (Exception) when (!ct.IsCancellationRequested)
        {
            RecordAccess(
                caseId,
                dispute,
                fileId,
                staff,
                null,
                "IMAGE_PREVIEW_READ_FAILED",
                null,
                revision
            );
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
                staff,
                null,
                "OPEN_IMAGE_PREVIEW",
                null,
                revision
            );
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return new(image, "image/png", "")
            {
                DisputeDelivery = new(caseId, dispute.Id, fileId, staff, null, accessId, revision),
            };
        }
        catch
        {
            await image.DisposeAsync();
            throw;
        }
    }

    private IDisputeImagePreview ImagePreview =>
        imagePreview ?? throw WorkflowErrors.InvalidDisputeEvidence();

    private static string ImageKey(Guid caseId, Guid fileId, string revision) =>
        $"review-cases/{caseId}/previews/{fileId:N}/{revision}.png";

    public async Task<Guid> RequestAsync(
        Guid caseId,
        Guid fileId,
        Guid staffId,
        string reason,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var (reviewCase, dispute) = await LockAsync(caseId, ct);
        if (dispute.AssignedStaffId != staffId || dispute.FileAccessRevision is not { } revision)
        {
            throw WorkflowErrors.DisputeFileAccessDenied();
        }
        await EnsureFileAsync(reviewCase, fileId, ct);
        var row = await FindOrAddAsync(dispute.Id, fileId, ct);
        var request = row.Request(staffId, revision, reason);
        Record(dispute, fileId, staffId, request, "REQUEST_ORIGINAL", reason);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return request;
    }

    public async Task DecideAsync(
        Guid caseId,
        Guid fileId,
        Guid staffId,
        Guid request,
        bool revoke,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var (reviewCase, dispute) = await LockAsync(caseId, ct);
        await EnsureFileAsync(reviewCase, fileId, ct);
        var row =
            await files.FindAsync(dispute.Id, fileId, ct)
            ?? throw WorkflowErrors.DisputeFileAccessDenied();
        if (revoke)
        {
            if (
                row.RequestId != request
                || (row.ApproverId != staffId && dispute.AssignedStaffId != staffId)
            )
            {
                throw WorkflowErrors.DisputeFileAccessDenied();
            }
            row.Revoke();
        }
        else
        {
            if (staffId == reviewCase.RequesterUserId || staffId == reviewCase.ExpertUserId)
            {
                throw WorkflowErrors.DisputeFileAccessDenied();
            }
            row.Approve(staffId, request, dispute, clock.GetUtcNow());
        }
        Record(
            dispute,
            fileId,
            staffId,
            request,
            revoke ? "REVOKE_ORIGINAL" : "APPROVE_ORIGINAL",
            row.ReasonCode
        );
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    public async Task<AttachmentFile> OpenAsync(
        Guid caseId,
        Guid? requestedAttachmentId,
        Guid staffId,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(caseId, ct) ?? throw WorkflowErrors.ReviewCaseNotFound();
        var dispute =
            await disputes.FindByCaseAsync(caseId, ct) ?? throw WorkflowErrors.DisputeNotFound();
        var fileId = requestedAttachmentId ?? reviewCase.SourceVersionId;
        var row = await files.FindAsync(dispute.Id, fileId, ct);
        var allowed =
            dispute.Status == ReviewDispute.Open
            && reviewCase.Status == ReviewCaseStatus.Disputed
            && row?.CanOpen(staffId, dispute, clock.GetUtcNow()) == true;
        RecordAccess(
            caseId,
            dispute,
            fileId,
            staffId,
            row?.RequestId,
            allowed ? "ALLOW_ORIGINAL" : "DENY_ORIGINAL",
            allowed ? null : "NO_ACTIVE_GRANT"
        );
        await unitOfWork.SaveChangesAsync(ct);
        if (!allowed)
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
            RecordAccess(
                caseId,
                dispute,
                fileId,
                staffId,
                row?.RequestId,
                "ORIGINAL_READ_FAILED",
                null
            );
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
                row?.RequestId,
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
                    row?.RequestId,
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

    private async Task EnsureFileAsync(ReviewCase reviewCase, Guid fileId, CancellationToken ct)
    {
        var exists =
            fileId == reviewCase.SourceVersionId
                ? await attachments.FindSourceAsync(fileId, ct) is not null
                : await attachments.FindAsync(reviewCase.Id, fileId, ct) is not null;
        if (!exists)
        {
            throw WorkflowErrors.AttachmentNotFound();
        }
    }

    private async Task<DisputeFileAccess> FindOrAddAsync(
        Guid disputeId,
        Guid fileId,
        CancellationToken ct
    )
    {
        var row = await files.FindAsync(disputeId, fileId, ct);
        if (row is not null)
        {
            return row;
        }
        row = new(disputeId, fileId);
        files.Add(row);
        return row;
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

    private static bool CanApprove(DisputeFileAccess row, ReviewDispute dispute, Guid actor) =>
        row.RequestId is not null
        && row.ApproverId is null
        && row.RequesterId != actor
        && row.RequesterId == dispute.AssignedStaffId
        && row.AssignmentRevision == dispute.FileAccessRevision;

    private static bool IsGrantIssuer(DisputeFileAccess row, ReviewDispute dispute, Guid actor) =>
        row.RequestId is not null
        && row.ApproverId == actor
        && row.AssignmentRevision == dispute.FileAccessRevision;
}
