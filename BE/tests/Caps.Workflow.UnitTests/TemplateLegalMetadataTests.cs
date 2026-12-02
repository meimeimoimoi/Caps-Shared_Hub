using System.Text.Json;
using Caps.Common.Domain;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.UnitTests;

public sealed class TemplateLegalMetadataTests
{
    private static readonly IReadOnlyList<TemplateField> Fields = TemplateFields.Parse(
        """
        [
          {"id":"c1","type":"money"},
          {"id":"c3a","type":"money"},
          {"id":"lien_ket","type":"select","options":["Có","Không"]}
        ]
        """
    );

    private const string Metadata = """
        {
          "purpose": "Tờ khai quyết toán thuế TNDN năm.",
          "topics": ["quyết toán thuế TNDN", "chi phí được trừ"],
          "anchorDocuments": ["80/2021/TT-BTC"],
          "expertReviewTriggers": [
            {"when": "c3a > 0", "message": "Có chuyển lỗ."},
            {"when": "lien_ket == 'Có'", "message": "Có giao dịch liên kết."},
            {"when": "c1 - c3a < 0", "message": "Lỗ lớn hơn thu nhập."}
          ]
        }
        """;

    private static JsonElement Input(string json) => JsonDocument.Parse(json).RootElement;

    [Fact]
    public void Valid_metadata_is_kept_and_read_back()
    {
        var stored = TemplateLegalMetadata.Normalize(Metadata, Fields);
        var context = TemplateLegalMetadata.Read(stored);
        Assert.Equal("Tờ khai quyết toán thuế TNDN năm.", context.Purpose);
        Assert.Equal(["quyết toán thuế TNDN", "chi phí được trừ"], context.Topics);
        Assert.Equal(["80/2021/TT-BTC"], context.AnchorDocuments);
        Assert.Equal(3, context.ExpertReviewTriggers.Count);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("  ")]
    public void No_metadata_is_stored_as_an_empty_object(string? json) =>
        Assert.Equal("{}", TemplateLegalMetadata.Normalize(json, Fields));

    [Theory]
    [InlineData(
        """{"c3a":"5","lien_ket":"Có","c1":"1"}""",
        new[] { "Có chuyển lỗ.", "Có giao dịch liên kết.", "Lỗ lớn hơn thu nhập." }
    )]
    [InlineData("""{"c3a":"0","lien_ket":"Không","c1":"10"}""", new string[0])]
    [InlineData("""{}""", new string[0])]
    public void Triggers_fire_on_the_input_that_meets_them(string input, string[] expected)
    {
        var context = TemplateLegalMetadata.Read(Metadata);
        Assert.Equal(expected, TemplateLegalMetadata.FiredTriggers(context, Input(input)));
    }

    [Theory]
    [InlineData("[]")]
    [InlineData("""{"extra":1}""")]
    [InlineData("""{"purpose":5}""")]
    [InlineData("""{"topics":"thuế"}""")]
    [InlineData("""{"topics":[""]}""")]
    [InlineData("""{"anchorDocuments":[1]}""")]
    [InlineData("""{"expertReviewTriggers":[{"when":"c3a","message":"x"}]}""")]
    [InlineData("""{"expertReviewTriggers":[{"when":"zz > 0","message":"x"}]}""")]
    [InlineData("""{"expertReviewTriggers":[{"when":"c3a > 0"}]}""")]
    [InlineData("""{"expertReviewTriggers":[{"when":"c1 + c3a == 'Có'","message":"x"}]}""")]
    [InlineData("""{"expertReviewTriggers":[{"when":"lien_ket > 'Có'","message":"x"}]}""")]
    public void Metadata_breaking_a_rule_is_rejected(string json)
    {
        var error = Assert.Throws<AppException>(() =>
            TemplateLegalMetadata.Normalize(json, Fields)
        );
        Assert.Equal("LEGAL_METADATA_INVALID", error.Code);
    }

    [Fact]
    public void A_new_version_keeps_the_metadata_and_rechecks_it_against_its_fields()
    {
        var now = DateTimeOffset.UnixEpoch;
        var template = Template.Create("CIT", "CIT", null, now);
        var v1 = TemplateVersion.SaveDraft(
            template,
            null,
            """[{"id":"c3a","type":"money"}]""",
            Guid.NewGuid(),
            now,
            2026,
            """{"expertReviewTriggers":[{"when":"c3a > 0","message":"Có chuyển lỗ."}]}"""
        );
        v1.Publish(null);

        var v2 = TemplateVersion.SaveDraft(
            template,
            v1,
            """[{"id":"c3a"},{"id":"c1"}]""",
            Guid.NewGuid(),
            now
        );
        Assert.Equal(v1.LegalMetadata, v2.LegalMetadata);

        var error = Assert.Throws<AppException>(() =>
            TemplateVersion.SaveDraft(template, v1, """[{"id":"c1"}]""", Guid.NewGuid(), now)
        );
        Assert.Equal("LEGAL_METADATA_INVALID", error.Code);
    }
}
