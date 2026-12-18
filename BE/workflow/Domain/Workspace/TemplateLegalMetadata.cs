using System.Text.Json;
using System.Text.Json.Nodes;

namespace Caps.Workflow.Domain.Workspace;

/// <summary>
/// What a template version tells the AI about its legal setting: the purpose of the form, the legal topics to search,
/// the documents that issue it, and the input conditions that call for an expert.
/// </summary>
public sealed record TemplateLegalContext(
    string? Purpose,
    IReadOnlyList<string> Topics,
    IReadOnlyList<string> AnchorDocuments,
    IReadOnlyList<(FieldCondition When, string Message)> ExpertReviewTriggers,
    string? GuidanceUrl
);

/// <summary>Checks and reads a template version's legal metadata (stored as jsonb).</summary>
public static class TemplateLegalMetadata
{
    public const string Empty = "{}";
    private const int MaxPurpose = 4000;
    private const int MaxItems = 20;
    private const int MaxItemLength = 200;
    private const int MaxMessage = 500;

    private static readonly HashSet<string> Keys =
    [
        "purpose",
        "topics",
        "anchorDocuments",
        "expertReviewTriggers",
        "guidanceUrl",
    ];

    /// <summary>
    /// The metadata as stored, after checking it against the version's fields; null or blank means none.
    /// Throws LEGAL_METADATA_INVALID naming the first problem.
    /// </summary>
    public static string Normalize(string? json, IReadOnlyList<TemplateField> fields)
    {
        if (string.IsNullOrWhiteSpace(json))
            return Empty;
        JsonObject root;
        try
        {
            root =
                JsonNode.Parse(json) as JsonObject
                ?? throw WorkflowErrors.LegalMetadataInvalid("it must be an object");
        }
        catch (JsonException)
        {
            throw WorkflowErrors.LegalMetadataInvalid("it is not valid JSON");
        }

        var unknown = root.Select(p => p.Key).FirstOrDefault(k => !Keys.Contains(k));
        if (unknown is not null)
            throw WorkflowErrors.LegalMetadataInvalid($"unknown key '{unknown}'");

        var purpose = root["purpose"];
        if (
            purpose is not null
            && (
                purpose.GetValueKind() != JsonValueKind.String
                || purpose.GetValue<string>().Length > MaxPurpose
            )
        )
        {
            throw WorkflowErrors.LegalMetadataInvalid(
                $"purpose must be a text of at most {MaxPurpose} characters"
            );
        }
        CheckTexts(root["topics"], "topics");
        CheckTexts(root["anchorDocuments"], "anchorDocuments");
        if (root["guidanceUrl"] is { } guidance && ReadGuidanceUrl(guidance) is null)
            throw WorkflowErrors.LegalMetadataInvalid("guidanceUrl must be an HTTPS link");

        var ids = fields.Select(f => f.Id).ToHashSet(StringComparer.Ordinal);
        if (root["expertReviewTriggers"] is { } triggers)
        {
            if (triggers is not JsonArray list || list.Count > MaxItems)
            {
                throw WorkflowErrors.LegalMetadataInvalid(
                    $"expertReviewTriggers must be a list of at most {MaxItems}"
                );
            }
            foreach (var trigger in list)
            {
                var when =
                    (trigger as JsonObject)?["when"]?.GetValueKind() == JsonValueKind.String
                        ? trigger!["when"]!.GetValue<string>()
                        : null;
                var message =
                    (trigger as JsonObject)?["message"]?.GetValueKind() == JsonValueKind.String
                        ? trigger!["message"]!.GetValue<string>().Trim()
                        : "";
                var condition =
                    FieldCondition.TryParse(when)
                    ?? throw WorkflowErrors.LegalMetadataInvalid(
                        $"trigger '{when}' is not a comparison such as \"c3a > 0\" or \"kind == 'Có'\""
                    );
                var missing = condition.Ids.FirstOrDefault(id => !ids.Contains(id));
                if (missing is not null)
                {
                    throw WorkflowErrors.LegalMetadataInvalid(
                        $"trigger '{when}' reads unknown field '{missing}'"
                    );
                }
                if (message.Length is 0 or > MaxMessage)
                {
                    throw WorkflowErrors.LegalMetadataInvalid(
                        $"trigger '{when}' needs a message of at most {MaxMessage} characters"
                    );
                }
            }
        }
        return root.ToJsonString();
    }

    /// <summary>The stored metadata; a malformed part is skipped so drafting never fails on it.</summary>
    public static TemplateLegalContext Read(string? json)
    {
        JsonObject? root = null;
        try
        {
            root = string.IsNullOrWhiteSpace(json) ? null : JsonNode.Parse(json) as JsonObject;
        }
        catch (JsonException) { }

        var triggers = new List<(FieldCondition, string)>();
        foreach (var trigger in (root?["expertReviewTriggers"] as JsonArray) ?? [])
        {
            if (
                trigger is JsonObject t
                && FieldCondition.TryParse(TextOf(t["when"])) is { } condition
                && TextOf(t["message"]) is { } message
            )
            {
                triggers.Add((condition, message));
            }
        }
        return new TemplateLegalContext(
            TextOf(root?["purpose"]),
            TextsOf(root?["topics"]),
            TextsOf(root?["anchorDocuments"]),
            triggers,
            ReadGuidanceUrl(root?["guidanceUrl"])
        );
    }

