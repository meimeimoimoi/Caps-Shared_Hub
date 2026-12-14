using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.UnitTests;

public sealed class ReviewChecklistTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 14, 1, 0, 0, TimeSpan.Zero);
    private static readonly Guid Admin = Guid.NewGuid();

    private static ChecklistItem Row(string code, string level = ChecklistLevel.Required) =>
        new(code, "Ledger", level, "Compare with the return", "Team proposal");

    private static ReviewChecklist Save(ReviewChecklist? latest, params ChecklistItem[] items) =>
        ReviewChecklist.SaveDraft(
            latest,
            ReviewDocumentType.CitFinalization,
            2026,
            items,
            Admin,
            Now
        );

    [Fact]
    public void Saving_again_overwrites_the_draft_until_it_is_published()
    {
        var v1 = Save(null, Row("LEDGER"));
        Assert.Same(v1, Save(v1, Row("LEDGER"), Row("RETURN")));
        Assert.Equal(2, v1.Items.Count);
        v1.Publish(null, Admin, Now);

        var v2 = Save(v1, Row("LEDGER"));
        v2.Publish(v1, Admin, Now);

        Assert.Equal(2, v2.VersionNo);
        Assert.Equal(TemplateVersionStatus.Published, v2.Status);
        Assert.Equal(TemplateVersionStatus.Deprecated, v1.Status);
        Assert.Equal(2, v1.Items.Count);
        Assert.Equal("CHECKLIST_NO_DRAFT", Errors.CodeOf(() => v1.Publish(v2, Admin, Now)));
    }

    [Fact]
    public void A_checklist_without_a_required_row_cannot_be_published()
    {
        var draft = Save(null, Row("LEDGER", ChecklistLevel.RequiredIfApplicable));

        Assert.Equal("CHECKLIST_INVALID", Errors.CodeOf(() => draft.Publish(null, Admin, Now)));
        Assert.Equal(TemplateVersionStatus.Draft, draft.Status);
    }

    [Theory]
    [InlineData("VAT_RETURN", 2026)]
    [InlineData(null, 2026)]
    [InlineData(ReviewDocumentType.CitFinalization, 2024)]
    public void The_type_and_tax_year_must_be_supported(string? type, int year) =>
        Assert.Equal(
            "CHECKLIST_INVALID",
            Errors.CodeOf(() =>
                ReviewChecklist.SaveDraft(null, type, year, [Row("LEDGER")], Admin, Now)
            )
        );

    public static TheoryData<ChecklistItem[]> BadRows() =>
        [
            [],
            [null!],
            [Row("LEDGER"), Row("LEDGER")],
            [Row("sổ cái")],
            [Row(null!)],
            [Row("LEDGER", "OPTIONAL")],
            [Row("LEDGER") with { Name = " " }],
            [Row("LEDGER") with { Purpose = null! }],
            [Row("LEDGER") with { Basis = "" }],
            [Row("LEDGER") with { Source = new string('a', 501) }],
            Enumerable
                .Range(0, ReviewChecklist.MaxItems + 1)
                .Select(i => Row($"ROW_{i}"))
                .ToArray(),
        ];

    [Theory, MemberData(nameof(BadRows))]
    public void Bad_rows_are_refused(ChecklistItem[] items) =>
        Assert.Equal("CHECKLIST_INVALID", Errors.CodeOf(() => Save(null, items)));
}
