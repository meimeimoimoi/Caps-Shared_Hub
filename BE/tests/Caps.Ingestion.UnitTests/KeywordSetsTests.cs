using Caps.Common.Domain;
using Caps.Ingestion.Features.CrawlKeywords;

namespace Caps.Ingestion.UnitTests;

public sealed class KeywordSetsTests
{
    private static KeywordGroup Group(string name, bool enabled = true, params string[] terms) =>
        new(name, enabled, terms, [], [], []);

    [Fact]
    public void Default_set_is_embedded_and_crawlable()
    {
        var set = KeywordSets.Normalize(KeywordSets.Default);

        Assert.Contains("core", set.Groups.Select(g => g.Name));
        Assert.True(KeywordSets.SearchCount(set) > 20);
    }

    [Fact]
    public void Values_are_trimmed_without_blanks_or_repeats()
    {
        var set = KeywordSets.Normalize(
            new KeywordSet(
                [" Thông tư ", "thông tư", ""],
                [Group(" Core ", true, "thuế TNDN", " thuế tndn ", " ")],
                ["80/2021/TT-BTC", " "]
            )
        );

        Assert.Equal(["Thông tư"], set.DocTypes);
        Assert.Equal("core", set.Groups[0].Name);
        Assert.Equal(["thuế TNDN"], set.Groups[0].Terms);
        Assert.Equal(2, KeywordSets.SearchCount(set));
    }

    [Theory]
    [InlineData("seeds")]
    [InlineData("doc_types")]
    [InlineData("nhóm 1")]
    [InlineData("")]
    public void Invalid_group_name_is_rejected(string name) =>
        Assert.Equal(
            "INVALID_KEYWORD_SET",
            Assert
                .Throws<AppException>(() =>
                    KeywordSets.Normalize(new KeywordSet(["Luật"], [Group(name, true, "x")], []))
                )
                .Code
        );

    [Fact]
    public void Repeated_group_name_is_rejected() =>
        Assert.Throws<AppException>(() =>
            KeywordSets.Normalize(
                new KeywordSet(["Luật"], [Group("core", true, "a"), Group("CORE", true, "b")], [])
            )
        );

    [Fact]
    public void Set_without_any_enabled_term_or_seed_is_rejected() =>
        Assert.Throws<AppException>(() =>
            KeywordSets.Normalize(new KeywordSet(["Luật"], [Group("core", false, "a")], []))
        );

    [Fact]
    public void Set_without_default_doc_type_is_rejected() =>
        Assert.Throws<AppException>(() =>
            KeywordSets.Normalize(new KeywordSet([], [Group("core", true, "a")], []))
        );
}
