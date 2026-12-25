using Caps.Common.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Domain.Workspace;

/// <summary>Only an explicit false permits a booking with no supporting documents.</summary>
public sealed record TemplateProposal(
    string Name,
    string? Description,
    string[] ExpertFields,
    bool? RequiresChecklist,
    ChecklistItem[]? Items,
    Guid Revision,
    Guid? ChecklistId = null,
    Guid? SubmittedBy = null,
    DateTimeOffset? SubmittedAt = null,
    Guid? DecidedBy = null,
    DateTimeOffset? DecidedAt = null,
    string? RejectionReason = null,
    Guid[]? Editors = null,
    // Whether a booking says first filing or Nth supplement (the form's boxes [02]/[03]); null on older versions asks
    bool? AsksFiling = null
);

/// <summary>One version of a template's fields (JSON schema); drafts can still change, published ones cannot.</summary>
public sealed class TemplateVersion
{
    private TemplateVersion() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid TemplateId { get; private set; }
    public Template Template { get; private set; } = default!;

    public int VersionNo { get; private set; }
    public string FieldSchema { get; private set; } = default!; // jsonb
    public string Status { get; private set; } = TemplateVersionStatus.Draft;
    public Guid CreatedBy { get; private set; }
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>The tax year this version's form applies to; documents drafted from it cover that whole year.</summary>
    public int TaxYear { get; private set; }

    public TemplateProposal? Proposal { get; private set; }
    public Guid Revision => Proposal?.Revision ?? Id;

    public void CheckRevision(Guid? expected)
    {
        if (expected != Revision)
            throw WorkflowErrors.TemplateChanged();
    }

    private const int MinTaxYear = 2000;
    private const int MaxTaxYear = 2100;

    /// <summary>Object storage key of the sample .docx users see their values written into; null when none was uploaded.</summary>
    public string? FileKey { get; private set; }

    /// <summary>The form's legal setting for the AI (purpose, topics, issuing documents, expert-review triggers); jsonb.</summary>
    public string LegalMetadata { get; private set; } = TemplateLegalMetadata.Empty;

    /// <summary>
    /// Sets the draft's sample Word file and returns the key it replaces, so the caller can delete that file.
    /// Published versions keep theirs, like their fields.
    /// </summary>
    public string? AttachFile(byte[] content, Guid? editor = null)
    {
        if (Status != TemplateVersionStatus.Draft)
            throw WorkflowErrors.TemplateNoDraft();
        // shortcut: reuses the attachment checks (ATTACHMENT_REQUIRED/TOO_LARGE/TYPE_INVALID, 50 MB); give templates their own if the FE must tell them apart
        if (Review.ReviewAttachment.DetectType(content) != Review.ReviewAttachment.Docx)
            throw WorkflowErrors.TemplateFileInvalid();
        var previous =
            FileKey?.StartsWith($"templates/{TemplateId}/{Id}/", StringComparison.Ordinal) == true
                ? FileKey
                : null;
        if (Proposal != null)
        {
            Proposal = Proposal with
            {
                Revision = UuidV7.NewGuid(),
                Editors = EditorsWith(editor ?? CreatedBy),
            };
        }
        // A new key per upload, so a failed save never leaves the row pointing at half-replaced bytes
        FileKey = $"templates/{TemplateId}/{Id}/{UuidV7.NewGuid()}.docx";
        return previous;
    }

    /// <summary>The first and last day of the tax year a document drafted from this version covers.</summary>
    public (DateOnly Start, DateOnly End) TaxPeriod() =>
        (new DateOnly(TaxYear, 1, 1), new DateOnly(TaxYear, 12, 31));

    /// <summary>
    /// Saves an admin's field schema: rewrites <paramref name="latest"/> while it is a draft, otherwise
    /// starts the next version as a draft, so published versions never change. A missing
    /// <paramref name="taxYear"/> keeps the latest version's year; the first version must name one.
    /// A missing <paramref name="legalMetadata"/> keeps the latest version's, checked again against the new fields.
    /// </summary>
    public static TemplateVersion SaveDraft(
        Template template,
        TemplateVersion? latest,
        string? fieldSchema,
        Guid createdBy,
        DateTimeOffset now,
        int? taxYear = null,
        string? legalMetadata = null,
        bool keepFile = false
    )
    {
        var fields = TemplateFields.Parse(fieldSchema);
        var schema = fieldSchema!;
        var year = ValidTaxYear(taxYear ?? latest?.TaxYear);
        var metadata = TemplateLegalMetadata.Normalize(
            legalMetadata ?? latest?.LegalMetadata,
            fields
        );
        if (latest?.Status == TemplateVersionStatus.PendingApproval)
            throw WorkflowErrors.TemplateChanged();
        if (latest is { Status: TemplateVersionStatus.Draft or TemplateVersionStatus.Rejected })
        {
            latest.Status = TemplateVersionStatus.Draft;
            latest.FieldSchema = schema;
            latest.TaxYear = year;
            latest.LegalMetadata = metadata;
            return latest;
        }
        return new TemplateVersion
        {
            Template = template,
            FileKey = keepFile ? latest?.FileKey : null,
            TemplateId = template.Id,
            VersionNo = (latest?.VersionNo ?? 0) + 1,
            FieldSchema = schema,
            TaxYear = year,
            LegalMetadata = metadata,
            CreatedBy = createdBy,
            CreatedAt = now,
        };
    }

