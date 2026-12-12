using Caps.Common.Domain;
using Caps.Ingestion.Features.CrawlKeywords;

namespace Caps.Ingestion.UnitTests;

public sealed class KeywordSetsTests
{
    private static KeywordGroup Group(string name, bool enabled = true, params string[] terms) =>
        new(name, enabled, terms, [], [], []);

    private static readonly KeywordSet Scope = new(
        ["Thông tư"],
        [
            new KeywordGroup("core", true, ["thuế thu nhập doanh nghiệp"], ["thuế TNDN"], [], []),
            new KeywordGroup("off", false, ["an toàn giao thông"], [], [], []),
        ],
        ["80/2021/TT-BTC"]
    );

    [Theory]
    [InlineData("Luật Thuế  thu nhập doanh nghiệp", "1/2020/TT-BTC", true)] // case and spacing do not matter
    [InlineData("Hướng dẫn thuế TNDN năm 2024", "2/2020/TT-BTC", true)] // alias
    [InlineData("Hướng dẫn một số điều", "80/2021/tt-btc", true)] // seed number, any case
    [InlineData("Hướng dẫn một số điều", "80/2021/TT-BTC ", true)] // seed number, stray space
    [InlineData("Quy định về an toàn giao thông", "3/2020/TT-BGTVT", false)] // group is disabled
    [InlineData("Hướng dẫn một số điều", "5/2020/TT-BTC", false)] // no keyword, not a seed
    public void Upload_scope_follows_the_crawl_keyword_set(
        string title,
        string number,
        bool inScope
    ) => Assert.Equal(inScope, KeywordSets.IsInScope(Scope, title, number));

    private static readonly KeywordSet Topics = new(
        ["Thông tư"],
        [
            new KeywordGroup("core", true, ["thuế TNDN"], [], [], []),
            new KeywordGroup(
                "topic",
                true,
                ["ưu đãi thuế"],
                [],
                ["thu nhập doanh nghiệp", "TNDN"],
                []
            ),
        ],
        ["80/2021/TT-BTC"]
    );

    [Theory]
    [InlineData("Ưu đãi thuế nhập khẩu", "1/2020/TT-BTC", "Điều 1. Thuế suất nhập khẩu", true)] // never mentions CIT
    [InlineData("Ưu đãi thuế", "2/2020/TT-BTC", "Điều 1. Miễn thuế tndn cho dự án", false)] // text mentions it
    [InlineData("Ưu đãi thuế TNDN", "3/2020/TT-BTC", "Điều 1. Thuế suất", false)] // core group has no requireAny
    [InlineData("Ưu đãi thuế nhập khẩu", "80/2021/TT-BTC", "Điều 1. Thuế suất", false)] // seed
    public void Parsed_upload_is_flagged_when_it_never_mentions_the_topic(
        string title,
        string number,
        string text,
        bool flagged
    ) =>
        Assert.Equal(flagged, KeywordSets.MissingTopicTerms(Topics, title, number, text).Count > 0);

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
