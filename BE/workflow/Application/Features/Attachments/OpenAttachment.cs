using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.Attachments;

/// <summary>One file of the case for a participant or a checked dispute reviewer.</summary>
public sealed record OpenAttachmentQuery(Guid UserId, Guid ReviewCaseId, Guid AttachmentId)
{
    internal bool HasDisputeGrant { get; init; }
}

/// <summary>Streams the file and logs which party opened it; a file of another case is not found, so ids cannot be probed across cases.</summary>
public sealed class OpenAttachmentHandler(
    IReviewCaseRepository cases,
    IReviewAttachmentRepository attachments,
    IObjectStorage storage,
    ICaseEvidenceRepository evidence,
    TimeProvider clock,
    ILocalPrivacyJournal? policy = null,
    ILocalRetention? retention = null
) : IQueryHandler<OpenAttachmentQuery, AttachmentFile>
{
    public async Task<AttachmentFile> HandleAsync(OpenAttachmentQuery query, CancellationToken ct)
    {
        var reviewCase =
            await cases.FindAsync(query.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        if (!query.HasDisputeGrant)
        {
            await ParticipantFileAccess.EnsureOpenAsync(
                reviewCase,
                query.UserId,
                cases,
                clock,
                ct,
                policy,
                retention
            );
        }
        var file = await OpenAsync(reviewCase, query, ct);
        if (query.UserId is { } reader)
        {
            await evidence.LogFileOpenAsync(
                new(reviewCase.Id, reader, file.FileName, clock.GetUtcNow()),
                ct
            );
        }
        return file;
    }

    private async Task<AttachmentFile> OpenAsync(
        ReviewCase reviewCase,
        OpenAttachmentQuery query,
        CancellationToken ct
    )
    {
        var attachmentId = query.AttachmentId;
        // A paper sent with the booking is listed by its version id
        if (
            reviewCase.Dossier?.Rows.Any(r => r.Files.Any(f => f.VersionId == attachmentId)) == true
        )
        {
            var version = await attachments.FindSourceAsync(attachmentId, ct);
            return await OpenSourceFileHandler.OpenUploadAsync(storage, version, ct);
        }
        var attachment =
            await attachments.FindAsync(reviewCase.Id, attachmentId, ct)
            ?? throw WorkflowErrors.AttachmentNotFound();
        if (query.UserId is { } userId && reviewCase.HidesFrom(userId, attachment))
        {
            throw WorkflowErrors.AttachmentNotFound();
        }
        var content = await storage.OpenAsync(attachment.FileUrl, ct);
        return new(content, attachment.ContentType, attachment.FileName);
    }
}
