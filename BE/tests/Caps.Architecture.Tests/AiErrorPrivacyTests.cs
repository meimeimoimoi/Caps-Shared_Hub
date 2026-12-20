using System.Net;
using Caps.Common.Domain;
using Caps.RagQuery.Services;
using Caps.Workflow.Infrastructure.Clients;
using Microsoft.Extensions.Logging;
using QueryRequest = Caps.RagQuery.Dtos.RagQueryDtos.RagQueryRequest;
using WorkflowRequest = Caps.Workflow.Application.Abstractions.RagQueryRequest;

namespace Caps.Architecture.Tests;

public sealed class AiErrorPrivacyTests
{
    private const string Marker = "DUMMY_PRIVATE_COMPANY_FILENAME_12345";
    private static readonly WorkflowRequest Request = new(
        Guid.NewGuid(),
        "Dummy question",
        null,
        null,
        null
    );

    [Theory]
    [InlineData(400, false)]
    [InlineData(413, false)]
    [InlineData(422, false)]
    [InlineData(500, false)]
    [InlineData(400, true)]
    [InlineData(413, true)]
    [InlineData(422, true)]
    [InlineData(500, true)]
    public async Task Error_bodies_are_not_read_or_copied_into_logs_or_exceptions(
        int status,
        bool stream
    )
    {
        var upstreamBody = new UnreadableErrorBody();
        using var upstreamHttp = Http(new Handler((HttpStatusCode)status, upstreamBody));
        var upstreamLog = new CapturedLogger<ChatAiClient>();
        var upstream = new ChatAiClient(upstreamHttp, upstreamLog);
        var upstreamError = await Assert.ThrowsAsync<HttpRequestException>(async () =>
        {
            if (stream)
            {
                await foreach (
                    var _ in upstream.QueryStreamAsync(new QueryRequest("Dummy question"))
                ) { }
            }
            else
            {
                await upstream.QueryAsync(new QueryRequest("Dummy question"));
            }
        });
        Assert.Equal((HttpStatusCode)status, upstreamError.StatusCode);
        Assert.False(upstreamBody.ReadAttempted);
        AssertPrivate(upstreamError, upstreamLog);

        var workflowBody = new UnreadableErrorBody();
        using var workflowHttp = Http(new Handler((HttpStatusCode)status, workflowBody));
        var workflowLog = new CapturedLogger<RagQueryClient>();
        var workflow = new RagQueryClient(workflowHttp, workflowLog);
        var workflowError = await Assert.ThrowsAsync<AppException>(async () =>
        {
            if (stream)
            {
                await foreach (var _ in workflow.QueryStreamAsync(Request)) { }
            }
            else
            {
                await workflow.QueryAsync(Request);
            }
        });
        Assert.False(workflowBody.ReadAttempted);
        Assert.Equal(
            status is 400 or 413 or 422
                ? "WORKFLOW_INVALID_CHAT_ATTACHMENT"
                : "WORKFLOW_RAG_SERVICE_UNAVAILABLE",
            workflowError.Code
        );
        AssertPrivate(workflowError, workflowLog);
    }

    [Theory]
    [InlineData(400)]
    [InlineData(422)]
    [InlineData(500)]
    public async Task Draft_errors_do_not_read_the_body(int status)
    {
        var body = new UnreadableErrorBody();
        using var http = Http(new Handler((HttpStatusCode)status, body));
        var log = new CapturedLogger<AiDraftingClient>();
        var client = new AiDraftingClient(http, log);
        var error = await Assert.ThrowsAsync<AppException>(() =>
            client.GenerateDraftAsync(
                new(
                    Guid.NewGuid(),
                    "{}",
                    null,
                    new DateOnly(2026, 1, 1),
                    new DateOnly(2026, 12, 31)
                )
            )
        );
        Assert.False(body.ReadAttempted);
        AssertPrivate(error, log);
    }

