using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.Attachments;

/// <summary>The case's files visible to a participant with file access.</summary>
public sealed record ListAttachmentsQuery(Guid UserId, Guid ReviewCaseId);

/// <summary>Returns the booking's papers, then the added files oldest first; to anyone but the parties or an admin the case does not exist.</summary>
public sealed class ListAttachmentsHandler(
    IReviewCaseRepository cases,
    IReviewAttachmentRepository attachments,
    TimeProvider? clock = null,
    ILocalPrivacyJournal? policy = null,
    ILocalRetention? retention = null
) : IQueryHandler<ListAttachmentsQuery, AttachmentResponse[]>
{
    public async Task<AttachmentResponse[]> HandleAsync(
        ListAttachmentsQuery query,
        CancellationToken ct
    )
    {
        var reviewCase =
            await cases.FindAsync(query.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        if (
            !await ParticipantFileAccess.CanOpenAsync(
                reviewCase,
                query.UserId,
                cases,
                clock ?? TimeProvider.System,
                ct,
                policy,
                retention
            )
        )
        {
            return [];
        }
        var files = await attachments.ListAsync(reviewCase.Id, ct);
        var visible = files.Where(x => !reviewCase.HidesFrom(query.UserId, x));
        return
        [
            .. await ListPapersAsync(reviewCase, ct),
            .. visible.Select(AttachmentResponse.From),
        ];
    }

    // ponytail: one query per file, at most 30 files; load them in one query if the list gets slow
    private async Task<List<AttachmentResponse>> ListPapersAsync(
        ReviewCase reviewCase,
        CancellationToken ct
    )
    {
        var papers = new List<AttachmentResponse>();
        foreach (var row in reviewCase.Dossier?.Rows ?? [])
        {
            foreach (var file in row.Files)
            {
                if (await attachments.FindSourceAsync(file.VersionId, ct) is not { } version)
                    continue;
                var (contentType, sizeBytes) = OpenSourceFileHandler.TypeAndSizeOf(version.Content);
                papers.Add(
                    new(
                        file.VersionId.ToString(),
                        file.FileName,
                        contentType,
                        sizeBytes,
                        reviewCase.RequesterUserId.ToString(),
                        reviewCase.CreatedAt,
                        row.Name
                    )
                );
            }
        }
        return papers;
    }
}
