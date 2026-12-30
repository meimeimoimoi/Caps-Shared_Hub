using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Attachments;
using Caps.Workflow.Application.Features.Documents;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>One case seen by one of its parties.</summary>
public sealed record GetReviewCaseQuery(Guid UserId, Guid ReviewCaseId);

/// <summary>Returns the case with the expert's questions; to anyone but its client or expert it does not exist.</summary>.
public sealed class GetReviewCaseHandler(
    IReviewCaseRepository cases,
    IInfoRequestRepository infoRequests,
    IReviewAttachmentRepository attachments,
    TimeProvider clock,
    IDocumentRepository? documents = null,
    ITemplateRepository? templates = null,
    WorkCalendar? calendar = null,
    ILocalPrivacyJournal? policy = null,
    ILocalRetention? retention = null,
    ICaseEvidenceRepository? evidence = null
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
        // An upload file's version holds file details, not draft fields: send its name instead of its content.
        // An expert who has not signed yet gets neither, nor one whose access to the files has ended
        var mayOpen = await ParticipantFileAccess.CanOpenAsync(
            reviewCase,
            query.UserId,
            cases,
            clock,
            ct,
            policy,
            retention
        );
        var source = mayOpen
            ? await attachments.FindSourceAsync(reviewCase.SourceVersionId, ct)
            : null;
        var uploaded = source?.FileUrl is not null;
        var hasDraft = source?.DraftContent() is not null;
        // A draft (or an uploaded file with extracted draft fields) opens filled into its Word template if matched
        var draft = source is null || (uploaded && !hasDraft) || documents is null ? null : source;
        var document = documents is null
            ? null
            : await documents.GetByIdAsync(reviewCase.DocumentId, ct);
        var draftTitle = draft is null ? null : document?.Title;
        // A draft saved before any generation has no template version: its document's published one stands in,
        // the same fallback the export uses, so the expert can still fill the form, also once the template is paused
        var published =
            draft is { TemplateVersionId: null }
            && document?.TemplateId is { } templateId
            && templates is not null
                ? await templates.FindPublishedVersionAsync(templateId, ct)
                : null;
        var fields = draft?.TemplateVersionId is { } templateVersionId
            ? await documents!.GetTemplateFieldSchemaAsync(templateVersionId, ct)
            : published?.FieldSchema;
        var response = ReviewCaseResponse.From(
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
            CanOpenFiles = mayOpen,
            // Shown before signing too: the expert must know which period they would answer for
            PeriodStart = document?.PeriodStart,
            PeriodEnd = document?.PeriodEnd,
            SupplementNo = document?.SupplementNo,
            NoticeDeadline = reviewCase.NoticeDeadline(calendar),
            ExpertFieldRevoked =
                query.UserId == reviewCase.RequesterUserId
                && evidence is not null
                && ReviewCase.StoppableWhenFieldRevoked.Contains(reviewCase.Status)
                && await StopForRevokedFieldHandler.WasRecordedAsync(evidence, reviewCase.Id, ct),
            DraftSavedAt = evidence is null
                ? null
                : await evidence.ListDraftSavesAsync(reviewCase.Id, ct),
            // The file comes only once the client accepted (or the case ended otherwise); a fix replaces the first
            ResultVersionId =
                query.UserId == reviewCase.RequesterUserId
                && !ReviewCase.OpenStatuses.Contains(reviewCase.Status)
                // Refunded in full because the expert was locked: the work is not the client's
                && reviewCase.DeclineReason != ReviewCase.ExpertLocked
                && document is { Status: not Document.InReview }
                && evidence is not null
                    ? (await evidence.ListVersionsAsync(reviewCase, ct))
                        .LastOrDefault(v => v.VersionType == DocumentVersion.ExpertReviewed)
                        ?.Id
                    : null,
        };
        // The revision holds the client's figures too
        return mayOpen ? response : response with { RevisedContent = null };
    }
}
