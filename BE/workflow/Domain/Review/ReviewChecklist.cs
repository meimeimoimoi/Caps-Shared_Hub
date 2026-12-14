using System.Text.RegularExpressions;
using Caps.Common.Domain;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Domain.Review;

/// <summary>The document types a client can book a review for.</summary>
public static class ReviewDocumentType
{
    public const string CitFinalization = "CIT_FINALIZATION";
    public const string ExplanationLetter = "EXPLANATION_LETTER";

    public static readonly string[] All = [CitFinalization, ExplanationLetter];
}

/// <summary>How strongly a checklist row is asked for.</summary>
public static class ChecklistLevel
{
    /// <summary>The client must attach a file.</summary>
    public const string Required = "REQUIRED";

    /// <summary>The client attaches a file or declares that it does not apply to the business.</summary>
    public const string RequiredIfApplicable = "REQUIRED_IF_APPLICABLE";

    /// <summary>The client may leave it out, at the risk of a CANNOT_VERIFY result.</summary>
    public const string Recommended = "RECOMMENDED";

    public static readonly string[] All = [Required, RequiredIfApplicable, Recommended];
}

/// <summary>One document the client is asked for.</summary>
/// <param name="Code">Stable key (A-Z, 0-9, _) that dossiers and review criteria refer to.</param>
/// <param name="Level">A <see cref="ChecklistLevel"/> value.</param>
/// <param name="Purpose">What the expert checks with this document; a row nobody can explain does not belong here.</param>
/// <param name="Basis">The legal basis, or a note that it is the platform's own proposal.</param>
/// <param name="Source">Where the client gets the document.</param>
public sealed record ChecklistItem(
    string Code,
    string Name,
    string Level,
    string Purpose,
    string Basis,
    string? Source = null
);

/// <summary>
/// One version of the documents asked for a document type and tax year. Drafts can still change, published
/// ones cannot, so a dossier can always point at the exact list its client saw.
/// </summary>
public sealed partial class ReviewChecklist
{
    /// <summary>The first tax year under the CIT law 67/2025.</summary>
    public const int MinTaxYear = 2025;
    public const int MaxTaxYear = 2100;

    /// <summary>Matches the number of files a dossier can hold.</summary>
    public const int MaxItems = 30;

    private ReviewChecklist() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public string DocumentType { get; private set; } = default!;
    public int TaxYear { get; private set; }
    public int VersionNo { get; private set; }
    public string Status { get; private set; } = TemplateVersionStatus.Draft;
    public IReadOnlyList<ChecklistItem> Items { get; private set; } = [];
    public Guid UpdatedBy { get; private set; }
    public DateTimeOffset UpdatedAt { get; private set; }
    public Guid? PublishedBy { get; private set; }
    public DateTimeOffset? PublishedAt { get; private set; }

    /// <summary>
    /// Saves an admin's rows: rewrites <paramref name="latest"/> while it is a draft, otherwise starts the next
    /// version as a draft, so published versions never change.
    /// </summary>
    /// <param name="latest">The newest version of the same document type and tax year, if any.</param>
    public static ReviewChecklist SaveDraft(
        ReviewChecklist? latest,
        string? documentType,
        int taxYear,
        IReadOnlyList<ChecklistItem>? items,
        Guid savedBy,
        DateTimeOffset now
    )
    {
        if (!ReviewDocumentType.All.Contains(documentType))
            throw WorkflowErrors.ChecklistInvalid("unknown document type");
        if (taxYear is < MinTaxYear or > MaxTaxYear)
            throw WorkflowErrors.ChecklistInvalid($"tax year must be {MinTaxYear}-{MaxTaxYear}");
        var rows = ValidItems(items);

        var draft = latest is { Status: TemplateVersionStatus.Draft }
            ? latest
            : new ReviewChecklist
            {
                DocumentType = documentType!,
                TaxYear = taxYear,
                VersionNo = (latest?.VersionNo ?? 0) + 1,
            };
        draft.Items = rows;
        draft.UpdatedBy = savedBy;
        draft.UpdatedAt = now;
        return draft;
    }

    /// <summary>
    /// Makes this draft the list clients fill in and retires <paramref name="current"/>. At least one row must be
    /// REQUIRED, otherwise an empty dossier could be sent.
    /// </summary>
    public void Publish(ReviewChecklist? current, Guid publishedBy, DateTimeOffset now)
    {
        if (Status != TemplateVersionStatus.Draft)
            throw WorkflowErrors.ChecklistNoDraft();
        if (Items.All(x => x.Level != ChecklistLevel.Required))
            throw WorkflowErrors.ChecklistInvalid("at least one row must be REQUIRED");
        if (current != null)
            current.Status = TemplateVersionStatus.Deprecated;
        Status = TemplateVersionStatus.Published;
        PublishedBy = publishedBy;
        PublishedAt = now;
    }

    private static ChecklistItem[] ValidItems(IReadOnlyList<ChecklistItem>? items)
    {
        if (items is not { Count: > 0 and <= MaxItems } || items.Any(x => x == null))
            throw WorkflowErrors.ChecklistInvalid($"it needs 1 to {MaxItems} rows");
        foreach (var item in items)
        {
            if (!CodePattern().IsMatch(item.Code ?? ""))
                throw WorkflowErrors.ChecklistInvalid($"row code '{item.Code}' is not valid");
            if (!ChecklistLevel.All.Contains(item.Level))
                throw WorkflowErrors.ChecklistInvalid($"row {item.Code} has an unknown level");
        }
        if (items.DistinctBy(x => x.Code).Count() != items.Count)
            throw WorkflowErrors.ChecklistInvalid("row codes must be unique");
        return items
            .Select(x =>
                x with
                {
                    Name = Text(x.Name, 200, x.Code, "name"),
                    Purpose = Text(x.Purpose, 500, x.Code, "purpose"),
                    Basis = Text(x.Basis, 500, x.Code, "basis"),
                    Source = string.IsNullOrWhiteSpace(x.Source)
                        ? null
                        : Text(x.Source, 500, x.Code, "source"),
                }
            )
            .ToArray();
    }

    private static string Text(string? value, int max, string code, string field)
    {
        var text = value?.Trim() ?? "";
        return text.Length > 0 && text.Length <= max
            ? text
            : throw WorkflowErrors.ChecklistInvalid(
                $"row {code} needs a {field} of at most {max} characters"
            );
    }

    [GeneratedRegex(@"^[A-Z][A-Z0-9_]{1,63}\z")]
    private static partial Regex CodePattern();
}
