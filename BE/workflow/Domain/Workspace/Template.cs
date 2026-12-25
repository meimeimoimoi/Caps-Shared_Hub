using Caps.Common.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Domain.Workspace;

/// <summary>A document template, versioned so old documents keep the fields they were made with.</summary>
public sealed class Template
{
    /// <summary>Same codes as the expert service's ApplicationRules.FieldCodes.</summary>
    public static readonly string[] KnownExpertFields =
    [
        "CORPORATE_INCOME_TAX",
        "TAX_FINALIZATION",
        "CORPORATE_ACCOUNTING",
        "FINANCIAL_REPORTING",
        "AUDIT",
        "TAX_ADVISORY",
    ];

    private Template() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public string Code { get; private set; } = default!;
    public string Name { get; private set; } = default!;
    public string? Description { get; private set; }
    public bool IsActive { get; private set; } = true;
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Expert field codes a reviewer of this template must hold; empty means not open to clients yet.</summary>
    public string[] ExpertFields { get; private set; } = [];

    /// <summary>A document type opens to clients once its approved fields are applied.</summary>
    public bool IsOpenForReview => ExpertFields.Length > 0;

    public ICollection<TemplateVersion> Versions { get; } = [];

    /// <summary>Starts a new template; its fields come with its first version.</summary>
    public static Template Create(
        string? code,
        string? name,
        string? description,
        DateTimeOffset now
    )
    {
        var template = new Template { Code = Required(code, "Code"), CreatedAt = now };
        template.Describe(name, description);
        return template;
    }

    /// <summary>Sets the name and description users see when picking a template.</summary>
    public void Describe(string? name, string? description)
    {
        Name = Required(name, "Name");
        Description = string.IsNullOrWhiteSpace(description) ? null : description.Trim();
    }

    /// <summary>Shows or hides the template when users pick one; documents already drafted from it are unaffected.</summary>
    public void SetActive(bool active) => IsActive = active;

    /// <summary>Sets the fields a reviewer must hold; codes are trimmed, upper-cased and deduplicated.</summary>
    public void SetExpertFields(IEnumerable<string>? fields) =>
        ExpertFields = NormalizeFields(fields);

    internal static string[] NormalizeFields(IEnumerable<string>? fields)
    {
        var codes = (fields ?? [])
            .Select(x => (x ?? "").Trim().ToUpperInvariant())
            .Distinct()
            .ToArray();
        return codes.All(KnownExpertFields.Contains)
            ? codes
            : throw WorkflowErrors.TemplateInvalid("ExpertFields");
    }

    /// <summary>True when the expert holds at least one field this template belongs to.</summary>
    public bool CanBeReviewedBy(IReadOnlyCollection<string> expertFields) =>
        ExpertFields.Any(expertFields.Contains);

    /// <summary>
    /// The newest version a system admin approved for the tax year: a booking of that year follows its paper choice.
    /// A deprecated one counts, so approving next year's form never closes this year. Needs <see cref="Versions"/>.
    /// </summary>
    public TemplateVersion? ReleasedFor(int taxYear) =>
        Versions
            .Where(x =>
                x.TaxYear == taxYear
                && x.Status is TemplateVersionStatus.Published or TemplateVersionStatus.Deprecated
                && x.Proposal?.RequiresChecklist != null
            )
            .MaxBy(x => x.VersionNo);

    /// <summary>Whether a booking of the year says first filing or Nth supplement; versions older than the choice ask.</summary>
    public bool AsksFiling(int taxYear) => ReleasedFor(taxYear)?.Proposal?.AsksFiling != false;

    /// <summary>
    /// Tax years a review can be booked for, newest first: an approved version with its Word layout exists for the
    /// year (the client's file is checked against it), and the list of papers it asks for is still published.
    /// One approved without papers asks for the document only. A paused template has none: no new booking,
    /// whatever file the client brings.
    /// </summary>
    public int[] OpenTaxYears(IEnumerable<ReviewChecklist> published)
    {
        if (!IsActive)
        {
            return [];
        }
        var listed = published.Where(x => x.DocumentType == Code).Select(x => x.Id).ToHashSet();
        return Versions
            .Select(x => x.TaxYear)
            .Distinct()
            .Where(year =>
                ReleasedFor(year) is { FileKey: not null, Proposal: { } p }
                && (
                    p.RequiresChecklist == false || (p.ChecklistId is { } id && listed.Contains(id))
                )
            )
            .OrderDescending()
            .ToArray();
    }

    private static string Required(string? value, string field) =>
        string.IsNullOrWhiteSpace(value)
            ? throw WorkflowErrors.TemplateInvalid(field)
            : value.Trim();
}
