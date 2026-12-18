namespace Caps.Workflow.Domain.Review;

/// <summary>What the client says about one checklist row.</summary>
public static class DossierStatus
{
    public const string Attached = "ATTACHED";

    /// <summary>Sent without a file; a REQUIRED row does not accept this.</summary>
    public const string NotApplicable = "NOT_APPLICABLE";
}

/// <summary>An uploaded file, with the hash it had when the client booked.</summary>
public sealed record DossierFile(
    Guid DocumentId,
    Guid VersionId,
    string FileName,
    string ContentHash
);

/// <summary>The client's answer to one checklist row.</summary>
public sealed record DossierAnswer(string Code, string Status, IReadOnlyList<DossierFile> Files);

/// <summary>One checklist row as the client saw it, with the answer.</summary>
public sealed record DossierRow(
    string Code,
    string Name,
    string Level,
    string Status,
    IReadOnlyList<DossierFile> Files
);

/// <summary>The supporting documents of a booking, frozen when the client sends the request.</summary>
public sealed record ReviewDossier(
    Guid ChecklistId,
    string DocumentType,
    int TaxYear,
    IReadOnlyList<DossierRow> Rows
)
{
    public const int MaxFiles = 30;

    /// <summary>Matches the answers with the published checklist; every row needs exactly one answer.</summary>
    public static ReviewDossier Build(
        ReviewChecklist checklist,
        IReadOnlyList<DossierAnswer>? answers
    )
    {
        answers ??= [];
        if (
            answers.Count != checklist.Items.Count
            || answers.DistinctBy(x => x.Code).Count() != answers.Count
        )
        {
            throw WorkflowErrors.DossierInvalid("every checklist row needs one answer");
        }
        if (answers.Sum(x => x.Files.Count) > MaxFiles)
        {
            throw WorkflowErrors.DossierInvalid($"at most {MaxFiles} files");
        }
        var rows = checklist.Items.Select(item =>
        {
            var answer =
                answers.FirstOrDefault(x => x.Code == item.Code)
                ?? throw WorkflowErrors.DossierInvalid($"row {item.Code} has no answer");
            if (!Accepts(item.Level, answer))
            {
                throw WorkflowErrors.DossierInvalid(
                    $"row {item.Code} does not accept {answer.Status} with {answer.Files.Count} files"
                );
            }
            return new DossierRow(item.Code, item.Name, item.Level, answer.Status, answer.Files);
        });
        return new(checklist.Id, checklist.DocumentType, checklist.TaxYear, rows.ToArray());
    }

    private static bool Accepts(string level, DossierAnswer answer) =>
        answer.Status switch
        {
            DossierStatus.Attached => answer.Files.Count > 0,
            DossierStatus.NotApplicable => answer.Files.Count == 0
                && level != ChecklistLevel.Required,
            _ => false,
        };
}
