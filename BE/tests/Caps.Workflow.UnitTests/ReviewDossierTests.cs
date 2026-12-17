using Caps.Common.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.UnitTests;

public sealed class ReviewDossierTests
{
    private static readonly DossierFile File = new(Guid.NewGuid(), Guid.NewGuid(), "a.pdf", "hash");

    [Theory]
    [InlineData(ChecklistLevel.Required, DossierStatus.Attached, 1, true)]
    [InlineData(ChecklistLevel.Required, DossierStatus.Attached, 0, false)]
    [InlineData(ChecklistLevel.Required, DossierStatus.NotApplicable, 0, false)]
    [InlineData(ChecklistLevel.RequiredIfApplicable, DossierStatus.NotApplicable, 0, true)]
    [InlineData(ChecklistLevel.RequiredIfApplicable, DossierStatus.NotApplicable, 1, false)]
    [InlineData(ChecklistLevel.RequiredIfApplicable, "OTHER", 0, false)]
    public void Each_level_accepts_only_its_answers(
        string level,
        string status,
        int files,
        bool accepted
    )
    {
        var answers = new[]
        {
            new DossierAnswer("LEDGER", status, Enumerable.Repeat(File, files).ToArray()),
        };
        if (accepted)
        {
            Assert.Equal(
                status,
                ReviewDossier.Build(Checklist(level), answers).Rows.Single().Status
            );
        }
        else
        {
            Assert.Equal(
                "DOSSIER_INVALID",
                Errors.CodeOf(() => ReviewDossier.Build(Checklist(level), answers))
            );
        }
    }

    [Fact]
    public void A_row_without_an_answer_is_refused() =>
        Assert.Throws<AppException>(() =>
            ReviewDossier.Build(Checklist(ChecklistLevel.RequiredIfApplicable), [])
        );

    [Fact]
    public void An_answer_for_an_unknown_row_is_refused() =>
        Assert.Throws<AppException>(() =>
            ReviewDossier.Build(
                Checklist(ChecklistLevel.RequiredIfApplicable),
                [new("OTHER", DossierStatus.NotApplicable, [])]
            )
        );

    private static ReviewChecklist Checklist(string level) =>
        ReviewChecklist.SaveDraft(
            null,
            "03/TNDN",
            2026,
            [new("LEDGER", "Ledger", level, "purpose", "basis")],
            Guid.NewGuid(),
            DateTimeOffset.UnixEpoch
        );
}
