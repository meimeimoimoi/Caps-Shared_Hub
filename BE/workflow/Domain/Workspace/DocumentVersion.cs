using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using Caps.Common.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Domain.Workspace;

/// <summary>One version of a document; versions sent to review become immutable.</summary>
public sealed class DocumentVersion
{
    public Guid Id { get; set; } = UuidV7.NewGuid();
    public Guid DocumentId { get; set; }
    public Document Document { get; set; } = default!;

    public int VersionNo { get; set; }
    public string VersionType { get; set; } = default!;
    public Guid? InputSnapshotId { get; set; }
    public InputSnapshot? InputSnapshot { get; set; }
    public Guid? TemplateVersionId { get; set; }
    public TemplateVersion? TemplateVersion { get; set; }
    public string? Citations { get; set; } // jsonb
    public string? DraftAssessment { get; set; }
    public string? DraftIssues { get; set; } // jsonb
    public Guid? ReviewCaseId { get; set; }
    public string? FileUrl { get; set; }
    public string Content { get; set; } = default!; // jsonb
    public string ContentHash { get; set; } = default!;
    public bool IsImmutable { get; set; }
    public Guid CreatedBy { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public const string ExpertReviewed = "EXPERT_REVIEWED";

    /// <summary>
    /// The draft fields this version holds, as JSON: for an uploaded file, its extracted "draftContent" object
    /// when present; for an expert's result only its revised draft ("document"), never the review fields around
    /// it (result, summary, sourceVersionId).
    /// </summary>
    public string? DraftContent()
    {
        if (FileUrl is not null)
        {
            try
            {
                using var uploadedJson = JsonDocument.Parse(Content);
                return
                    uploadedJson.RootElement.TryGetProperty("draftContent", out var uploadedDraft)
                    && uploadedDraft.ValueKind == JsonValueKind.Object
                    ? uploadedDraft.GetRawText()
                    : null;
            }
            catch (JsonException)
            {
                return null;
            }
        }
        if (VersionType != ExpertReviewed)
        {
            return Content;
        }
        using var json = JsonDocument.Parse(Content);
        return
            json.RootElement.TryGetProperty("document", out var draft)
            && draft.ValueKind == JsonValueKind.Object
            ? draft.GetRawText()
            : null;
    }

    /// <summary>A draft with nothing for an expert to review: every field but its title is empty.</summary>
    public bool IsEmptyDraft()
    {
        if (DraftContent() is not { } draft)
        {
            return false;
        }
        using var json = JsonDocument.Parse(draft);
        return json.RootElement.ValueKind == JsonValueKind.Object
            && json.RootElement.EnumerateObject().All(p => p.Name == "title" || IsBlank(p.Value));
    }

    private static bool IsBlank(JsonElement value) =>
        value.ValueKind switch
        {
            JsonValueKind.Null or JsonValueKind.Undefined => true,
            JsonValueKind.String => string.IsNullOrWhiteSpace(value.GetString()),
            JsonValueKind.Array => value.GetArrayLength() == 0,
            JsonValueKind.Object => !value.EnumerateObject().Any(),
            _ => false,
        };

    /// <summary>Marks a hash taken over the canonical JSON, which can be checked again after jsonb reformats the text.</summary>
    private const string CanonicalPrefix = "c14n:";

    /// <summary>
    /// Whether an expert's result still matches the hash taken when it was delivered; null for versions hashed
    /// another way (older results, drafts, uploaded files).
    /// </summary>
    public bool? HashMatches() =>
        ContentHash.StartsWith(CanonicalPrefix, StringComparison.Ordinal)
            ? ContentHash == CanonicalHash(Content)
            : null;

    // Sorted keys and no spaces: the same value whatever order and spacing the jsonb column returns
    private static string CanonicalHash(string json)
    {
        using var document = JsonDocument.Parse(json);
        using var buffer = new MemoryStream();
        using (var writer = new Utf8JsonWriter(buffer))
        {
            WriteCanonical(writer, document.RootElement);
        }
        return CanonicalPrefix + Convert.ToHexStringLower(SHA256.HashData(buffer.ToArray()));
    }

    private static void WriteCanonical(Utf8JsonWriter writer, JsonElement value)
    {
        switch (value.ValueKind)
        {
            case JsonValueKind.Object:
                writer.WriteStartObject();
                // jsonb keeps the last of two equal keys
                foreach (
                    var group in value
                        .EnumerateObject()
                        .GroupBy(p => p.Name)
                        .OrderBy(g => g.Key, StringComparer.Ordinal)
                )
                {
                    writer.WritePropertyName(group.Key);
                    WriteCanonical(writer, group.Last().Value);
                }
                writer.WriteEndObject();
                break;
            case JsonValueKind.Array:
                writer.WriteStartArray();
                foreach (var item in value.EnumerateArray())
                {
                    WriteCanonical(writer, item);
                }
                writer.WriteEndArray();
                break;
            // jsonb writes 1E2 as 100; a number too big for decimal keeps its text
            case JsonValueKind.Number when value.TryGetDecimal(out var number):
                writer.WriteRawValue(number.ToString(CultureInfo.InvariantCulture));
                break;
            default:
                value.WriteTo(writer);
                break;
        }
    }

    /// <summary>Locks the version sent for review; the first case that took it keeps its id.</summary>
    public void LockForReview(Guid reviewCaseId)
    {
        IsImmutable = true;
        ReviewCaseId ??= reviewCaseId;
    }

    /// <summary>The expert's result as a new version of the client's document; the client's version is untouched.</summary>
    public static DocumentVersion ExpertReview(
        ReviewCase reviewCase,
        int versionNo,
        DateTimeOffset now
    )
    {
        var content = JsonSerializer.Serialize(
            new
            {
                result = reviewCase.Result,
                summary = reviewCase.ReviewSummary,
                cannotVerifyReason = reviewCase.CannotVerifyReason,
                citations = reviewCase.Citations,
                sourceVersionId = reviewCase.SourceVersionId,
                document = reviewCase.RevisedContent is { } json
                    ? JsonSerializer.Deserialize<JsonElement>(json)
                    : (JsonElement?)null,
            }
        );
        return new DocumentVersion
        {
            DocumentId = reviewCase.DocumentId,
            VersionNo = versionNo,
            VersionType = ExpertReviewed,
            ReviewCaseId = reviewCase.Id,
            Content = content,
            ContentHash = CanonicalHash(content),
            IsImmutable = true,
            CreatedBy = reviewCase.ExpertUserId,
            CreatedAt = now,
        };
    }
}
