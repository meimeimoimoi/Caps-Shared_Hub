using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain.Exceptions;
using Microsoft.Extensions.Logging;
using static Caps.Workflow.Application.AiChat.DTOs.ChatDtos;

namespace Caps.Workflow.Infrastructure.Clients;

/// <summary>HTTP client adapter for querying the internal RAG service.</summary>
public sealed class RagQueryClient(HttpClient httpClient, ILogger<RagQueryClient> logger)
    : IRagQueryClient
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
    };

    public async Task<RagQueryResponse> QueryAsync(
        RagQueryRequest request,
        CancellationToken ct = default
    )
    {
        var payload = BuildPayload(request);

        HttpResponseMessage response;
        try
        {
            response = await httpClient.PostAsJsonAsync(
                "/api/v1/internal/rag/query",
                payload,
                JsonOptions,
                ct
            );
        }
        catch (Exception ex)
            when (ex is HttpRequestException or TaskCanceledException or OperationCanceledException)
        {
            logger.LogError(
                ex,
                "Failed to contact RAG query service for conversation {ConversationId}",
                request.ConversationId
            );
            throw WorkflowErrors.RagQueryFailed();
        }

        if (!response.IsSuccessStatusCode)
        {
            var errorBody = await response.Content.ReadAsStringAsync(ct);
            logger.LogError(
                "RAG query service returned HTTP {StatusCode} for conversation {ConversationId}: {ErrorBody}",
                (int)response.StatusCode,
                request.ConversationId,
                errorBody
            );
            throw CreateUpstreamException(response.StatusCode, errorBody);
        }

        RagQueryRawResponse? result;
        try
        {
            result = await response.Content.ReadFromJsonAsync<RagQueryRawResponse>(JsonOptions, ct);
        }
        catch (JsonException ex)
        {
            logger.LogError(
                ex,
                "RAG query service returned invalid JSON for conversation {ConversationId}",
                request.ConversationId
            );
            throw WorkflowErrors.RagQueryFailed();
        }

        return MapRawResponse(result, request.ConversationId);
    }

    public async IAsyncEnumerable<RagStreamEvent> QueryStreamAsync(
        RagQueryRequest request,
        [EnumeratorCancellation] CancellationToken ct = default
    )
    {
        var payload = BuildPayload(request);
        using var httpRequest = new HttpRequestMessage(
            HttpMethod.Post,
            "/api/v1/internal/rag/query/stream"
        )
        {
            Content = JsonContent.Create(payload, options: JsonOptions),
        };
        httpRequest.Headers.Accept.ParseAdd("text/event-stream");

        HttpResponseMessage response;
        try
        {
            response = await httpClient.SendAsync(
                httpRequest,
                HttpCompletionOption.ResponseHeadersRead,
                ct
            );
        }
        catch (Exception ex)
            when (ex is HttpRequestException or TaskCanceledException or OperationCanceledException)
        {
            logger.LogError(
                ex,
                "Failed to contact RAG query stream for conversation {ConversationId}",
                request.ConversationId
            );
            throw WorkflowErrors.RagQueryFailed();
        }

        using (response)
        {
            if (!response.IsSuccessStatusCode)
            {
                var errorBody = await response.Content.ReadAsStringAsync(ct);
                logger.LogError(
                    "RAG query stream returned HTTP {StatusCode} for conversation {ConversationId}: {ErrorBody}",
                    (int)response.StatusCode,
                    request.ConversationId,
                    errorBody
                );
                throw CreateUpstreamException(response.StatusCode, errorBody);
            }

            await using var stream = await response.Content.ReadAsStreamAsync(ct);
            using var reader = new StreamReader(stream, Encoding.UTF8);

            string? currentEvent = null;
            var dataBuilder = new StringBuilder();

            while (!reader.EndOfStream)
            {
                var line = await reader.ReadLineAsync(ct);
                if (line is null)
                {
                    break;
                }

                if (line.Length == 0)
                {
                    var parsed = ParseSseEvent(
                        currentEvent,
                        dataBuilder.ToString(),
                        request.ConversationId
                    );
                    currentEvent = null;
                    dataBuilder.Clear();
                    if (parsed is not null)
                    {
                        yield return parsed;
                    }
                    continue;
                }

                if (line.StartsWith("event:", StringComparison.OrdinalIgnoreCase))
                {
                    currentEvent = line["event:".Length..].Trim();
                }
                else if (line.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
                {
                    if (dataBuilder.Length > 0)
                    {
                        dataBuilder.Append('\n');
                    }
                    dataBuilder.Append(line["data:".Length..].TrimStart());
                }
            }

            if (dataBuilder.Length > 0)
            {
                var trailing = ParseSseEvent(
                    currentEvent,
                    dataBuilder.ToString(),
                    request.ConversationId
                );
                if (trailing is not null)
                {
                    yield return trailing;
                }
            }
        }
    }

    private static object BuildPayload(RagQueryRequest request)
    {
        var question = string.IsNullOrWhiteSpace(request.Clarification)
            ? request.Query
            : $"{request.Query}\nClarification: {request.Clarification}";

        var periodStartStr = request.PeriodStart?.ToString(
            "yyyy-MM-dd",
            CultureInfo.InvariantCulture
        );
        var periodEndStr = request.PeriodEnd?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

        var userTaxPeriod =
            periodStartStr is not null || periodEndStr is not null
                ? $"{periodStartStr}..{periodEndStr}"
                : null;

        var history = request.History is { Count: > 0 }
            ? request
                .History.Select(h => new
                {
                    role = h.Role,
                    content = h.Content,
                    periodStart = h.PeriodStart?.ToString(
                        "yyyy-MM-dd",
                        CultureInfo.InvariantCulture
                    ),
                    periodEnd = h.PeriodEnd?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                })
                .ToArray()
            : null;

        var businessContext = request.BusinessContext is { } ctx
            ? new
            {
                defaultPeriodStart = ctx.DefaultPeriodStart?.ToString(
                    "yyyy-MM-dd",
                    CultureInfo.InvariantCulture
                ),
                defaultPeriodEnd = ctx.DefaultPeriodEnd?.ToString(
                    "yyyy-MM-dd",
                    CultureInfo.InvariantCulture
                ),
                revenueTier = ctx.RevenueTier,
                businessSector = ctx.BusinessSector,
            }
            : null;

        var attachments = request.Attachments is { Count: > 0 }
            ? request
                .Attachments.Select(a => new
                {
                    fileName = a.FileName,
                    contentType = a.ContentType,
                    contentBase64 = a.ContentBase64,
                })
                .ToArray()
            : null;

        return new
        {
            question,
            userTaxPeriod,
            conversation_id = request.ConversationId,
            query = request.Query,
            clarification = request.Clarification,
            period_start = periodStartStr,
            period_end = periodEndStr,
            history,
            businessContext,
            attachments,
        };
    }

    private static AppException CreateUpstreamException(HttpStatusCode statusCode, string errorBody)
    {
        if (
            statusCode
            is HttpStatusCode.BadRequest
                or HttpStatusCode.RequestEntityTooLarge
                or HttpStatusCode.UnprocessableEntity
        )
        {
            var detail = ExtractErrorDetail(errorBody);
            return WorkflowErrors.InvalidChatAttachment(detail);
        }

        return WorkflowErrors.RagQueryFailed();
    }

    private static string ExtractErrorDetail(string errorBody)
    {
        if (!string.IsNullOrWhiteSpace(errorBody))
        {
            try
            {
                using var doc = JsonDocument.Parse(errorBody);
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
                    if (
                        TryGetNonEmptyString(doc.RootElement, "detail", out var detail)
                        || TryGetNonEmptyString(doc.RootElement, "message", out detail)
                        || TryGetNonEmptyString(doc.RootElement, "title", out detail)
                    )
                    {
                        return detail;
                    }
                }
            }
            catch (JsonException)
            {
                // Fall back to plain text body when upstream did not return JSON.
            }

            return errorBody.Trim();
        }

        return "Invalid chat attachment.";
    }

    private static bool TryGetNonEmptyString(
        JsonElement element,
        string propertyName,
        out string value
    )
    {
        if (
            element.TryGetProperty(propertyName, out var prop)
            && prop.ValueKind == JsonValueKind.String
        )
        {
            var raw = prop.GetString();
            if (!string.IsNullOrWhiteSpace(raw))
            {
                value = raw.Trim();
                return true;
            }
        }

        value = string.Empty;
        return false;
    }

    private RagQueryResponse MapRawResponse(RagQueryRawResponse? result, Guid conversationId)
    {
        if (result is null)
        {
            logger.LogError(
                "RAG query service returned an empty payload for conversation {ConversationId}",
                conversationId
            );
            throw WorkflowErrors.RagQueryFailed();
        }

        var content = result.Content ?? result.Answer;
        if (
            string.IsNullOrWhiteSpace(result.ScopeResult)
            || string.IsNullOrWhiteSpace(result.AnswerStatus)
            || string.IsNullOrWhiteSpace(content)
        )
        {
            logger.LogError(
                "RAG query service returned incomplete response for conversation {ConversationId}. ScopeResult='{ScopeResult}', AnswerStatus='{AnswerStatus}', HasContent={HasContent}",
                conversationId,
                result.ScopeResult,
                result.AnswerStatus,
                !string.IsNullOrWhiteSpace(content)
            );
            throw WorkflowErrors.RagQueryFailed();
        }

        var suggestedActions =
            result
                .SuggestedActions?.Where(a =>
                    !string.IsNullOrWhiteSpace(a.Type) && !string.IsNullOrWhiteSpace(a.Label)
                )
                .ToList()
            ?? [];

        return new RagQueryResponse(
            content,
            result.ScopeResult,
            result.AnswerStatus,
            result.PeriodStart,
            result.PeriodEnd,
            result.Citations ?? [],
            suggestedActions
        );
    }

    private RagStreamEvent? ParseSseEvent(string? eventName, string rawData, Guid conversationId)
    {
        if (string.IsNullOrWhiteSpace(rawData))
        {
            return null;
        }

        var normalized = string.IsNullOrWhiteSpace(eventName)
            ? "message"
            : eventName.Trim().ToLowerInvariant();

        try
        {
            if (normalized == "stage")
            {
                using var doc = JsonDocument.Parse(rawData);
                var stage = doc.RootElement.TryGetProperty("stage", out var stageEl)
                    ? stageEl.GetString()
                    : null;
                return string.IsNullOrWhiteSpace(stage)
                    ? null
                    : new RagStreamEvent("stage", Stage: stage);
            }

            if (normalized == "result")
            {
                var raw = JsonSerializer.Deserialize<RagQueryRawResponse>(rawData, JsonOptions);
                return new RagStreamEvent("result", Result: MapRawResponse(raw, conversationId));
            }

            if (normalized == "error")
            {
                using var doc = JsonDocument.Parse(rawData);
                if (
                    !TryGetNonEmptyString(doc.RootElement, "message", out var message)
                    && !TryGetNonEmptyString(doc.RootElement, "detail", out message)
                )
                {
                    message = "RAG query stream failed.";
                }

                int? status =
                    doc.RootElement.TryGetProperty("status", out var statusEl)
                    && statusEl.TryGetInt32(out var statusCode)
                        ? statusCode
                        : null;

                return new RagStreamEvent("error", ErrorMessage: message, ErrorStatus: status);
            }
        }
        catch (JsonException ex)
        {
            logger.LogError(
                ex,
                "RAG query stream returned invalid JSON for conversation {ConversationId}",
                conversationId
            );
            throw WorkflowErrors.RagQueryFailed();
        }

        return null;
    }

    private sealed record RagQueryRawResponse(
        string? Content,
        string? Answer,
        string? ScopeResult,
        string? AnswerStatus,
        DateOnly? PeriodStart,
        DateOnly? PeriodEnd,
        List<CitationDto>? Citations,
        List<SuggestedActionDto>? SuggestedActions = null
    );
}
