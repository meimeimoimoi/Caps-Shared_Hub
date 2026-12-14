using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Caps.Ingestion.Data;
using Microsoft.EntityFrameworkCore;

namespace Caps.Ingestion.Features.CrawlKeywords;

/// <summary>
/// The keyword set a full crawl searches with: every term of every enabled group, then every seed number.
/// Same shape as crawler/keywords/*.toml (doc_types, one table per group, [seeds] so_hieu); the crawler
/// worker turns it back into a plan (src/keywords.py keyword_plan_from_ingestion).
/// </summary>
/// <param name="DocTypes">Document types searched when a group has none of its own.</param>
/// <param name="Seeds">Document numbers fetched for sure (their titles may not contain any keyword).</param>
public sealed record KeywordSet(
    IReadOnlyList<string> DocTypes,
    IReadOnlyList<KeywordGroup> Groups,
    IReadOnlyList<string> Seeds
);

/// <summary>One group of keywords sharing aliases, a topic filter and document types.</summary>
/// <param name="Aliases">A title containing an alias is kept too.</param>
/// <param name="RequireAny">When set, the title or full text must mention one of these.</param>
/// <param name="DocTypes">Overrides <see cref="KeywordSet.DocTypes"/> for this group; empty = the default.</param>
public sealed record KeywordGroup(
    string Name,
    bool Enabled,
    IReadOnlyList<string> Terms,
    IReadOnlyList<string> Aliases,
    IReadOnlyList<string> RequireAny,
    IReadOnlyList<string> DocTypes
);

/// <summary>Validation, defaults and storage (system_config) of the keyword set.</summary>
public static partial class KeywordSets
{
    public const string ConfigKey = "CRAWL_KEYWORD_SET";
    public const int MaxGroups = 50;
    public const int MaxItems = 500;
    public const int MaxLength = 200;

    // Table names in the crawler's TOML shape; "doc_types" and "seeds" are taken by the set itself
    private static readonly string[] ReservedNames = ["doc_types", "seeds"];

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private static readonly Lazy<KeywordSet> DefaultSet = new(() =>
    {
        // The crawler's keywords/thue_tndn.toml at the time the web editor was added
        using var stream =
            typeof(KeywordSets).Assembly.GetManifestResourceStream(
                "Caps.Ingestion.Features.CrawlKeywords.default-keyword-set.json"
            ) ?? throw new InvalidOperationException("default-keyword-set.json is not embedded.");
        return JsonSerializer.Deserialize<KeywordSet>(stream, Json)!;
    });

    /// <summary>Used until an admin saves a set.</summary>
    public static KeywordSet Default => DefaultSet.Value;

    [GeneratedRegex("^[a-z0-9_-]{1,40}$")]
    private static partial Regex GroupName();

    /// <summary>Trimmed, without blanks or repeats; throws INVALID_KEYWORD_SET when the set cannot be crawled.</summary>
    public static KeywordSet Normalize(KeywordSet input)
    {
        var docTypes = Clean(input.DocTypes, "docTypes");
        if (docTypes.Count == 0)
            throw IngestionErrors.InvalidKeywordSet("Chọn ít nhất một loại văn bản mặc định.");

        var groups = (input.Groups ?? []).ToList();
        if (groups.Count > MaxGroups)
            throw IngestionErrors.InvalidKeywordSet($"Tối đa {MaxGroups} nhóm.");
        var names = new HashSet<string>();
        var cleaned = new List<KeywordGroup>();
        foreach (var group in groups)
        {
            var name = (group.Name ?? "").Trim().ToLowerInvariant();
            if (!GroupName().IsMatch(name) || ReservedNames.Contains(name))
            {
                throw IngestionErrors.InvalidKeywordSet(
                    $"Tên nhóm \"{group.Name}\" không hợp lệ: dùng chữ thường không dấu, số, _ hoặc -, khác doc_types và seeds."
                );
            }
            if (!names.Add(name))
                throw IngestionErrors.InvalidKeywordSet($"Tên nhóm \"{name}\" bị trùng.");
            cleaned.Add(
                new KeywordGroup(
                    name,
                    group.Enabled,
                    Clean(group.Terms, $"{name}.terms"),
                    Clean(group.Aliases, $"{name}.aliases"),
                    Clean(group.RequireAny, $"{name}.requireAny"),
                    Clean(group.DocTypes, $"{name}.docTypes")
                )
            );
        }

        var set = new KeywordSet(docTypes, cleaned, Clean(input.Seeds, "seeds"));
        if (SearchCount(set) == 0)
        {
            throw IngestionErrors.InvalidKeywordSet(
                "Cần ít nhất một từ khoá trong nhóm đang bật hoặc một số hiệu."
            );
        }
        return set;
    }