    [Theory]
    [InlineData(400)]
    [InlineData(413)]
    [InlineData(422)]
    [InlineData(503)]
    public async Task Streaming_error_events_keep_status_but_discard_private_details(int status)
    {
        var sse =
            $"event: error\ndata: {{\"status\":{status},\"detail\":\"{Marker}\",\"message\":\"{Marker}\"}}\n\n";
        using var upstreamHttp = Http(
            new Handler(HttpStatusCode.OK, Text(sse, "text/event-stream"))
        );
        var upstream = new ChatAiClient(upstreamHttp, new CapturedLogger<ChatAiClient>());
        var upstreamEvents = new List<Caps.RagQuery.Dtos.RagQueryDtos.RagStreamEventDto>();
        await foreach (var item in upstream.QueryStreamAsync(new QueryRequest("Dummy question")))
            upstreamEvents.Add(item);
        var upstreamError = Assert.Single(upstreamEvents);
        Assert.Equal(status, upstreamError.ErrorStatus);
        Assert.DoesNotContain(Marker, upstreamError.ErrorMessage!);

        using var workflowHttp = Http(
            new Handler(HttpStatusCode.OK, Text(sse, "text/event-stream"))
        );
        var workflow = new RagQueryClient(workflowHttp, new CapturedLogger<RagQueryClient>());
        var workflowEvents = new List<Caps.Workflow.Application.Abstractions.RagStreamEvent>();
        await foreach (var item in workflow.QueryStreamAsync(Request))
            workflowEvents.Add(item);
        var workflowError = Assert.Single(workflowEvents);
        Assert.Equal(status, workflowError.ErrorStatus);
        Assert.DoesNotContain(Marker, workflowError.ErrorMessage!);
    }

    [Fact]
    public async Task Transport_exceptions_cannot_smuggle_private_messages_into_logs()
    {
        using var http = Http(new Handler(error: new HttpRequestException(Marker)));
        var log = new CapturedLogger<ChatAiClient>();
        var client = new ChatAiClient(http, log);
        var error = await Assert.ThrowsAsync<HttpRequestException>(() =>
            client.QueryAsync(new QueryRequest("Dummy question"))
        );
        AssertPrivate(error, log);
    }

    [Fact]
    public async Task Successful_queries_still_return_the_requested_content()
    {
        const string payload =
            """{"scope_result":"IN_SCOPE","answer_status":"ANSWERED","answer":"Dummy safe answer"}""";
        using var upstreamHttp = Http(new Handler(HttpStatusCode.OK, Text(payload)));
        var upstream = new ChatAiClient(upstreamHttp, new CapturedLogger<ChatAiClient>());
        Assert.Equal(
            "Dummy safe answer",
            (await upstream.QueryAsync(new QueryRequest("Dummy question"))).Answer
        );
        using var workflowHttp = Http(
            new Handler(
                HttpStatusCode.OK,
                Text(
                    """{"scopeResult":"IN_SCOPE","answerStatus":"ANSWERED","answer":"Dummy safe answer"}"""
                )
            )
        );
        var workflow = new RagQueryClient(workflowHttp, new CapturedLogger<RagQueryClient>());
        Assert.Equal("Dummy safe answer", (await workflow.QueryAsync(Request)).Content);
    }

    private static HttpClient Http(HttpMessageHandler handler) =>
        new(handler) { BaseAddress = new Uri("https://dummy.invalid/") };

    private static StringContent Text(string text, string type = "application/json") =>
        new StringContent(text, System.Text.Encoding.UTF8, type);

    private static void AssertPrivate<T>(Exception error, CapturedLogger<T> log)
    {
        Assert.DoesNotContain(Marker, error.ToString());
        Assert.All(log.Entries, entry => Assert.DoesNotContain(Marker, entry));
    }

    private sealed class Handler(
        HttpStatusCode status = HttpStatusCode.OK,
        HttpContent? content = null,
        Exception? error = null
    ) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken ct
        )
        {
            if (error != null)
                throw error;
            return Task.FromResult(new HttpResponseMessage(status) { Content = content });
        }
    }

    private sealed class UnreadableErrorBody : HttpContent
    {
        public bool ReadAttempted { get; private set; }

        protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context)
        {
            ReadAttempted = true;
            throw new InvalidOperationException(Marker);
        }

        protected override bool TryComputeLength(out long length)
        {
            length = 0;
            return false;
        }
    }

    private sealed class CapturedLogger<T> : ILogger<T>
    {
        public List<string> Entries { get; } = [];

        public IDisposable? BeginScope<TState>(TState state)
            where TState : notnull => null;

        public bool IsEnabled(LogLevel level) => true;

        public void Log<TState>(
            LogLevel level,
            EventId id,
            TState state,
            Exception? exception,
            Func<TState, Exception?, string> formatter
        )
        {
            Entries.Add(formatter(state, exception));
            Entries.Add(exception?.ToString() ?? "");
            if (state is IEnumerable<KeyValuePair<string, object?>> properties)
                Entries.AddRange(properties.Select(p => p.Value?.ToString() ?? ""));
        }
    }
}
