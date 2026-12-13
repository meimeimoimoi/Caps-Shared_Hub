using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using Caps.RagQuery.Dtos;
using Caps.RagQuery.Services.Interfaces;
using static Caps.RagQuery.Dtos.PythonAiDtos;
using static Caps.RagQuery.Dtos.RagQueryDtos;

namespace Caps.RagQuery.Services;

public class ChatAiClient : IChatAiClient
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
    };

    private readonly HttpClient _httpClient;
    private readonly ILogger<ChatAiClient> _logger;

    public ChatAiClient(HttpClient httpClient, ILogger<ChatAiClient> logger)
    {
        _httpClient = httpClient;
        _logger = logger;
    }

    public async Task<RagQueryDtos.RagQueryResponse> QueryAsync(
        RagQueryDtos.RagQueryRequest request,
        CancellationToken cancellationToken = default
    )
    {
        var pythonRequest = BuildPythonRequest(request);

        _logger.LogInformation(
            "Forwarding query to AI Service. TaxPeriod: {TaxPeriod}, HistoryTurns: {HistoryCount}",
            request.UserTaxPeriod,
            pythonRequest.History?.Count ?? 0
        );

        HttpResponseMessage response;
        try
        {
            response = await _httpClient.PostAsJsonAsync(
                "api/v1/chat/query",
                pythonRequest,
                cancellationToken
            );
        }
        catch (TaskCanceledException ex) when (!cancellationToken.IsCancellationRequested)
        {
            _logger.LogError(ex, "Request to Python AI service timed out.");
            throw new HttpRequestException(
                "AI service request timed out.",
                ex,
                System.Net.HttpStatusCode.GatewayTimeout
            );
        }
        catch (HttpRequestException ex)
        {
            _logger.LogError(ex, "Failed to connect to Python AI service.");
            throw;
        }

        if (!response.IsSuccessStatusCode)
        {
            var rawError = await response.Content.ReadAsStringAsync(cancellationToken);
            _logger.LogError(
                "AI Service returned HTTP {StatusCode}: {ErrorBody}",
                response.StatusCode,
                rawError
            );
            throw CreateUpstreamException(response.StatusCode, rawError);
        }

        var pythonResponse = await response.Content.ReadFromJsonAsync<PythonQueryResponse>(
            cancellationToken
        );
        return MapPythonResponse(pythonResponse);
    }

    public async IAsyncEnumerable<RagStreamEventDto> QueryStreamAsync(
        RagQueryRequest request,
        [EnumeratorCancellation] CancellationToken cancellationToken = default
    )
    {
        var pythonRequest = BuildPythonRequest(request);

        _logger.LogInformation(
            "Forwarding streaming query to AI Service. TaxPeriod: {TaxPeriod}, HistoryTurns: {HistoryCount}",
            request.UserTaxPeriod,
            pythonRequest.History?.Count ?? 0
        );

        using var httpRequest = new HttpRequestMessage(HttpMethod.Post, "api/v1/chat/query/stream")
        {
            Content = JsonContent.Create(pythonRequest),
        };
        httpRequest.Headers.Accept.ParseAdd("text/event-stream");

        HttpResponseMessage response;
        try
        {
            response = await _httpClient.SendAsync(
                httpRequest,
                HttpCompletionOption.ResponseHeadersRead,
                cancellationToken
            );
        }
        catch (TaskCanceledException ex) when (!cancellationToken.IsCancellationRequested)
        {
            _logger.LogError(ex, "Streaming request to Python AI service timed out.");
            throw new HttpRequestException(
                "AI service request timed out.",
                ex,
                System.Net.HttpStatusCode.GatewayTimeout
            );
        }
        catch (HttpRequestException ex)
        {
            _logger.LogError(ex, "Failed to connect to Python AI service for streaming.");
            throw;
        }

        using (response)
        {
            if (!response.IsSuccessStatusCode)
            {
                var rawError = await response.Content.ReadAsStringAsync(cancellationToken);
                _logger.LogError(
                    "AI Service stream returned HTTP {StatusCode}: {ErrorBody}",
                    response.StatusCode,
                    rawError
                );
                throw CreateUpstreamException(response.StatusCode, rawError);
            }

            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
            using var reader = new StreamReader(stream, Encoding.UTF8);

            string? currentEvent = null;
            var dataBuilder = new StringBuilder();

            while (!reader.EndOfStream)
            {
                var line = await reader.ReadLineAsync(cancellationToken);
                if (line is null)
                {
                    break;
                }

                if (line.Length == 0)
                {
                    var parsed = ParseSseEvent(currentEvent, dataBuilder.ToString());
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
                var trailing = ParseSseEvent(currentEvent, dataBuilder.ToString());
                if (trailing is not null)
                {
                    yield return trailing;
                }
            }
        }
    }

    private static PythonQueryRequest BuildPythonRequest(RagQueryRequest request)
    {
        List<PythonHistoryTurnDto>? history = request.History is { Count: > 0 }
            ? request
                .History.Select(turn => new PythonHistoryTurnDto(
                    Role: turn.Role,
                    Content: turn.Content,
                    PeriodStart: turn.PeriodStart,
                    PeriodEnd: turn.PeriodEnd
                ))
                .ToList()
            : null;

        PythonBusinessContextDto? businessContext = null;
        if (request.BusinessContext is { } ctx)
        {
            var defaultPeriodStart = NormalizeOptionalText(ctx.DefaultPeriodStart);
            var defaultPeriodEnd = NormalizeOptionalText(ctx.DefaultPeriodEnd);
            var revenueTier = NormalizeOptionalText(ctx.RevenueTier);
            var businessSector = NormalizeOptionalText(ctx.BusinessSector);

            if (
                defaultPeriodStart is not null
                || defaultPeriodEnd is not null
                || revenueTier is not null
                || businessSector is not null
            )
            {
                businessContext = new PythonBusinessContextDto(
                    DefaultPeriodStart: defaultPeriodStart,
                    DefaultPeriodEnd: defaultPeriodEnd,
                    RevenueTier: revenueTier,
                    BusinessSector: businessSector
                );
            }
        }

        List<PythonChatAttachmentDto>? attachments = request.Attachments is { Count: > 0 }
            ? request
                .Attachments.Select(a => new PythonChatAttachmentDto(
                    FileName: a.FileName,
                    ContentType: NormalizeOptionalText(a.ContentType),
                    ContentBase64: a.ContentBase64
                ))
                .ToList()
            : null;

        return new PythonQueryRequest(
            Question: request.Question,
            UserTaxPeriod: request.UserTaxPeriod,
            History: history,
            BusinessContext: businessContext,
            Attachments: attachments
        );
    }

    private static string? NormalizeOptionalText(string? value)
    {
        return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    }

    private static HttpRequestException CreateUpstreamException(
        System.Net.HttpStatusCode statusCode,
        string rawError
    )
    {
        if (
            statusCode
            is System.Net.HttpStatusCode.BadRequest
                or System.Net.HttpStatusCode.RequestEntityTooLarge
                or System.Net.HttpStatusCode.UnprocessableEntity
        )
        {
            var detail = ExtractErrorDetail(rawError, statusCode);
            return new HttpRequestException(detail, null, statusCode);
        }

        return new HttpRequestException(
            $"AI service error (HTTP {statusCode}): {rawError}",
            null,
            statusCode
        );
    }

    private static string ExtractErrorDetail(string rawError, System.Net.HttpStatusCode statusCode)
    {
        if (!string.IsNullOrWhiteSpace(rawError))
        {
            try
            {
                using var doc = JsonDocument.Parse(rawError);
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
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
            }
            catch (JsonException)
            {
                // Fall back to the raw body when upstream did not return JSON.
            }

            return rawError.Trim();
        }

        return $"AI service error (HTTP {(int)statusCode}).";
    }

    private static RagQueryResponse MapPythonResponse(PythonQueryResponse? pythonResponse)
    {
        if (
            pythonResponse is null
            || string.IsNullOrWhiteSpace(pythonResponse.ScopeResult)
            || string.IsNullOrWhiteSpace(pythonResponse.AnswerStatus)
            || string.IsNullOrWhiteSpace(pythonResponse.Answer)
        )
        {
            throw new InvalidOperationException(
                "Received incomplete response payload from Python AI service."
            );
        }

        // Map snake_case Python response to C# PascalCase response.
        var citations =
            pythonResponse
                .Citations?.Select(c => new CitationDto(
                    Article: c.Article,
                    Clause: c.Clause,
                    Point: c.Point,
                    DocNumber: c.DocumentNumber ?? string.Empty,
                    DocTitle: c.DocTitle ?? c.DocumentNumber ?? string.Empty,
                    Text: c.Text,
                    EffectiveFrom: c.EffectiveFrom,
                    EffectiveTo: c.EffectiveTo
                ))
                .ToList()
            ?? [];

        var suggestedActions =
            pythonResponse
                .SuggestedActions?.Where(a =>
                    !string.IsNullOrWhiteSpace(a.Type) && !string.IsNullOrWhiteSpace(a.Label)
                )
                .Select(a => new SuggestedActionDto(
                    Type: a.Type,
                    Label: a.Label,
                    Metadata: a.Metadata
                ))
                .ToList()
            ?? [];

        return new RagQueryResponse(
            ScopeResult: pythonResponse.ScopeResult,
            AnswerStatus: pythonResponse.AnswerStatus,
            PeriodStart: pythonResponse.PeriodStart,
            PeriodEnd: pythonResponse.PeriodEnd,
            Answer: pythonResponse.Answer,
            Citations: citations,
            SuggestedActions: suggestedActions
        );
    }

    private static RagStreamEventDto? ParseSseEvent(string? eventName, string rawData)
    {
        if (string.IsNullOrWhiteSpace(rawData))
        {
            return null;
        }

        var normalized = string.IsNullOrWhiteSpace(eventName)
            ? "message"
            : eventName.Trim().ToLowerInvariant();

        if (normalized == "stage")
        {
            using var doc = JsonDocument.Parse(rawData);
            var stage = doc.RootElement.TryGetProperty("stage", out var stageEl)
                ? stageEl.GetString()
                : null;
            return string.IsNullOrWhiteSpace(stage)
                ? null
                : new RagStreamEventDto("stage", Stage: stage);
        }

        if (normalized == "result")
        {
            var pythonResponse = JsonSerializer.Deserialize<PythonQueryResponse>(
                rawData,
                JsonOptions
            );
            return new RagStreamEventDto("result", Result: MapPythonResponse(pythonResponse));
        }

        if (normalized == "error")
        {
            using var doc = JsonDocument.Parse(rawData);
            var detail = doc.RootElement.TryGetProperty("detail", out var detailEl)
                ? detailEl.GetString()
                : "AI chat service error.";
            var status =
                doc.RootElement.TryGetProperty("status", out var statusEl)
                && statusEl.TryGetInt32(out var statusCode)
                    ? statusCode
                    : StatusCodes.Status503ServiceUnavailable;
            return new RagStreamEventDto("error", ErrorMessage: detail, ErrorStatus: status);
        }

        return null;
    }
}
