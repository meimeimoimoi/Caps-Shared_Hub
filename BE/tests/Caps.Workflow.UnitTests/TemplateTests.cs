using System.IO.Compression;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.UnitTests;

public sealed class TemplateTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 22, 1, 0, 0, TimeSpan.Zero);
    private static readonly Guid Admin = Guid.NewGuid();
    private const string Fields = """[{"id":"taxYear","label":"Tax year","type":"year"}]""";

    private static Template NewTemplate() =>
        Template.Create(" 03/TNDN ", " Tax return ", "  ", Now);

    [Fact]
    public void A_new_template_starts_at_draft_version_1()
    {
        var template = NewTemplate();

        var version = TemplateVersion.SaveDraft(template, null, Fields, Admin, Now, 2026);

        Assert.Equal("03/TNDN", template.Code);
        Assert.Equal("Tax return", template.Name);
        Assert.Null(template.Description);
        Assert.Equal(1, version.VersionNo);
        Assert.Equal(TemplateVersionStatus.Draft, version.Status);
        Assert.Equal(template.Id, version.TemplateId);
    }

    [Fact]
    public void Saving_again_overwrites_the_open_draft()
    {
        var template = NewTemplate();
        var draft = TemplateVersion.SaveDraft(template, null, Fields, Admin, Now, 2026);
        const string changed = """[{"id":"revenue","type":"money"}]""";

        var saved = TemplateVersion.SaveDraft(template, draft, changed, Admin, Now);

        Assert.Same(draft, saved);
        Assert.Equal(1, saved.VersionNo);
        Assert.Equal(changed, saved.FieldSchema);
    }

    [Fact]
    public void Publishing_a_draft_deprecates_the_previous_version_and_locks_it()
    {
        var template = NewTemplate();
        var v1 = TemplateVersion.SaveDraft(template, null, Fields, Admin, Now, 2026);
        v1.Publish(null);

        var v2 = TemplateVersion.SaveDraft(template, v1, Fields, Admin, Now);
        v2.Publish(v1);

        Assert.Equal(2, v2.VersionNo);
        Assert.Equal(TemplateVersionStatus.Published, v2.Status);
        Assert.Equal(TemplateVersionStatus.Deprecated, v1.Status);
        Assert.Equal("TEMPLATE_NO_DRAFT", Errors.CodeOf(() => v2.Publish(v2)));
        Assert.Equal(TemplateVersionStatus.Published, v2.Status);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("not json")]
    [InlineData("{}")]
    [InlineData("[]")]
    [InlineData("[1, 2]")]
    public void The_schema_must_be_a_non_empty_array_of_fields(string? schema) =>
        Assert.Equal(
            "FIELD_SCHEMA_INVALID",
            Errors.CodeOf(() =>
                TemplateVersion.SaveDraft(NewTemplate(), null, schema, Admin, Now, 2026)
            )
        );

    [Theory]
    [InlineData(null)]
    [InlineData(1999)]
    [InlineData(2101)]
    public void The_first_version_needs_a_valid_tax_year(int? taxYear) =>
        Assert.Equal(
            "TEMPLATE_TAX_YEAR_INVALID",
            Errors.CodeOf(() =>
                TemplateVersion.SaveDraft(NewTemplate(), null, Fields, Admin, Now, taxYear)
            )
        );

    [Fact]
    public void The_next_version_keeps_the_tax_year_unless_a_new_one_is_given()
    {
        var template = NewTemplate();
        var v1 = TemplateVersion.SaveDraft(template, null, Fields, Admin, Now, 2026);
        v1.Publish(null);

        var v2 = TemplateVersion.SaveDraft(template, v1, Fields, Admin, Now);
        Assert.Equal(2026, v2.TaxYear);

        var moved = TemplateVersion.SaveDraft(template, v2, Fields, Admin, Now, 2027);
        Assert.Same(v2, moved);
        Assert.Equal(2027, moved.TaxYear);
        Assert.Equal(2026, v1.TaxYear);
        Assert.Equal((new DateOnly(2027, 1, 1), new DateOnly(2027, 12, 31)), moved.TaxPeriod());
    }

    [Theory]
    [InlineData(null, "Name")]
    [InlineData(" ", "Name")]
    [InlineData("CODE", null)]
    [InlineData("CODE", "")]
    public void Code_and_name_are_required(string? code, string? name) =>
        Assert.Equal(
            "TEMPLATE_INVALID",
            Errors.CodeOf(() => Template.Create(code, name, null, Now))
        );

    [Fact]
    public void A_reviewer_needs_one_of_the_template_fields()
    {
        var template = NewTemplate();
        Assert.False(template.IsOpenForReview);

        template.SetExpertFields([
            " corporate_income_tax ",
            "TAX_FINALIZATION",
            "TAX_FINALIZATION",
        ]);
        Assert.True(template.IsOpenForReview);

        Assert.Equal(["CORPORATE_INCOME_TAX", "TAX_FINALIZATION"], template.ExpertFields);
        Assert.True(template.CanBeReviewedBy(["TAX_FINALIZATION", "AUDIT"]));
        Assert.True(template.CanBeReviewedBy(["CORPORATE_INCOME_TAX"]));
        Assert.False(template.CanBeReviewedBy(["AUDIT"]));
    }

    [Fact]
    public void An_unknown_expert_field_is_refused() =>
        Assert.Equal(
            "TEMPLATE_INVALID",
            Errors.CodeOf(() => NewTemplate().SetExpertFields(["PERSONAL_INCOME_TAX"]))
        );

    [Fact]
    public void A_draft_takes_a_word_file_under_a_new_key_each_time()
    {
        var draft = TemplateVersion.SaveDraft(NewTemplate(), null, Fields, Admin, Now, 2026);

        var none = draft.AttachFile(Docx());
        var first = draft.FileKey;
        var replaced = draft.AttachFile(Docx());

        Assert.Null(none);
        Assert.StartsWith($"templates/{draft.TemplateId}/{draft.Id}/", first);
        Assert.Equal(first, replaced);
        Assert.NotEqual(first, draft.FileKey);
    }

    [Fact]
    public void Only_a_draft_takes_a_file_and_only_a_word_one()
    {
        var draft = TemplateVersion.SaveDraft(NewTemplate(), null, Fields, Admin, Now, 2026);

        Assert.Equal(
            "TEMPLATE_FILE_INVALID",
            Errors.CodeOf(() => draft.AttachFile([.. "%PDF-1.7 test"u8]))
        );
        draft.Publish(null);
        var released = draft.FileKey;
        Assert.Equal("TEMPLATE_NO_DRAFT", Errors.CodeOf(() => draft.AttachFile(Docx())));
        Assert.Equal(released, draft.FileKey);
    }

    [Fact]
    public void A_version_without_a_word_layout_cannot_be_sent_for_approval()
    {
        var draft = TemplateVersion.SaveDraft(NewTemplate(), null, Fields, Admin, Now, 2026);
        draft.Configure("Tax return", null, ["AUDIT"], false, null, Admin, Now);

        Assert.Equal(
            "TEMPLATE_FILE_NOT_FOUND",
            Errors.CodeOf(() => draft.Submit(Admin, draft.Revision, Now))
        );
        draft.AttachFile(Docx());
        draft.Submit(Admin, draft.Revision, Now);
        Assert.Equal(TemplateVersionStatus.PendingApproval, draft.Status);
    }

    [Fact]
    public void Only_the_current_submission_can_be_approved_by_a_different_user()
    {
        var template = NewTemplate();
        var first = TemplateVersion.SaveDraft(template, null, Fields, Admin, Now, 2026);
        first.Publish(null);
        var draft = TemplateVersion.SaveDraft(template, first, Fields, Admin, Now);
        draft.AttachFile(Docx());
        var checker = Guid.NewGuid();
        draft.Configure("Update", null, ["AUDIT"], null, null, Admin, Now);
        Assert.Equal(
            "TEMPLATE_INVALID",
            Errors.CodeOf(() => draft.Submit(Admin, draft.Revision, Now))
        );
        draft.Configure("Update", null, ["AUDIT"], false, null, Admin, Now);
        var revision = draft.Revision;
        draft.Submit(Admin, revision, Now);
        var submitted = draft.Revision;
        Assert.Equal("TEMPLATE_CHANGED", Errors.CodeOf(() => draft.Submit(Admin, revision, Now)));
        Assert.Equal(
            "TEMPLATE_CHANGED",
            Errors.CodeOf(() => TemplateVersion.SaveDraft(template, draft, Fields, Admin, Now))
        );
        Assert.Equal(
            "TEMPLATE_SELF_APPROVAL",
            Errors.CodeOf(() => draft.Decide(Admin, submitted, "APPROVE", null, first, Now))
        );
        Assert.Equal(
            "TEMPLATE_INVALID",
            Errors.CodeOf(() => draft.Decide(checker, submitted, "REJECT", "   ", first, Now))
        );
        Assert.Equal("Tax return", template.Name);
        draft.Decide(checker, submitted, "REJECT", "  Fix year  ", first, Now);
        Assert.Equal("Fix year", draft.Proposal!.RejectionReason);
        Assert.Equal(checker, draft.Proposal.DecidedBy);
        Assert.Equal(TemplateVersionStatus.Published, first.Status);
        Assert.DoesNotContain("AUDIT", template.ExpertFields);
        var revised = TemplateVersion.SaveDraft(template, draft, Fields, Admin, Now, 2027);
        revised.Configure("Update", null, ["AUDIT"], false, null, Admin, Now);
        revised.Submit(Admin, revised.Revision, Now);
        Assert.Equal(
            "TEMPLATE_CHANGED",
            Errors.CodeOf(() => revised.Decide(checker, submitted, "APPROVE", null, first, Now))
        );
        var pending = revised.Revision;
        revised.Decide(checker, pending, "APPROVE", null, first, Now);
        Assert.Equal(TemplateVersionStatus.Deprecated, first.Status);
        Assert.Equal("Update", template.Name);
        Assert.Equal("AUDIT", Assert.Single(template.ExpertFields));
        Assert.Equal(
            "TEMPLATE_CHANGED",
            Errors.CodeOf(() => revised.Decide(checker, pending, "APPROVE", null, first, Now))
        );
    }

    internal static byte[] Docx()
    {
        using var buffer = new MemoryStream();
        using (var zip = new ZipArchive(buffer, ZipArchiveMode.Create, leaveOpen: true))
        {
            using var writer = new StreamWriter(zip.CreateEntry("word/document.xml").Open());
            writer.Write("<xml/>");
        }
        return buffer.ToArray();
    }
}

internal static class TemplateFixtures
{
    public static void Publish(
        this TemplateVersion version,
        TemplateVersion? current,
        ReviewChecklist? checklist = null
    )
    {
        // Every released version has a Word layout
        if (version.FileKey == null)
            version.AttachFile(TemplateTests.Docx());
        var t = version.Template;
        var fields = t.ExpertFields.Length > 0 ? t.ExpertFields : ["CORPORATE_INCOME_TAX"];
        version.Configure(
            t.Name,
            t.Description,
            fields,
            checklist != null,
            checklist?.Items.ToArray(),
            version.CreatedBy,
            version.CreatedAt
        );
        version.Submit(version.CreatedBy, version.Revision, version.CreatedAt);
        version.Decide(
            Guid.NewGuid(),
            version.Revision,
            "APPROVE",
            null,
            current,
            version.CreatedAt
        );
        if (checklist != null)
            version.BindChecklist(checklist);
    }
}