    private Guid[] EditorsWith(Guid maker) =>
        (Proposal?.Editors ?? []).Append(maker).Distinct().ToArray();

    public void Configure(
        string? name,
        string? description,
        string[]? fields,
        bool? requiresChecklist,
        ChecklistItem[]? items,
        Guid maker,
        DateTimeOffset now,
        bool? asksFiling = null
    )
    {
        if (Status != TemplateVersionStatus.Draft)
            throw WorkflowErrors.TemplateNoDraft();
        if (string.IsNullOrWhiteSpace(name))
            throw WorkflowErrors.TemplateInvalid("Name");
        if (requiresChecklist != true && items is { Length: > 0 })
            throw WorkflowErrors.ChecklistInvalid("unexpected checklist rows");
        var rows =
            requiresChecklist == true && items is { Length: > 0 }
                ? ReviewChecklist
                    .SaveDraft(null, Template.Code, TaxYear, items, maker, now)
                    .Items.ToArray()
                : null;
        Proposal = new(
            name.Trim(),
            string.IsNullOrWhiteSpace(description) ? null : description.Trim(),
            Template.NormalizeFields(fields),
            requiresChecklist,
            rows,
            UuidV7.NewGuid(),
            Editors: EditorsWith(maker),
            AsksFiling: asksFiling
        );
    }

    public void Submit(Guid maker, Guid expectedRevision, DateTimeOffset now)
    {
        CheckRevision(expectedRevision);
        if (Status != TemplateVersionStatus.Draft)
            throw WorkflowErrors.TemplateNoDraft();
        if (Proposal is not { ExpertFields.Length: > 0, RequiresChecklist: not null } p)
            throw WorkflowErrors.TemplateInvalid("ExpertFields or checklist choice");
        if (
            p.RequiresChecklist == true
            && p.Items?.Any(x => x.Level == ChecklistLevel.Required) != true
        )
        {
            throw WorkflowErrors.ChecklistInvalid("at least one row must be REQUIRED");
        }
        // A booked client file is checked against this Word layout, so no type goes out without one
        if (FileKey == null)
            throw WorkflowErrors.TemplateFileNotFound();
        Proposal = p with { SubmittedBy = maker, SubmittedAt = now, Revision = UuidV7.NewGuid() };
        Status = TemplateVersionStatus.PendingApproval;
    }

    public void Decide(
        Guid checker,
        Guid expectedRevision,
        string decision,
        string? reason,
        TemplateVersion? current,
        DateTimeOffset now
    )
    {
        CheckRevision(expectedRevision);
        if (
            Status != TemplateVersionStatus.PendingApproval
            || Proposal is not { SubmittedBy: not null } p
        )
        {
            throw WorkflowErrors.TemplateChanged();
        }
        if (
            checker == CreatedBy
            || checker == p.SubmittedBy
            || p.Editors?.Contains(checker) == true
        )
        {
            throw WorkflowErrors.TemplateSelfApproval();
        }
        if (decision == "REJECT")
        {
            if (string.IsNullOrWhiteSpace(reason) || reason.Trim().Length > 1000)
                throw WorkflowErrors.TemplateInvalid("Reason");
            Status = TemplateVersionStatus.Rejected;
        }
        else if (decision == "APPROVE")
        {
            if (p.RequiresChecklist is null || p.ExpertFields.Length == 0)
                throw WorkflowErrors.TemplateInvalid("Proposal");
            // Sent before the Word layout became required
            if (FileKey == null)
                throw WorkflowErrors.TemplateFileNotFound();
            // Drafts saved before a policy change must meet the current AI source rules
            TemplateFields.Parse(FieldSchema);
            Template.Describe(p.Name, p.Description);
            Template.SetExpertFields(p.ExpertFields);
            if (current != null)
                current.Status = TemplateVersionStatus.Deprecated;
            Status = TemplateVersionStatus.Published;
        }
        else
        {
            throw WorkflowErrors.TemplateInvalid("Decision");
        }
        Proposal = p with
        {
            DecidedBy = checker,
            DecidedAt = now,
            RejectionReason = decision == "REJECT" ? reason!.Trim() : null,
            Revision = UuidV7.NewGuid(),
        };
    }

    public void BindChecklist(ReviewChecklist checklist)
    {
        if (
            Status != TemplateVersionStatus.Published
            || Proposal is not { RequiresChecklist: true, ChecklistId: null } p
            || checklist.DocumentType != Template.Code
            || checklist.TaxYear != TaxYear
            || checklist.Status != TemplateVersionStatus.Published
            || p.Items?.SequenceEqual(checklist.Items) != true
        )
        {
            throw WorkflowErrors.ChecklistChanged();
        }
        Proposal = p with { ChecklistId = checklist.Id };
    }

    private static int ValidTaxYear(int? year) =>
        year is >= MinTaxYear and <= MaxTaxYear
            ? year.Value
            : throw WorkflowErrors.TemplateTaxYearInvalid();
}
