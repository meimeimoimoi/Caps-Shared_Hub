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
    IReadOnlyList<BookingAnswer>? Answers = null,
    int? SupplementNo = null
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
    TimeProvider clock,
    ILegalPublicationReader? publications = null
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
        var source = await sources.FindSourceAsync(command.SourceVersionId, ct);
        if (source?.IsEmptyDraft() == true && document.TemplateId is null)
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
            await offerings.FindAsync(
                command.ExpertProfileId,
                command.ServiceCode,
                ct,
                command.UserId
            ) ?? throw WorkflowErrors.ExpertServiceUnavailable();

        // The template names the fields its reviewer needs and the expert's price for it
        var bookedId = string.IsNullOrWhiteSpace(command.DocumentType)
            ? document.TemplateId
            : (
                await templates.FindByCodeAsync(command.DocumentType, ct)
                ?? throw WorkflowErrors.DossierInvalid("unknown document type")
            ).Id;
        // Prices are per document type, so a booking without one has no price
        if (bookedId is not { } id)
        {
            throw WorkflowErrors.DossierInvalid("choose a document type");
        }
        // A draft knows its template: booked as another type it would skip the papers or pay the price of that type.
        // An uploaded file does not: there the expert sees what it is and may return it
        if (document.TemplateId is { } madeFrom && madeFrom != id)
        {
            throw WorkflowErrors.DossierInvalid("the document was made from another template");
        }

        // The same lock serializes approval decisions; a paused template has no open year below
        await templates.LockAsync(id, ct);
        var template =
            await templates.FindWithVersionsAsync(id, ct)
            ?? throw WorkflowErrors.DocumentTypeNotOpen();
        // Drafts made before 21/12 could carry a template their document does not: the draft's own one counts
        if (
            source?.TemplateVersionId is { } madeWith
            && template.Versions.All(x => x.Id != madeWith)
        )
        {
            throw WorkflowErrors.DossierInvalid("the document was made from another template");
        }
        var published = await checklists.ListAsync(publishedOnly: true, ct);
        var openYears = template.OpenTaxYears(published);
        if (!template.IsOpenForReview || openYears.Length == 0)
        {
            throw WorkflowErrors.DocumentTypeNotOpen();
        }
        if (!openYears.Contains(document.TaxYear))
        {
            throw WorkflowErrors.TaxYearNotOpen(openYears);
        }
        // Uploads only cap the length: a booked return must be one calendar year
        document.DescribeFiling(command.SupplementNo, template.AsksFiling(document.TaxYear));
        if (!template.CanBeReviewedBy(offer.ExpertFields ?? []))
            throw WorkflowErrors.ExpertFieldMissing();
        // The expert may not take this type, or price it on its own; the client must have seen that price
        offer = offer.ForDocumentType(template.Code);
        // BR-M35: book the price the client saw; one changed meanwhile is never booked silently
        // A booking without the price seen gets the current one back to confirm, like a changed price
        if (command.ExpectedFee != offer.Fee)
        {
            throw WorkflowErrors.PriceChanged(command.ExpectedFee, offer.Fee);
        }
        var now = clock.GetUtcNow();
        // The newest approved version of the document's tax year sets the papers it owes
        var released = template.ReleasedFor(document.TaxYear)!;
        var dossier = await BuildDossierAsync(command, template.Code, released, now, ct);
        var current = publications == null ? null : await publications.CurrentAsync("contract", ct);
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
            dossier,
            current?.Version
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

    private async Task<ReviewDossier?> BuildDossierAsync(
        RequestReviewCommand command,
        string code,
        TemplateVersion released,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        var proposal = released.Proposal!;
        var checklist = await checklists.FindPublishedAsync(code, released.TaxYear, ct);
        if (
            proposal.RequiresChecklist == false
            && proposal.ChecklistId == null
            && proposal.Items == null
            && checklist == null
            && command.ChecklistId == null
            && command.Answers is null or { Count: 0 }
        )
        {
            return null;
        }
        if (
            proposal.RequiresChecklist != true
            || checklist is null
            || checklist.Id != proposal.ChecklistId
            || checklist.Status != TemplateVersionStatus.Published
            || checklist.DocumentType != code
            || checklist.TaxYear != released.TaxYear
            || proposal.Items is not { Length: > 0 }
            || !proposal.Items.SequenceEqual(checklist.Items)
            || command.ChecklistId != checklist.Id
        )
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
