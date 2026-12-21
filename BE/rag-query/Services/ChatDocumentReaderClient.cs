using System.Net;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using static Caps.RagQuery.Dtos.RagQueryDtos;

namespace Caps.RagQuery.Services;

/// <summary>Sends original bytes only to the dedicated document reader.</summary>
public sealed class ChatDocumentReaderClient(HttpClient httpClient)
{
    private static readonly JsonSerializerOptions RequestJson = new(JsonSerializerDefaults.Web)
    {
        // The request is JSON, not HTML. Keep base64 characters within the reader's byte budget.
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    internal async Task<string?> ReadExcerptAsync(
        Uri? aiServiceAddress,
        string question,
        IReadOnlyList<RagChatAttachmentDto> attachments,
        CancellationToken ct
    )
    {
        if (
            httpClient.BaseAddress is not { } readerAddress
            || aiServiceAddress is null
            || readerAddress.Authority.Equals(
                aiServiceAddress.Authority,
                StringComparison.OrdinalIgnoreCase
            )
            || !httpClient.DefaultRequestHeaders.Contains("X-Internal-Key")
        )
        {
            throw Unavailable();
        }

        using var probe = await httpClient.GetAsync("api/v1/chat/documents/capabilities", ct);
        if (
            !probe.IsSuccessStatusCode
            || (await probe.Content.ReadFromJsonAsync<ReaderCapabilities>(ct))?.Protocol
                != "chat-document-reader-v1"
        )
        {
            throw Unavailable();
        }

        var payload = new ReadDocumentsRequest(
            question,
            attachments.Select(file => new ReaderAttachment(file.ContentBase64)).ToArray()
        );
        using var content = JsonContent.Create(payload, options: RequestJson);
        using var response = await httpClient.PostAsync(
            "api/v1/chat/documents/excerpt",
            content,
            ct
        );

        if (!response.IsSuccessStatusCode)
        {
            throw response.StatusCode switch
            {
                HttpStatusCode.BadRequest => new HttpRequestException(
                    "Invalid chat attachment.",
                    null,
                    response.StatusCode
                ),
                HttpStatusCode.RequestEntityTooLarge => new HttpRequestException(
                    "Chat attachments exceed the size limit.",
                    null,
                    response.StatusCode
                ),
                HttpStatusCode.UnprocessableEntity => new HttpRequestException(
                    "Chat attachment could not be read.",
                    null,
                    response.StatusCode
                ),
                HttpStatusCode.GatewayTimeout => new HttpRequestException(
                    "Chat document reader timed out.",
                    null,
                    response.StatusCode
                ),
                _ => Unavailable(),
            };
        }

        var result = await response.Content.ReadFromJsonAsync<ReadDocumentsResponse>(ct);
        if (result is null || result.Excerpt?.Length > 1802)
            throw Unavailable();

        return result.Excerpt is { } text ? ChatPrivacy.Filter(text) : null;
    }

    internal static HttpRequestException Unavailable() =>
        new("Chat document reader is unavailable.", null, HttpStatusCode.ServiceUnavailable);

    private sealed record ReaderAttachment(
        [property: JsonPropertyName("content_base64")] string ContentBase64
    );

    private sealed record ReadDocumentsRequest(
        string Question,
        IReadOnlyList<ReaderAttachment> Attachments
    );

    private sealed record ReaderCapabilities(string Protocol);

    private sealed record ReadDocumentsResponse([property: JsonRequired] string? Excerpt);
}
