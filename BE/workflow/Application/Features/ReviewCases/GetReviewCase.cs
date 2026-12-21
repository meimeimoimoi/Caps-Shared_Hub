using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Attachments;
using Caps.Workflow.Application.Features.Documents;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>One case seen by one of its parties.</summary>
public sealed record GetReviewCaseQuery(Guid UserId, Guid ReviewCaseId);

/// <summary>Returns the case with the expert's questions; to anyone but its client or expert it does not exist.</summary>.
public sealed class GetReviewCaseHandler(
    IReviewCaseRepository cases,
    IInfoRequestRepository infoRequests,
    IReviewAttachmentRepository attachments,
    IDocumentRepository? documents = null,
    ITemplateRepository? templates = null,
    TimeProvider? clock = null,
    ILocalPrivacyJournal? policy = null,
    ILocalRetention? retention = null
) : IQueryHandler<GetReviewCaseQuery, ReviewCaseResponse>
{
    public async Task<ReviewCaseResponse> HandleAsync(
        GetReviewCaseQuery query,
        CancellationToken ct
    )
    {
        var reviewCase =
            await cases.FindAsync(query.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        reviewCase.EnsureVisibleTo(query.UserId);
        var questions = await infoRequests.ListAsync(reviewCase.Id, ct);
        // An upload file's version holds file details, not draft fields: send its name instead of its content
        var canOpenFiles = await ParticipantFileAccess.CanOpenAsync(
            reviewCase,
            query.UserId,
            cases,
            clock ?? TimeProvider.System,
            ct,
            policy,
            retention
        );
        var source = canOpenFiles
            ? await attachments.FindSourceAsync(reviewCase.SourceVersionId, ct)
            : null;
        var uploaded = source?.FileUrl is not null;
        var hasDraft = source?.DraftContent() is not null;
        // A draft (or an uploaded file with extracted draft fields) opens filled into its Word template if matched
        var draft = source is null || (uploaded && !hasDraft) || documents is null ? null : source;
        var document = draft is null
            ? null
            : await documents!.GetByIdAsync(reviewCase.DocumentId, ct);
        var draftTitle = document?.Title;
        // A draft saved before any generation has no template version: its document's published one stands in,
        // the same fallback the export uses, so the expert can still fill the form
        var published =
            draft is { TemplateVersionId: null }
            && document?.TemplateId is { } templateId
            && templates is not null
                ? await templates.FindPublishedAsync(templateId, ct)
                : null;
        var fields = draft?.TemplateVersionId is { } templateVersionId
            ? await documents!.GetTemplateFieldSchemaAsync(templateVersionId, ct)
            : published?.FieldSchema;
        return ReviewCaseResponse.From(
            reviewCase,
            query.UserId,
            questions,
            source?.DraftContent(),
            uploaded ? OpenSourceFileHandler.FileNameOf(source!.Content)
                : draftTitle is null ? null
                : DocumentExportHelper.BuildExportFileName(draftTitle, source!.VersionNo, "docx"),
            // Only a settled case has a statement; its date is the last status change
            reviewCase.Outcome()
                is null
                ? null
                : await cases.FindLastStatusAtAsync(reviewCase.Id, ct),
            fields,
            fields is null ? null : draft!.TemplateVersionId ?? published!.Id
        ) with
        {
            CanOpenFiles = canOpenFiles,
        };
    }
}
