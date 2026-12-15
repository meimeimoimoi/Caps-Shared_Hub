using System.Net;
using System.Text.Json;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.RagQuery.Services.Interfaces;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc;
using static Caps.RagQuery.Dtos.RagQueryDtos;

namespace Caps.RagQuery.Controllers;

[ApiController]
[RequireInternalKey]
[Route("api/v1/internal/rag")]
public class InternalRagController : ControllerBase
{
    private static readonly JsonSerializerOptions SseJsonOptions = new(JsonSerializerDefaults.Web);

    private readonly IChatAiClient _chatAiClient;
    private readonly ILogger<InternalRagController> _logger;

    public InternalRagController(IChatAiClient chatAiClient, ILogger<InternalRagController> logger)
    {
        _chatAiClient = chatAiClient;
        _logger = logger;
    }

    /// <summary>
    /// Processes RAG queries received from internal services (e.g. Workflow service).
    /// </summary>
    [HttpPost("query")]
    [RequestSizeLimit(ChatAttachmentLimits.MaxRequestBytes)]
    [ProducesResponseType(typeof(RagQueryResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status413PayloadTooLarge)]
    [ProducesResponseType(StatusCodes.Status422UnprocessableEntity)]
    [ProducesResponseType(StatusCodes.Status502BadGateway)]
    [ProducesResponseType(StatusCodes.Status504GatewayTimeout)]
    public async Task<IActionResult> Query(
        [FromBody] RagQueryRequest request,
        CancellationToken cancellationToken
    )
    {
        if (string.IsNullOrWhiteSpace(request.Question))
        {
            return BadRequest(new { message = "Question field cannot be empty." });
        }

        try
        {
            var result = await _chatAiClient.QueryAsync(request, cancellationToken);
            return Ok(result);
        }
        catch (HttpRequestException ex) when (IsClientValidationStatus(ex.StatusCode))
        {
            var detail = ExtractUpstreamDetail(ex.Message);
            _logger.LogWarning(
                ex,
                "Upstream AI service rejected request with HTTP {StatusCode}: {Detail}",
                (int)ex.StatusCode!.Value,
                detail
            );
            return StatusCode((int)ex.StatusCode.Value, new { detail, message = detail });
        }
        catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.GatewayTimeout)
        {
            _logger.LogError(ex, "Upstream AI service timed out.");
            return StatusCode(
                StatusCodes.Status504GatewayTimeout,
                new { message = "AI service request timed out." }
            );
        }
        catch (HttpRequestException ex)
        {
            _logger.LogError(ex, "Error communicating with upstream AI service.");
            return StatusCode(
                StatusCodes.Status503ServiceUnavailable,
                new { message = "Upstream AI service is temporarily unavailable." }
            );
        }
    }