    /// <summary>Searches a full crawl runs: terms of enabled groups and seed numbers.</summary>
    public static int SearchCount(KeywordSet set) =>
        set.Groups.Where(g => g.Enabled).SelectMany(g => g.Terms).Distinct().Count()
        + set.Seeds.Count;

    /// <summary>The saved set, or <see cref="Default"/> when none was saved.</summary>
    public static async Task<(KeywordSet Set, Entities.SystemConfig? Row)> LoadAsync(
        IngestionDbContext db,
        CancellationToken ct
    )
    {
        var row = await db
            .SystemConfigs.AsNoTracking()
            .FirstOrDefaultAsync(x => x.Key == ConfigKey, ct);
        var saved = row is null ? null : JsonSerializer.Deserialize<KeywordSet>(row.Value, Json);
        return (saved ?? Default, saved is null ? null : row);
    }

    /// <summary>
    /// Whether an uploaded document is within the knowledge scope: its title contains a term or alias of an enabled
    /// group, or its number is a seed. This is the crawler's title rule without its whole-word check
    /// (crawler/src/keywords.py title_matches); a group's requireAny is not applied, the text is not parsed yet.
    /// </summary>
    public static bool IsInScope(KeywordSet set, string title, string documentNumber) =>
        IsSeed(set, documentNumber) || TitleGroups(set, title).Any();

    /// <summary>
    /// The requireAny terms a parsed upload never mentions, so the reviewer is warned it may be off topic (the
    /// crawler's on_topic rule). Empty when the number is a seed, a group the title matches has no requireAny, or
    /// the title or text mentions one of the terms.
    /// </summary>
    public static IReadOnlyList<string> MissingTopicTerms(
        KeywordSet set,
        string title,
        string documentNumber,
        string text
    )
    {
        var groups = TitleGroups(set, title).ToList();
        if (
            IsSeed(set, documentNumber)
            || groups.Count == 0
            || groups.Any(g => g.RequireAny.Count == 0)
        )
        {
            return [];
        }
        var required = groups
            .SelectMany(g => g.RequireAny)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        var haystack = Fold($"{title} {text}");
        return required.Any(t => haystack.Contains(Fold(t), StringComparison.Ordinal))
            ? []
            : required;
    }

    private static bool IsSeed(KeywordSet set, string documentNumber)
    {
        var number = NumberKey(documentNumber);
        return set.Seeds.Any(x => NumberKey(x) == number);
    }

    /// <summary>Enabled groups with a term or alias in the title.</summary>
    private static IEnumerable<KeywordGroup> TitleGroups(KeywordSet set, string title)
    {
        var name = Fold(title);
        // shortcut: substring match ("chuyển giá" also matches "chuyển giáo"), match whole words if off-scope uploads get through
        return set.Groups.Where(g =>
            g.Enabled
            && g.Terms.Concat(g.Aliases)
                .Select(Fold)
                .Any(term => term.Length > 0 && name.Contains(term, StringComparison.Ordinal))
        );
    }

    [GeneratedRegex(@"\s+")]
    private static partial Regex Spaces();

    /// <summary>Same key as the crawler's doc_number_key: "82/2025/NĐ-CP" ~ "82/2025/nđ-cp " ~ "82/2025/ND-CP".</summary>
    private static string NumberKey(string number) =>
        Spaces().Replace(number, "").ToUpperInvariant().Replace('Đ', 'D');

    private static string Fold(string text) =>
        Spaces().Replace(text.Normalize(NormalizationForm.FormC), " ").Trim().ToLowerInvariant();

    private static List<string> Clean(IReadOnlyList<string>? items, string field)
    {
        var list = (items ?? [])
            .Select(x => (x ?? "").Trim())
            .Where(x => x.Length > 0)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        if (list.Count > MaxItems)
            throw IngestionErrors.InvalidKeywordSet($"{field}: tối đa {MaxItems} mục.");
        var tooLong = list.Find(x => x.Length > MaxLength);
        if (tooLong != null)
        {
            throw IngestionErrors.InvalidKeywordSet(
                $"{field}: \"{tooLong[..40]}…\" dài quá {MaxLength} ký tự."
            );
        }
        return list;
    }
}
