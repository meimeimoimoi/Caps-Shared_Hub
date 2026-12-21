using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Caps.Workflow.Domain.Workspace;

/// <summary>Who fills a field: the user, code (by formula), the verified citations, or the AI.</summary>
public static class FieldFillMode
{
    public const string UserInput = "user_input";
    public const string Computed = "computed";
    public const string LegalBasis = "legal_basis";
    public const string AiNarrative = "ai_narrative";

    public static readonly IReadOnlySet<string> All = new HashSet<string>
    {
        UserInput,
        Computed,
        LegalBasis,
        AiNarrative,
    };
}

/// <summary>What a field means for tax drafting, so the AI service reads it without guessing from its id.</summary>
public static class FieldSemanticRole
{
    /// <summary>One field per expense line, so it may repeat; every other role names a single field.</summary>
    public const string ExpenseAmount = "expense_amount";

    public static readonly IReadOnlySet<string> All = new HashSet<string>
    {
        "revenue",
        "profit_before_tax",
        "deductible_expense",
        "non_deductible_expense",
        ExpenseAmount,
        "assessable_income",
        "exempt_income",
        "loss_carryforward",
        "taxable_income",
        "tax_rate",
        "tax_amount",
    };
}

/// <summary>One field of a template's field schema, with the keys the drafting rules read.</summary>
public sealed record TemplateField(
    string Id,
    string Label,
    string Type,
    string FillMode,
    string? SemanticRole,
    FieldFormula? Formula,
    IReadOnlyList<string>? Options,
    decimal? Min,
    decimal? Max,
    bool Required = true,
    IReadOnlyList<string>? SourceFields = null
);

/// <summary>Reads and checks a template's field schema, computes its formula fields and checks user input against it.</summary>
public static class TemplateFields
{
    public const string SelectType = "select";
    private const string MoneyType = "money";

