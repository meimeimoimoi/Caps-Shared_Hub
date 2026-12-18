using System.Net.Http.Headers;
using System.Text.Json;
using Caps.Contracts;

namespace Caps.Notification.Features.AuditLogs;

/// <summary>Sends a minimal copy of dispute-file access events to the isolated archive writer.</summary>
public sealed class DisputeAuditArchive(HttpClient client, IConfiguration configuration)
{
    private static readonly HashSet<string> Outcomes =
    [
        "OPEN_REDACTED_SUMMARY",
        "DENY_IMAGE_PREVIEW",
        "IMAGE_PREVIEW_READ_FAILED",
        "OPEN_IMAGE_PREVIEW",
        "ALLOW_ORIGINAL",
        "DENY_ORIGINAL",
        "ORIGINAL_READ_FAILED",
        "ORIGINAL_PREPARED",
        "SERVER_WRITE_COMPLETED",
        "SEND_FAILED",
        "SEND_INTERRUPTED",
    ];

    public async Task AppendAsync(AuditRecordedEvent entry, CancellationToken ct)
    {
        var endpoint = configuration["SensitiveAudit:ArchiveUrl"];
        if (string.IsNullOrWhiteSpace(endpoint))
        {
            return;
        }

        var key = configuration["SensitiveAudit:ArchiveWriteKey"];
        if (
            !Uri.TryCreate(endpoint, UriKind.Absolute, out var address)
            || (
                address.Scheme != Uri.UriSchemeHttps
                && !(address.IsLoopback && address.Scheme == Uri.UriSchemeHttp)
            )
            || address.AbsolutePath != "/"
            || address.UserInfo.Length != 0
            || address.Query.Length != 0
            || address.Fragment.Length != 0
            || string.IsNullOrWhiteSpace(key)
        )
        {
            throw new InvalidOperationException(
                "Dispute audit archive requires a secure origin and a write key."
            );
        }

        using var detail = JsonDocument.Parse(entry.Detail ?? "{}");
        var fields = detail.RootElement;
        string? outcome = null;
        if (
            fields.ValueKind == JsonValueKind.Object
            && fields.TryGetProperty("outcome", out var value)
            && value.ValueKind == JsonValueKind.String
            && Outcomes.Contains(value.GetString()!)
        )
        {
            outcome = value.GetString();
        }

        using var request = new HttpRequestMessage(
            HttpMethod.Post,
            new Uri(address, $"/entries/{entry.EntityId:D}/{entry.Id:D}")
        );
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);
        var fileId = ReadId(fields, "fileId");
        string? copy = null;
        if (fileId is not null && fields.TryGetProperty("previewRevision", out var revision))
        {
            copy = revision.ValueKind == JsonValueKind.Null ? "ORIGINAL" : "REDACTED";
        }
        request.Content = new ByteArrayContent(
            JsonSerializer.SerializeToUtf8Bytes(
                new
                {
                    caseId = entry.EntityId,
                    eventId = entry.Id,
                    actorId = entry.ActorUserId,
                    fileId,
                    at = entry.OccurredAt.ToUniversalTime(),
                    outcome = outcome ?? "UNKNOWN",
                    copy,
                }
            )
        );
        request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/json");
        using var response = await client.SendAsync(
            request,
            HttpCompletionOption.ResponseHeadersRead,
            ct
        );
        response.EnsureSuccessStatusCode();
    }

    private static Guid? ReadId(JsonElement fields, string name) =>
        fields.ValueKind == JsonValueKind.Object
        && fields.TryGetProperty(name, out var value)
        && value.ValueKind == JsonValueKind.String
        && value.TryGetGuid(out var id)
            ? id
            : null;
}
