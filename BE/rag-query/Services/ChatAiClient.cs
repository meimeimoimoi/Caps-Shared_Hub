using System.Net;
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
    private readonly ChatDocumentReaderClient? _reader;

    public ChatAiClient(
        HttpClient httpClient,
        ILogger<ChatAiClient> logger,
        ChatDocumentReaderClient? reader = null
    )
    {
        _httpClient = httpClient;
        _logger = logger;
        _reader = reader;
    }

    public async Task<RagQueryDtos.RagQueryResponse> QueryAsync(
        RagQueryDtos.RagQueryRequest request,
        CancellationToken cancellationToken = default
    )
    {
        var (pythonRequest, earlyAnswer) = await PrepareQueryAsync(request, cancellationToken);
        if (earlyAnswer is not null)
            return earlyAnswer;

        _logger.LogInformation(
            "Forwarding query to AI Service. HistoryTurns: {HistoryCount}",
            pythonRequest.History?.Count ?? 0
        );

        using var httpRequest = new HttpRequestMessage(HttpMethod.Post, "api/v1/chat/query")
        {
            Content = JsonContent.Create(pythonRequest),
        };
        HttpResponseMessage response;
        try
        {
            response = await _httpClient.SendAsync(
                httpRequest,
                HttpCompletionOption.ResponseHeadersRead,
                cancellationToken
            );
        }
        catch (TaskCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            _logger.LogError("Request to Python AI service timed out.");
            throw new HttpRequestException(
                "AI service request timed out.",
                null,
                System.Net.HttpStatusCode.GatewayTimeout
            );
        }
        catch (HttpRequestException ex)
        {
            _logger.LogError(
                "Failed to connect to Python AI service. Status={Status}",
                ex.StatusCode
            );
            throw CreateUpstreamException(
                ex.StatusCode ?? System.Net.HttpStatusCode.ServiceUnavailable
            );
        }

        using var responseScope = response;
        if (!response.IsSuccessStatusCode)
        {
            _logger.LogError("AI Service returned HTTP {StatusCode}", response.StatusCode);
            throw CreateUpstreamException(response.StatusCode);
        }

        try
        {
            var pythonResponse = await response.Content.ReadFromJsonAsync<PythonQueryResponse>(
                cancellationToken
            );
            return MapPythonResponse(pythonResponse);
        }
        catch (JsonException)
        {
            throw new InvalidOperationException("AI service returned invalid JSON.");
        }
    }

    public async IAsyncEnumerable<RagStreamEventDto> QueryStreamAsync(
        RagQueryRequest request,
        [EnumeratorCancellation] CancellationToken cancellationToken = default
    )
    {
        var (pythonRequest, earlyAnswer) = await PrepareQueryAsync(request, cancellationToken);
        if (earlyAnswer is not null)
        {
            yield return new RagStreamEventDto("result", Result: earlyAnswer);
            yield break;
        }

        _logger.LogInformation(
            "Forwarding streaming query to AI Service. HistoryTurns: {HistoryCount}",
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
        catch (TaskCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            _logger.LogError("Streaming request to Python AI service timed out.");
            throw new HttpRequestException(
                "AI service request timed out.",
                null,
                System.Net.HttpStatusCode.GatewayTimeout
            );
        }
        catch (HttpRequestException ex)
        {
            _logger.LogError(
                "Failed to connect to Python AI service for streaming. Status={Status}",
                ex.StatusCode
            );
            throw CreateUpstreamException(
                ex.StatusCode ?? System.Net.HttpStatusCode.ServiceUnavailable
            );
        }

        using (response)
        {
            if (!response.IsSuccessStatusCode)
            {
                _logger.LogError(
                    "AI Service stream returned HTTP {StatusCode}",
                    response.StatusCode
                );
                throw CreateUpstreamException(response.StatusCode);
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

    private async Task<(
        PythonQueryRequest Request,
        RagQueryResponse? EarlyAnswer
    )> PrepareQueryAsync(RagQueryRequest request, CancellationToken ct)
    {
        var filtered = BuildPythonRequest(request);
        if (request.Attachments is not { Count: > 0 } files)
            return (filtered, null);

        using var preparation = CancellationTokenSource.CreateLinkedTokenSource(ct);
        preparation.CancelAfter(_httpClient.Timeout);
        try
        {
            using var response = await _httpClient.PostAsJsonAsync(
                "api/v1/chat/scope",
                new PythonScopeRequest(filtered.Question, filtered.UserTaxPeriod, filtered.History),
                preparation.Token
            );
            if (!response.IsSuccessStatusCode)
                throw CreateUpstreamException(response.StatusCode);

            var scope =
                await response.Content.ReadFromJsonAsync<PythonScopeResponse>(preparation.Token)
                ?? throw new InvalidOperationException(
                    "AI service returned an empty scope response."
                );
            if (scope.Answer is { } earlyAnswer)
                return (filtered, MapPythonResponse(earlyAnswer));

            var reader = _reader ?? throw ChatDocumentReaderClient.Unavailable();
            var excerpt = await reader.ReadExcerptAsync(
                _httpClient.BaseAddress,
                ChatPrivacy.Filter(scope.ReaderQuestion ?? filtered.Question),
                files,
                preparation.Token
            );
            return (filtered with { AttachmentExcerpt = excerpt, HasAttachments = true }, null);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw new HttpRequestException(
                "Chat preparation timed out.",
                null,
                HttpStatusCode.GatewayTimeout
            );
        }
        catch (JsonException)
        {
            throw new InvalidOperationException("Chat preparation returned invalid JSON.");
        }
    }

    private static PythonQueryRequest BuildPythonRequest(RagQueryRequest request)
    {
        var question = ChatPrivacy.Filter(request.Question);
        var source = request.History?.ToList() ?? [];
        if (ChatPrivacy.IsTopicSwitch(question))
        {
            source.Clear();
        }
        else
        {
            var change = source.FindLastIndex(turn =>
                turn.Role == "user" && ChatPrivacy.IsTopicSwitch(turn.Content)
            );
            if (change >= 0)
                source = source.Skip(change).ToList();
        }
        var history = source
            .Select(turn => new PythonHistoryTurnDto(
                Role: turn.Role,
                Content: ChatPrivacy.Filter(turn.Content),
                PeriodStart: turn.PeriodStart,
                PeriodEnd: turn.PeriodEnd
            ))
            .Where(turn => turn.Content.Length > 0)
            .TakeLast(24)
            .Select(turn =>
                turn.Content.Length <= 600 ? turn : turn with { Content = turn.Content[..600] }
            )
            .ToList();

        return new PythonQueryRequest(
            Question: question.Length > 0 ? question : "[đã ẩn]",
            UserTaxPeriod: request.UserTaxPeriod,
            History: history is { Count: > 0 } ? history : null
        );
    }

    private static HttpRequestException CreateUpstreamException(
        System.Net.HttpStatusCode statusCode
    ) => new(SafeErrorMessage(statusCode), null, statusCode);

    private static string SafeErrorMessage(System.Net.HttpStatusCode statusCode) =>
        statusCode switch
        {
            System.Net.HttpStatusCode.BadRequest => "Invalid chat attachment.",
            System.Net.HttpStatusCode.RequestEntityTooLarge =>
                "Chat attachments exceed the size limit.",
            System.Net.HttpStatusCode.UnprocessableEntity => "Chat attachment could not be read.",
            _ => "AI service request failed.",
        };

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
        try
        {
            return ParseSsePayload(eventName, rawData);
        }
        catch (JsonException)
        {
            throw new InvalidOperationException("AI service stream returned invalid JSON.");
        }
    }

    private static RagStreamEventDto? ParseSsePayload(string? eventName, string rawData)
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
            var status =
                doc.RootElement.TryGetProperty("status", out var statusEl)
                && statusEl.TryGetInt32(out var statusCode)
                    ? statusCode
                    : StatusCodes.Status503ServiceUnavailable;
            return new RagStreamEventDto(
                "error",
                ErrorMessage: SafeErrorMessage((System.Net.HttpStatusCode)status),
                ErrorStatus: status
            );
        }

        return null;
    }
}