    /// <summary>The messages of the triggers the input meets, in their order.</summary>
    public static IReadOnlyList<string> FiredTriggers(
        TemplateLegalContext context,
        JsonElement input
    ) =>
        context
            .ExpertReviewTriggers.Where(t => t.When.IsMet(input))
            .Select(t => t.Message)
            .ToList();

    private static void CheckTexts(JsonNode? node, string name)
    {
        if (node is null)
            return;
        if (
            node is not JsonArray list
            || list.Count > MaxItems
            || list.Any(item =>
                item?.GetValueKind() != JsonValueKind.String
                || item.GetValue<string>().Trim().Length is 0 or > MaxItemLength
            )
        )
        {
            throw WorkflowErrors.LegalMetadataInvalid(
                $"{name} must be a list of at most {MaxItems} non-empty texts of at most {MaxItemLength} characters"
            );
        }
    }

    private static string? TextOf(JsonNode? node) =>
        node?.GetValueKind() == JsonValueKind.String
        && node.GetValue<string>().Trim() is { Length: > 0 } text
            ? text
            : null;

    private static List<string> TextsOf(JsonNode? node) =>
        (node as JsonArray)?.Select(TextOf).OfType<string>().ToList() ?? [];

    private static string? ReadGuidanceUrl(JsonNode? node) =>
        TextOf(node) is { Length: <= 2048 } text
        && Uri.TryCreate(text, UriKind.Absolute, out var uri)
        && uri.Scheme == Uri.UriSchemeHttps
        && uri.Host.Length > 0
        && uri.UserInfo.Length == 0
            ? uri.AbsoluteUri
            : null;
}

/// <summary>
/// A comparison over the input, such as "c3a > 0" or "kind == 'Có'": two formulas with &gt; &gt;= &lt; &lt;= == !=,
/// or one field compared with a quoted text by == or !=.
/// </summary>
public sealed class FieldCondition
{
    private static readonly string[] Operators = [">=", "<=", "==", "!=", ">", "<"];

    private readonly FieldFormula left;
    private readonly string op;
    private readonly FieldFormula? right;
    private readonly string? text;

    private FieldCondition(FieldFormula left, string op, FieldFormula? right, string? text)
    {
        this.left = left;
        this.op = op;
        this.right = right;
        this.text = text;
        Ids = right is null ? left.Ids : left.Ids.Union(right.Ids).ToHashSet();
    }

    /// <summary>The field ids the condition reads.</summary>
    public IReadOnlySet<string> Ids { get; }

    /// <summary>The parsed condition, or null when the text is not one.</summary>
    public static FieldCondition? TryParse(string? condition)
    {
        if (string.IsNullOrWhiteSpace(condition))
            return null;
        var (at, op) = FindOperator(condition);
        if (at < 0)
            return null;
        var left = FieldFormula.TryParse(condition[..at]);
        var rest = condition[(at + op.Length)..].Trim();
        if (left is null)
            return null;
        if (rest.Length >= 2 && rest[0] == '\'' && rest[^1] == '\'')
        {
            // A text is compared with one field's value as typed
            var single = left.Ids.Count == 1 && condition[..at].Trim() == left.Ids.First();
            return single && op is "==" or "!="
                ? new FieldCondition(left, op, null, rest[1..^1])
                : null;
        }
        var right = FieldFormula.TryParse(rest);
        return right is null ? null : new FieldCondition(left, op, right, null);
    }

    /// <summary>Whether the input meets the condition; a missing value never does.</summary>
    public bool IsMet(JsonElement input)
    {
        if (text is not null)
        {
            var id = left.Ids.First();
            var value =
                input.ValueKind == JsonValueKind.Object
                && input.TryGetProperty(id, out var raw)
                && raw.ValueKind == JsonValueKind.String
                    ? raw.GetString()?.Trim()
                    : null;
            return value is not null && (op == "==") == (value == text);
        }
        var l = left.Evaluate(id => TemplateFields.NumberOf(input, id));
        var r = right!.Evaluate(id => TemplateFields.NumberOf(input, id));
        if (l is not { } a || r is not { } b)
            return false;
        return op switch
        {
            ">=" => a >= b,
            "<=" => a <= b,
            "==" => a == b,
            "!=" => a != b,
            ">" => a > b,
            _ => a < b,
        };
    }

    // The first comparison operator outside a quoted text
    private static (int At, string Op) FindOperator(string condition)
    {
        var quoted = false;
        for (var i = 0; i < condition.Length; i++)
        {
            if (condition[i] == '\'')
                quoted = !quoted;
            if (quoted)
                continue;
            foreach (var op in Operators)
            {
                if (string.CompareOrdinal(condition, i, op, 0, op.Length) == 0)
                    return (i, op);
            }
        }
        return (-1, "");
    }
}
