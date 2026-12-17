using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Attachments;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>A client asks an expert to review one version of their document.</summary>
public sealed record RequestReviewCommand(
    Guid UserId,
    string? UserEmail,
    Guid DocumentId,
    Guid SourceVersionId,
    Guid ExpertProfileId,
    string ServiceCode,
    string? ProblemDescription,
    string? ExpectedOutcome,
    string? ContractVersion,
    long? ExpectedFee = null,
    string? DocumentType = null,
    Guid? ChecklistId = null,
    IReadOnlyList<BookingAnswer>? Answers = null
);

/// <summary>The client's answer to one checklist row.</summary>
/// <param name="Status">A <see cref="DossierStatus"/> value.</param>
/// <param name="FileVersionIds">Version ids returned by the upload of the supporting files.</param>
public sealed record BookingAnswer(string Code, string Status, Guid[]? FileVersionIds = null);

/// <summary>
/// Opens the case awaiting payment with the price, fee and turnaround read from the expert service,
/// never from the client.
/// </summary>
public sealed class RequestReviewHandler(
    IDocumentRepository documents,
    IReviewAttachmentRepository sources,
    IExpertOfferings offerings,
    IReviewCaseRepository cases,
    IReviewCaseLookup openCases,
    IReviewChecklistRepository checklists,
    ITemplateRepository templates,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<RequestReviewCommand, ReviewCaseResponse>
{
    public async Task<ReviewCaseResponse> HandleAsync(
        RequestReviewCommand command,
        CancellationToken ct
    )
    {
        //Local check first, so a wrong document never costs a call to the expert service
        if (
            !await documents.OwnsVersionAsync(
                command.UserId,
                command.DocumentId,
                command.SourceVersionId,
                ct
            )
        )
        {
            throw WorkflowErrors.DocumentNotFound();
        }
        // A supporting file is not a document to review
        var document = await documents.GetByIdAsync(command.DocumentId, ct);
        if (document is null or { Source: Document.SupportingFile })
        {
            throw WorkflowErrors.DocumentNotFound();
        }
        // An empty draft without a template leaves an expert nothing to check; with one, the expert fills its form
        if (
            (await sources.FindSourceAsync(command.SourceVersionId, ct))?.IsEmptyDraft() == true
            && document.TemplateId is null
        )
        {
            throw WorkflowErrors.DraftEmpty();
        }

        // BR-G02: one running case per document, whatever the version or the expert. The document row stays
        // locked until the commit, so a booking sent at the same moment waits and then sees this case
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        if (await openCases.HasOpenCaseForUpdateAsync(command.DocumentId, ct))
        {
            throw WorkflowErrors.CaseAlreadyOpen();
        }

        var offer =
            await offerings.FindAsync(command.ExpertProfileId, command.ServiceCode, ct)
            ?? throw WorkflowErrors.ExpertServiceUnavailable();

        // The template names the fields its reviewer needs and the expert's price for it
        var template =
            !string.IsNullOrWhiteSpace(command.DocumentType)
                ? await templates.FindByCodeAsync(command.DocumentType, ct)
                    ?? throw WorkflowErrors.DossierInvalid("unknown document type")
            : document.TemplateId is { } templateId
                ? await templates.FindWithVersionsAsync(templateId, ct)
            : null;
        // Prices are per document type, so a booking without one has no price
        if (template is null)
        {
            throw WorkflowErrors.DossierInvalid("choose a document type");
        }
        if (template is { IsOpenForReview: false })
        {
            throw WorkflowErrors.DocumentTypeNotOpen();
        }
        if (template?.CanBeReviewedBy(offer.ExpertFields ?? []) == false)
        {
            throw WorkflowErrors.ExpertFieldMissing();
        }
        // The expert may not take this type, or price it on its own; the client must have seen that price
        offer = offer.ForDocumentType(template?.Code);
        // BR-M35: book the price the client saw; one changed meanwhile is never booked silently
        if (command.ExpectedFee is { } seen && seen != offer.Fee)
        {
            throw WorkflowErrors.PriceChanged(seen, offer.Fee);
        }
        var now = clock.GetUtcNow();
        var dossier = await BuildDossierAsync(command, document, now, ct);
        var (reviewCase, opened) = ReviewCase.Request(
            command.UserId,
            command.UserEmail,
            command.DocumentId,
            command.SourceVersionId,
            offer,
            command.ProblemDescription,
            command.ExpectedOutcome,
            command.ContractVersion,
            now,
            dossier
        );
        cases.Add(reviewCase);
        cases.AddHistory(opened);
        try
        {
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch (UniqueConstraintException)
        {
            // Two bookings of the same version sent at the same moment: the partial unique index stops the second
            throw WorkflowErrors.CaseAlreadyOpen();
        }
        return ReviewCaseResponse.From(reviewCase, command.UserId);
    }

    /// <summary>Null when the chosen document type has no published checklist for the tax year: nothing more is asked.</summary>
    private async Task<ReviewDossier?> BuildDossierAsync(
        RequestReviewCommand command,
        Document document,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        var published = (await checklists.ListAsync(publishedOnly: true, ct))
            .Where(x => x.TaxYear == document.PeriodEnd.Year)
            .ToArray();
        if (published.Length == 0)
        {
            return null;
        }
        var checklist = published.FirstOrDefault(x => x.DocumentType == command.DocumentType);
        if (checklist is null)
        {
            var chosen =
                await templates.FindByCodeAsync(command.DocumentType ?? "", ct)
                ?? throw WorkflowErrors.DossierInvalid("unknown document type");
            // A draft knows its template, so picking another type cannot skip that template's checklist.
            // An uploaded file does not: there the expert sees what it is and asks for what is missing
            if (
                document.TemplateId is { } madeFrom
                && madeFrom != chosen.Id
                && await templates.FindWithVersionsAsync(madeFrom, ct) is { } own
                && published.Any(x => x.DocumentType == own.Code)
            )
            {
                throw WorkflowErrors.DossierInvalid("the document was made from another template");
            }
            return null;
        }
        if (command.ChecklistId != checklist.Id)
        {
            throw WorkflowErrors.ChecklistChanged();
        }

        var answers = new List<DossierAnswer>();
        foreach (var answer in command.Answers ?? [])
        {
            var files = new List<DossierFile>();
            foreach (var versionId in answer.FileVersionIds ?? [])
            {
                files.Add(await LockFileAsync(command.UserId, versionId, now, ct));
            }
            answers.Add(new(answer.Code, answer.Status, files));
        }
        return ReviewDossier.Build(checklist, answers);
    }

    // ponytail: two queries per file, at most 30 files; load them in one query if booking gets slow
    private async Task<DossierFile> LockFileAsync(
        Guid userId,
        Guid versionId,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        var version = await sources.FindSourceAsync(versionId, ct);
        var file = version is null ? null : await documents.GetByIdAsync(version.DocumentId, ct);
        if (
            version is null
            || file is not { Source: Document.SupportingFile }
            || file.OwnerUserId != userId
        )
        {
            throw WorkflowErrors.DocumentNotFound();
        }
        file.LockForBooking(now);
        // Name and hash come from the stored version, never from the client
        return new(
            file.Id,
            version.Id,
            OpenSourceFileHandler.FileNameOf(version.Content) ?? file.Title,
            version.ContentHash
        );
    }
}
