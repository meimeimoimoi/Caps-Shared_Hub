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

    /// <summary>A document type opens to clients once a system administrator names the fields its reviewer needs.</summary>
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
    public void SetExpertFields(IEnumerable<string>? fields)
    {
        var codes = (fields ?? [])
            .Select(x => (x ?? "").Trim().ToUpperInvariant())
            .Distinct()
            .ToArray();
        ExpertFields = codes.All(KnownExpertFields.Contains)
            ? codes
            : throw WorkflowErrors.TemplateInvalid("ExpertFields");
    }

    /// <summary>True when the expert holds at least one field this template belongs to.</summary>
    public bool CanBeReviewedBy(IReadOnlyCollection<string> expertFields) =>
        ExpertFields.Any(expertFields.Contains);

    /// <summary>
    /// Tax years a review can be booked for, newest first: a version of the form was published for the year, and so was
    /// its list of papers. A template that never had a list asks for the document only. Needs <see cref="Versions"/>.
    /// </summary>
    public int[] OpenTaxYears(IEnumerable<ReviewChecklist> published)
    {
        var listed = published
            .Where(x => x.DocumentType == Code)
            .Select(x => x.TaxYear)
            .ToHashSet();
        return Versions
            // A deprecated version was published once, so its year stays open
            .Where(x => x.Status != TemplateVersionStatus.Draft)
            .Select(x => x.TaxYear)
            .Distinct()
            .Where(x => listed.Count == 0 || listed.Contains(x))
            .OrderDescending()
            .ToArray();
    }

    private static string Required(string? value, string field) =>
        string.IsNullOrWhiteSpace(value)
            ? throw WorkflowErrors.TemplateInvalid(field)
            : value.Trim();
}