    /// <summary>
    /// The fields of a schema, computed fields last in the order they can be computed.
    /// Throws FIELD_SCHEMA_INVALID naming the first problem. Keys other than the ones below are kept as they are.
    /// </summary>
    public static IReadOnlyList<TemplateField> Parse(string? json)
    {
        JsonElement root;
        try
        {
            using var doc = JsonDocument.Parse(json ?? "");
            root = doc.RootElement.Clone();
        }
        catch (JsonException)
        {
            throw WorkflowErrors.FieldSchemaInvalid();
        }
        if (root.ValueKind != JsonValueKind.Array || root.GetArrayLength() == 0)
            throw WorkflowErrors.FieldSchemaInvalid();

        var fields = new List<TemplateField>();
        var roles = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in root.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object)
                throw WorkflowErrors.FieldSchemaInvalid();
            var field = ParseField(item, fields.Count + 1);
            if (fields.Any(f => f.Id == field.Id))
                throw WorkflowErrors.FieldSchemaInvalid($"field id '{field.Id}' is used twice");
            if (
                field.SemanticRole is { } role
                && role != FieldSemanticRole.ExpenseAmount
                && !roles.Add(role)
            )
            {
                throw WorkflowErrors.FieldSchemaInvalid(
                    $"semanticRole '{role}' is given to more than one field"
                );
            }
            fields.Add(field);
        }
        var byId = fields.ToDictionary(field => field.Id, StringComparer.Ordinal);
        foreach (var field in fields)
        {
            if (
                field.SourceFields?.Any(id =>
                    !byId.TryGetValue(id, out var source)
                    || source.Type != MoneyType
                    || source.FillMode is not (FieldFillMode.UserInput or FieldFillMode.Computed)
                ) == true
            )
            {
                throw WorkflowErrors.FieldSchemaInvalid(
                    $"{field.Label}: sourceFields must name monetary input or computed fields"
                );
            }
        }
        return OrderForComputing(fields);
    }

    /// <summary>A stored schema's fields, or null when it predates the field rules and breaks one of them.</summary>
    public static IReadOnlyList<TemplateField>? TryParse(string? json)
    {
        try
        {
            return Parse(json);
        }
        catch (Caps.Common.Domain.AppException)
        {
            return null;
        }
    }

    /// <summary>
    /// The values of the computed fields from the user's input, in field order; a field whose inputs are missing is left out.
    /// An optional user field left blank counts as 0, so a missing loss carried forward does not block the totals.
    /// Money is rounded to whole dong.
    /// </summary>
    public static IReadOnlyDictionary<string, decimal> Compute(
        IReadOnlyList<TemplateField> fields,
        JsonElement input
    )
    {
        var optional = fields
            .Where(f => !f.Required && f.FillMode == FieldFillMode.UserInput)
            .Select(f => f.Id)
            .ToHashSet(StringComparer.Ordinal);
        var computed = new Dictionary<string, decimal>(StringComparer.Ordinal);
        foreach (var field in fields)
        {
            if (field.Formula is null)
                continue;
            var value = field.Formula.Evaluate(id =>
                computed.TryGetValue(id, out var known) ? known
                : NumberOf(input, id) is { } number ? number
                : optional.Contains(id) && IsBlankOrMissing(input, id) ? 0m
                : null
            );
            if (value is { } v)
            {
                computed[field.Id] =
                    field.Type == MoneyType ? Math.Round(v, 0, MidpointRounding.AwayFromZero) : v;
            }
        }
        return computed;
    }

    /// <summary>The input with each computed value written over what the user sent for that field.</summary>
    public static string WithComputed(
        string inputJson,
        IReadOnlyDictionary<string, decimal> computed
    )
    {
        if (computed.Count == 0 || JsonNode.Parse(inputJson) is not JsonObject input)
            return inputJson;
        foreach (var (id, value) in computed)
            input[id] = value;
        return input.ToJsonString();
    }

    /// <summary>The first input value outside its field's options or min/max, as "field: reason"; null when all fit.</summary>
    public static string? FindInvalidInput(IReadOnlyList<TemplateField> fields, JsonElement input)
    {
        if (input.ValueKind != JsonValueKind.Object)
            return null;
        foreach (var field in fields)
        {
            if (field.FillMode != FieldFillMode.UserInput)
                continue;
            if (!input.TryGetProperty(field.Id, out var raw) || IsBlank(raw))
                continue;
            if (field.Options is { } options)
            {
                var text = raw.ValueKind == JsonValueKind.String ? raw.GetString() : raw.ToString();
                if (!options.Contains(text))
                    return $"{field.Label}: not one of the allowed options";
            }
            if (field.Min is null && field.Max is null)
                continue;
            if (ToNumber(raw) is not { } number)
                return $"{field.Label}: must be a number";
            if (number < field.Min || number > field.Max)
                return $"{field.Label}: must be between {field.Min?.ToString(CultureInfo.InvariantCulture) ?? "-∞"} and {field.Max?.ToString(CultureInfo.InvariantCulture) ?? "∞"}";
        }
        return null;
    }

    private static TemplateField ParseField(JsonElement item, int position)
    {
        // "name"/"key" are what older schemas used for the id
        var id = Text(item, "id") ?? Text(item, "name") ?? Text(item, "key");
        if (string.IsNullOrWhiteSpace(id))
            throw WorkflowErrors.FieldSchemaInvalid($"field {position} has no id");
        var label = Text(item, "label") ?? id;
        var type = Text(item, "type") ?? "text";

        var fillMode = Text(item, "fillMode") ?? FieldFillMode.UserInput;
        if (!FieldFillMode.All.Contains(fillMode))
            throw WorkflowErrors.FieldSchemaInvalid($"{label}: unknown fillMode '{fillMode}'");

        var role = Text(item, "semanticRole");
        if (role is not null && !FieldSemanticRole.All.Contains(role))
            throw WorkflowErrors.FieldSchemaInvalid($"{label}: unknown semanticRole '{role}'");

        var formulaText = Text(item, "formula");
        FieldFormula? formula = null;
        if (fillMode == FieldFillMode.Computed)
        {
            formula =
                FieldFormula.TryParse(formulaText)
                ?? throw WorkflowErrors.FieldSchemaInvalid($"{label}: needs a valid formula");
        }
        else if (formulaText is not null)
        {
            throw WorkflowErrors.FieldSchemaInvalid(
                $"{label}: only computed fields take a formula"
            );
        }

        var options = ReadOptions(item, label);
        if (type == SelectType && options is null)
            throw WorkflowErrors.FieldSchemaInvalid($"{label}: a select field needs options");

        var min = Number(item, "min", label);
        var max = Number(item, "max", label);
        if (min > max)
            throw WorkflowErrors.FieldSchemaInvalid($"{label}: min is greater than max");

        // Only an explicit "required": false makes a field optional; older schemas without the key keep every input needed
        var required = !(
            item.TryGetProperty("required", out var requiredRaw)
            && requiredRaw.ValueKind == JsonValueKind.False
        );
        IReadOnlyList<string>? sourceFields = null;
        if (item.TryGetProperty("sourceFields", out var sources))
        {
            if (
                fillMode != FieldFillMode.AiNarrative
                || sources.ValueKind != JsonValueKind.Array
                || sources
                    .EnumerateArray()
                    .Any(source =>
                        source.ValueKind != JsonValueKind.String
                        || string.IsNullOrWhiteSpace(source.GetString())
                    )
            )
            {
                throw WorkflowErrors.FieldSchemaInvalid(
                    $"{label}: sourceFields must be a list of ids for an AI field"
                );
            }
            sourceFields = sources
                .EnumerateArray()
                .Select(source => source.GetString()!)
                .Distinct()
                .ToArray();
        }

        return new TemplateField(
            id,
            label,
            type,
            fillMode,
            role,
            formula,
            options,
            min,
            max,
            required,
            sourceFields
        );
    }

    private static bool IsBlankOrMissing(JsonElement input, string id) =>
        input.ValueKind == JsonValueKind.Object
        && (!input.TryGetProperty(id, out var raw) || IsBlank(raw));

    private static List<string>? ReadOptions(JsonElement item, string label)
    {
        if (!item.TryGetProperty("options", out var raw) || raw.ValueKind == JsonValueKind.Null)
            return null;
        if (raw.ValueKind != JsonValueKind.Array || raw.GetArrayLength() == 0)
            throw WorkflowErrors.FieldSchemaInvalid($"{label}: options must be a non-empty list");
        var options = new List<string>();
        foreach (var option in raw.EnumerateArray())
        {
            var text = option.ValueKind == JsonValueKind.String ? option.GetString()?.Trim() : null;
            if (string.IsNullOrEmpty(text) || options.Contains(text))
            {
                throw WorkflowErrors.FieldSchemaInvalid(
                    $"{label}: options must be distinct, non-empty texts"
                );
            }
            options.Add(text);
        }
        return options;
    }

    // Computed fields go after every field they read; a loop or an unknown id is an admin mistake
    private static List<TemplateField> OrderForComputing(List<TemplateField> fields)
    {
        var byId = fields.ToDictionary(f => f.Id, StringComparer.Ordinal);
        foreach (var field in fields.Where(f => f.Formula is not null))
        {
            var unknown = field.Formula!.Ids.FirstOrDefault(id => !byId.ContainsKey(id));
            if (unknown is not null)
            {
                throw WorkflowErrors.FieldSchemaInvalid(
                    $"{field.Label}: formula reads unknown field '{unknown}'"
                );
            }
        }

        var ordered = fields.Where(f => f.Formula is null).ToList();
        var placed = ordered.Select(f => f.Id).ToHashSet(StringComparer.Ordinal);
        var pending = fields.Where(f => f.Formula is not null).ToList();
        while (pending.Count > 0)
        {
            var ready = pending.Where(f => f.Formula!.Ids.All(placed.Contains)).ToList();
            if (ready.Count == 0)
            {
                throw WorkflowErrors.FieldSchemaInvalid(
                    $"{pending[0].Label}: formulas read each other in a loop"
                );
            }
            foreach (var field in ready)
            {
                ordered.Add(field);
                placed.Add(field.Id);
                pending.Remove(field);
            }
        }
        return ordered;
    }

    public static decimal? NumberOf(JsonElement input, string id) =>
        input.ValueKind == JsonValueKind.Object && input.TryGetProperty(id, out var raw)
            ? ToNumber(raw)
            : null;

    // The form sends money as digit strings; other clients may send JSON numbers
    private static decimal? ToNumber(JsonElement raw) =>
        raw.ValueKind switch
        {
            JsonValueKind.Number when raw.TryGetDecimal(out var n) => n,
            JsonValueKind.String
                when decimal.TryParse(
                    raw.GetString(),
                    NumberStyles.AllowLeadingSign | NumberStyles.AllowDecimalPoint,
                    CultureInfo.InvariantCulture,
                    out var n
                ) => n,
            _ => null,
        };

    private static bool IsBlank(JsonElement raw) =>
        raw.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined
        || (raw.ValueKind == JsonValueKind.String && string.IsNullOrWhiteSpace(raw.GetString()));

    private static string? Text(JsonElement item, string name) =>
        item.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()?.Trim() is { Length: > 0 } text
                ? text
                : null
            : null;

    private static decimal? Number(JsonElement item, string name, string label)
    {
        if (!item.TryGetProperty(name, out var value) || value.ValueKind == JsonValueKind.Null)
            return null;
        return value.ValueKind == JsonValueKind.Number && value.TryGetDecimal(out var n)
            ? n
            : throw WorkflowErrors.FieldSchemaInvalid($"{label}: {name} must be a number");
    }
}
