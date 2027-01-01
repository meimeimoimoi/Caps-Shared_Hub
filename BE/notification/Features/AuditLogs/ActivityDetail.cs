using System.Text.Json;

namespace Caps.Notification.Features.AuditLogs;

/// <summary>
/// The part of an event's detail the activity list may show (FIX-06 4C): status codes, ids and versions. Reasons,
/// notes and anything else a person wrote stay on the server, as do nested values.
/// </summary>
public static class ActivityDetail
{
    public static JsonElement? AuthenticationResult(string action, string? detail)
    {
        // Hold events are recorded only after the state transition succeeds.
        if (action is "AUTHENTICATION_LOG_HELD" or "AUTHENTICATION_LOG_HOLD_RELEASED")
            return JsonSerializer.SerializeToElement(new { result = "SUCCESS" });

        if (detail is null)
            return null;

        using var payload = JsonDocument.Parse(detail);
        if (
            payload.RootElement.ValueKind == JsonValueKind.Object
            && payload.RootElement.TryGetProperty("result", out var code)
            && code.ValueKind == JsonValueKind.String
            && code.GetString() is "SUCCESS" or "NOT_FOUND"
        )
        {
            return JsonSerializer.SerializeToElement(new { result = code.GetString() });
        }
        return null;
    }

    private static readonly HashSet<string> Allowed =
    [
        "actorRole",
        "answerStatus",
        "attachmentId",
        "attachmentCount",
        "correlationId",
        "result",
        "scanResult",
        "replacementId",
        "caseId",
        "fromStatus",
        "gate",
        "infoRequestId",
        "messageId",
        "questionId",
        "reasonCode",
        "toStatus",
        "version",
        "versionId",
        "versionType",
    ];

    /// <summary>The allowed top-level fields of a stored detail; null when none is left.</summary>
    public static JsonElement? Safe(string? detail) => Project(detail, Allowed);

    private static readonly HashSet<string> AccessAllowed =
    [
        "stage",
        "disclosure",
        "fileId",
        "outcome",
        "previewRevision",
    ];

    public static JsonElement? AccessFields(string? detail) => Project(detail, AccessAllowed);

    private static JsonElement? Project(string? detail, HashSet<string> allowed)
    {
        if (detail is null)
        {
            return null;
        }
        using var document = JsonDocument.Parse(detail);
        if (document.RootElement.ValueKind != JsonValueKind.Object)
        {
            return null;
        }
        var kept = document
            .RootElement.EnumerateObject()
            .Where(p =>
                allowed.Contains(p.Name)
                && p.Value.ValueKind is not (JsonValueKind.Object or JsonValueKind.Array)
            )
            .ToDictionary(p => p.Name, p => p.Value.Clone());
        return kept.Count == 0 ? null : JsonSerializer.SerializeToElement(kept);
    }
}