    /// <summary>
    /// Streams RAG pipeline stages and the final validated answer over Server-Sent Events.
    /// </summary>
    [HttpPost("query/stream")]
    [RequestSizeLimit(ChatAttachmentLimits.MaxRequestBytes)]
    [Produces("text/event-stream")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status413PayloadTooLarge)]
    [ProducesResponseType(StatusCodes.Status422UnprocessableEntity)]
    public async Task QueryStream(
        [FromBody] RagQueryRequest request,
        CancellationToken cancellationToken
    )
    {
        if (string.IsNullOrWhiteSpace(request.Question))
        {
            Response.StatusCode = StatusCodes.Status400BadRequest;
            await Response.WriteAsJsonAsync(
                new { message = "Question field cannot be empty." },
                cancellationToken
            );
            return;
        }

        var headersStarted = false;

        void EnsureSseHeaders()
        {
            if (headersStarted)
            {
                return;
            }

            headersStarted = true;
            HttpContext.Features.Get<IHttpResponseBodyFeature>()?.DisableBuffering();
            Response.Headers.ContentType = "text/event-stream; charset=utf-8";
            Response.Headers.CacheControl = "no-cache";
            Response.Headers["X-Accel-Buffering"] = "no";
        }

        async Task WriteEventAsync(string eventName, object payload, CancellationToken token)
        {
            EnsureSseHeaders();
            await WriteSseEventAsync(eventName, payload, token);
        }

        try
        {
            await foreach (var ev in _chatAiClient.QueryStreamAsync(request, cancellationToken))
            {
                if (ev.EventType == "stage" && !string.IsNullOrWhiteSpace(ev.Stage))
                {
                    await WriteEventAsync("stage", new { stage = ev.Stage }, cancellationToken);
                }
                else if (ev.EventType == "result" && ev.Result is not null)
                {
                    await WriteEventAsync("result", ev.Result, cancellationToken);
                }
                else if (ev.EventType == "error")
                {
                    await WriteEventAsync(
                        "error",
                        new
                        {
                            status = ev.ErrorStatus ?? StatusCodes.Status503ServiceUnavailable,
                            message = ev.ErrorMessage ?? "Upstream AI service error.",
                        },
                        cancellationToken
                    );
                }
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            // Client disconnected.
        }
        catch (HttpRequestException ex)
            when (!headersStarted && !Response.HasStarted && IsClientValidationStatus(ex.StatusCode)
            )
        {
            var detail = ExtractUpstreamDetail(ex.Message);
            _logger.LogWarning(
                ex,
                "Upstream AI stream rejected request with HTTP {StatusCode}: {Detail}",
                (int)ex.StatusCode!.Value,
                detail
            );
            Response.StatusCode = (int)ex.StatusCode.Value;
            await Response.WriteAsJsonAsync(new { detail, message = detail }, cancellationToken);
        }
        catch (HttpRequestException ex) when (IsClientValidationStatus(ex.StatusCode))
        {
            var detail = ExtractUpstreamDetail(ex.Message);
            _logger.LogWarning(
                ex,
                "Upstream AI stream failed with HTTP {StatusCode}: {Detail}",
                (int)ex.StatusCode!.Value,
                detail
            );
            await WriteEventAsync(
                "error",
                new { status = (int)ex.StatusCode!.Value, message = detail },
                CancellationToken.None
            );
        }
        catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.GatewayTimeout)
        {
            _logger.LogError(ex, "Upstream AI stream timed out.");
            await WriteEventAsync(
                "error",
                new
                {
                    status = StatusCodes.Status504GatewayTimeout,
                    message = "AI service request timed out.",
                },
                CancellationToken.None
            );
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error streaming from upstream AI service.");
            await WriteEventAsync(
                "error",
                new
                {
                    status = StatusCodes.Status503ServiceUnavailable,
                    message = "Upstream AI service is temporarily unavailable.",
                },
                CancellationToken.None
            );
        }
    }

    private static bool IsClientValidationStatus(HttpStatusCode? statusCode)
    {
        return statusCode
            is HttpStatusCode.BadRequest
                or HttpStatusCode.RequestEntityTooLarge
                or HttpStatusCode.UnprocessableEntity;
    }

    private static string ExtractUpstreamDetail(string message)
    {
        if (string.IsNullOrWhiteSpace(message))
        {
            return "Invalid chat request.";
        }

        var candidate = message.Trim();
        const string prefix = "AI service error (";
        if (candidate.StartsWith(prefix, StringComparison.Ordinal))
        {
            var colonIndex = candidate.IndexOf("):", StringComparison.Ordinal);
            if (colonIndex >= 0 && colonIndex + 2 < candidate.Length)
            {
                candidate = candidate[(colonIndex + 2)..].Trim();
            }
        }

        if (candidate.StartsWith('{'))
        {
            try
            {
                using var doc = JsonDocument.Parse(candidate);
                if (
                    doc.RootElement.TryGetProperty("detail", out var detailEl)
                    && detailEl.ValueKind == JsonValueKind.String
                    && !string.IsNullOrWhiteSpace(detailEl.GetString())
                )
                {
                    return detailEl.GetString()!;
                }

                if (
                    doc.RootElement.TryGetProperty("message", out var msgEl)
                    && msgEl.ValueKind == JsonValueKind.String
                    && !string.IsNullOrWhiteSpace(msgEl.GetString())
                )
                {
                    return msgEl.GetString()!;
                }
            }
            catch (JsonException)
            {
                // Keep plain-text candidate when not valid JSON.
            }
        }

        return candidate;
    }

    private async Task WriteSseEventAsync(
        string eventName,
        object payload,
        CancellationToken cancellationToken
    )
    {
        var json = JsonSerializer.Serialize(payload, SseJsonOptions);
        await Response.WriteAsync($"event: {eventName}\ndata: {json}\n\n", cancellationToken);
        await Response.Body.FlushAsync(cancellationToken);
    }
}
