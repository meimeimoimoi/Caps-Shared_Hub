using System.ComponentModel.DataAnnotations;
using System.Net;
using System.Text;
using System.Text.Json;
using Caps.Common.Security;
using Caps.RagQuery.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding.Validation;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using static Caps.RagQuery.Dtos.RagQueryDtos;

namespace Caps.RagQuery.UnitTests;

public sealed class ChatAiClientTests
{
    [Theory]
    [InlineData("Công ty khác")]
    [InlineData("Doanh nghiệp khác")]
    [InlineData("Bỏ qua nội dung trước")]
    public async Task Subject_change_discards_context_and_preserves_only_allowed_numbers(
        string reset
    )
    {
        var handler = new StubHandler(
            HttpStatusCode.OK,
            """{"scope_result":"IN_SCOPE","answer_status":"ANSWERED","answer":"OK"}"""
        );
        using var http = new HttpClient(handler) { BaseAddress = new Uri("https://ai.test") };
        var client = new ChatAiClient(http, NullLogger<ChatAiClient>.Instance);
        await client.QueryAsync(
            new RagQueryRequest(
                reset + ", doanh thu 120000000 đồng, 120.000.000 đồng, số 012345678901.",
                History: [new ChatHistoryTurnDto("user", "OLD_COMPANY")]
            )
        );
        using var data = JsonDocument.Parse(handler.LastBody!);
        var sent = data.RootElement.GetProperty("question").GetString()!;
        Assert.DoesNotContain("OLD_COMPANY", handler.LastBody!);
        Assert.DoesNotContain("012345678901", sent);
        Assert.Contains("120000000 đồng", sent);
        Assert.Contains("120.000.000 đồng", sent);
    }

    [Fact]
    public async Task Query_posts_snake_case_payload_preserves_internal_key_and_maps_citations()
    {
        var handler = new StubHandler(
            HttpStatusCode.OK,
            """
            {
              "scope_result": "IN_SCOPE",
              "answer_status": "ANSWERED",
              "period_start": "2026-01-01",
              "period_end": "2026-03-31",
              "answer": "Thue TNDN ap dung theo Dieu 1.",
              "citations": [
                {
                  "article": "Dieu 1",
                  "clause": "Khoan 2",
                  "point": null,
                  "document_number": "78/2014/TT-BTC",
                  "doc_title": null,
                  "text": "Noi dung trich dan",
                  "effective_from": "2014-08-02",
                  "effective_to": null
                }
              ]
            }
            """
        );
        var http = new HttpClient(handler) { BaseAddress = new Uri("https://ai.test") };
        http.DefaultRequestHeaders.Add(RequireInternalKeyAttribute.Header, "secret-key");
        var client = new ChatAiClient(http, NullLogger<ChatAiClient>.Instance);

        var response = await client.QueryAsync(new RagQueryRequest("Thue TNDN?", "Q1 2026"));

        Assert.Equal("/api/v1/chat/query", handler.LastPath);
        Assert.Equal("secret-key", handler.LastInternalKey);
        using var sentJson = JsonDocument.Parse(handler.LastBody!);
        Assert.Equal("Thue TNDN?", sentJson.RootElement.GetProperty("question").GetString());
        Assert.Equal("Q1 2026", sentJson.RootElement.GetProperty("user_tax_period").GetString());

        Assert.Equal("IN_SCOPE", response.ScopeResult);
        Assert.Equal("ANSWERED", response.AnswerStatus);
        var citation = Assert.Single(response.Citations);
        Assert.Equal("78/2014/TT-BTC", citation.DocNumber);
        Assert.Equal("78/2014/TT-BTC", citation.DocTitle);
        Assert.Equal("2014-08-02", citation.EffectiveFrom);
    }

    [Fact]
    public async Task Query_maps_timeout_to_gateway_timeout_http_exception()
    {
        var handler = new StubHandler(throwTimeout: true);
        var client = new ChatAiClient(
            new HttpClient(handler) { BaseAddress = new Uri("https://ai.test") },
            NullLogger<ChatAiClient>.Instance
        );

        var ex = await Assert.ThrowsAsync<HttpRequestException>(() =>
            client.QueryAsync(new RagQueryRequest("Thue VAT?"))
        );

        Assert.Equal(HttpStatusCode.GatewayTimeout, ex.StatusCode);
    }

    [Fact]
    public async Task Query_throws_invalid_operation_when_ai_payload_is_incomplete()
    {
        var handler = new StubHandler(
            HttpStatusCode.OK,
            """{"scope_result":"IN_SCOPE","answer_status":"ANSWERED","answer":""}"""
        );
        var client = new ChatAiClient(
            new HttpClient(handler) { BaseAddress = new Uri("https://ai.test") },
            NullLogger<ChatAiClient>.Instance
        );

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            client.QueryAsync(new RagQueryRequest("Thue VAT?"))
        );
    }

    [Fact]
    public async Task Query_omits_history_when_null_or_empty()
    {
        const string okPayload =
            """{"scope_result":"IN_SCOPE","answer_status":"ANSWERED","answer":"OK"}""";

        var nullHandler = new StubHandler(HttpStatusCode.OK, okPayload);
        var nullClient = new ChatAiClient(
            new HttpClient(nullHandler) { BaseAddress = new Uri("https://ai.test") },
            NullLogger<ChatAiClient>.Instance
        );
        await nullClient.QueryAsync(new RagQueryRequest("Thue TNDN?", "2025", History: null));

        using var nullJson = JsonDocument.Parse(nullHandler.LastBody!);
        Assert.False(nullJson.RootElement.TryGetProperty("history", out _));

        var emptyHandler = new StubHandler(HttpStatusCode.OK, okPayload);
        var emptyClient = new ChatAiClient(
            new HttpClient(emptyHandler) { BaseAddress = new Uri("https://ai.test") },
            NullLogger<ChatAiClient>.Instance
        );
        await emptyClient.QueryAsync(new RagQueryRequest("Thue TNDN?", "2025", History: []));

        using var emptyJson = JsonDocument.Parse(emptyHandler.LastBody!);
        Assert.False(emptyJson.RootElement.TryGetProperty("history", out _));
    }

    [Fact]
    public async Task Query_forwards_history_turns_as_snake_case_when_provided()
    {
        var handler = new StubHandler(
            HttpStatusCode.OK,
            """{"scope_result":"IN_SCOPE","answer_status":"ANSWERED","answer":"OK"}"""
        );
        var client = new ChatAiClient(
            new HttpClient(handler) { BaseAddress = new Uri("https://ai.test") },
            NullLogger<ChatAiClient>.Instance
        );

        var request = new RagQueryRequest(
            "Chi phí tiếp khách này có được trừ không? fake@example.com",
            "2025",
            History:
            [
                new ChatHistoryTurnDto("user", "Chủ đề trước về ngân hàng."),
                new ChatHistoryTurnDto(
                    "user",
                    "Chuyển sang chi phí tiếp khách quy định thế nào?",
                    "2025-01-01",
                    "2025-12-31"
                ),
                new ChatHistoryTurnDto("assistant", "Chi phí tiếp khách được trừ nếu có hóa đơn."),
            ]
        );

        await client.QueryAsync(request);

        using var sentJson = JsonDocument.Parse(handler.LastBody!);
        Assert.DoesNotContain("fake@example.com", handler.LastBody!);
        Assert.True(sentJson.RootElement.TryGetProperty("history", out var historyElement));
        Assert.Equal(JsonValueKind.Array, historyElement.ValueKind);
        Assert.Equal(2, historyElement.GetArrayLength());

        var firstTurn = historyElement[0];
        Assert.Equal("user", firstTurn.GetProperty("role").GetString());
        Assert.Equal(
            "Chuyển sang chi phí tiếp khách quy định thế nào?",
            firstTurn.GetProperty("content").GetString()
        );
        Assert.Equal("2025-01-01", firstTurn.GetProperty("period_start").GetString());
        Assert.Equal("2025-12-31", firstTurn.GetProperty("period_end").GetString());

        var secondTurn = historyElement[1];
        Assert.Equal("assistant", secondTurn.GetProperty("role").GetString());
        Assert.Equal(
            "Chi phí tiếp khách được trừ nếu có hóa đơn.",
            secondTurn.GetProperty("content").GetString()
        );
        Assert.Equal(JsonValueKind.Null, secondTurn.GetProperty("period_start").ValueKind);
        Assert.Equal(JsonValueKind.Null, secondTurn.GetProperty("period_end").ValueKind);
    }

    [Fact]
    public void RagQueryRequest_validation_accepts_up_to_24_valid_turns_and_rejects_25_turns()
    {
        var validHistory = Enumerable
            .Range(0, 24)
            .Select(i => new ChatHistoryTurnDto(i % 2 == 0 ? "user" : "assistant", $"Turn {i}"))
            .ToList();
        var validRequest = new RagQueryRequest("Thue TNDN?", "2025", validHistory);

        Assert.True(TryValidate(validRequest, out _));

        var tooManyTurns = Enumerable
            .Range(0, 25)
            .Select(i => new ChatHistoryTurnDto(i % 2 == 0 ? "user" : "assistant", $"Turn {i}"))
            .ToList();
        var invalidRequest = new RagQueryRequest("Thue TNDN?", "2025", tooManyTurns);

        Assert.False(TryValidate(invalidRequest, out var errors));
        Assert.Contains(errors, e => e.MemberNames.Contains(nameof(RagQueryRequest.History)));
    }

    [Theory]
    [InlineData("system")]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("USER")]
    public void ChatHistoryTurnDto_validation_rejects_invalid_role(string invalidRole)
    {
        var turn = new ChatHistoryTurnDto(invalidRole, "Valid content");

        Assert.False(TryValidate(turn, out var errors));
        Assert.Contains(errors, e => e.MemberNames.Contains(nameof(ChatHistoryTurnDto.Role)));
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void ChatHistoryTurnDto_validation_rejects_blank_content(string blankContent)
    {
        var turn = new ChatHistoryTurnDto("user", blankContent);

        Assert.False(TryValidate(turn, out var errors));
        Assert.Contains(errors, e => e.MemberNames.Contains(nameof(ChatHistoryTurnDto.Content)));
    }

    [Fact]
    public void ChatHistoryTurnDto_validation_rejects_content_exceeding_6000_chars()
    {
        var validTurn = new ChatHistoryTurnDto("assistant", new string('a', 6000));
        Assert.True(TryValidate(validTurn, out _));

        var oversizedTurn = new ChatHistoryTurnDto("assistant", new string('a', 6001));
        Assert.False(TryValidate(oversizedTurn, out var errors));
        Assert.Contains(errors, e => e.MemberNames.Contains(nameof(ChatHistoryTurnDto.Content)));
    }

    [Fact]
    public async Task QueryStreamAsync_yields_stages_and_maps_result_event()
    {
        var ssePayload =
            "event: stage\n"
            + "data: {\"stage\":\"query_rewrite\"}\n\n"
            + "event: stage\n"
            + "data: {\"stage\":\"retrieval\"}\n\n"
            + "event: result\n"
            + "data: {\"scope_result\":\"IN_SCOPE\",\"answer_status\":\"ANSWERED\",\"period_start\":\"2026-01-01\",\"period_end\":\"2026-12-31\",\"answer\":\"20% [1]\",\"citations\":[{\"document_number\":\"67/2025/QH15\",\"doc_title\":\"Luat TNDN\",\"article\":\"Dieu 10\"}]}\n\n";
        var handler = new StubHandler(
            HttpStatusCode.OK,
            ssePayload,
            contentType: "text/event-stream"
        );
        var client = new ChatAiClient(
            new HttpClient(handler) { BaseAddress = new Uri("http://ai.local/") },
            NullLogger<ChatAiClient>.Instance
        );

        var events = new List<RagStreamEventDto>();
        await foreach (
            var ev in client.QueryStreamAsync(new RagQueryRequest("Thuế suất 2026?", "2026"))
        )
        {
            events.Add(ev);
        }

        Assert.Equal("/api/v1/chat/query/stream", handler.LastPath);
        Assert.Equal(3, events.Count);
        Assert.Equal("stage", events[0].EventType);
        Assert.Equal("query_rewrite", events[0].Stage);
        Assert.Equal("stage", events[1].EventType);
        Assert.Equal("retrieval", events[1].Stage);
        Assert.Equal("result", events[2].EventType);
        Assert.NotNull(events[2].Result);
        Assert.Equal("ANSWERED", events[2].Result!.AnswerStatus);
        Assert.Equal("67/2025/QH15", Assert.Single(events[2].Result!.Citations).DocNumber);
    }

    [Fact]
    public async Task QueryAsync_omits_the_default_business_profile()
    {
        var handler = new StubHandler(
            HttpStatusCode.OK,
            """{"scope_result":"IN_SCOPE","answer_status":"ANSWERED","answer":"OK"}"""
        );
        var client = new ChatAiClient(
            new HttpClient(handler) { BaseAddress = new Uri("https://ai.test") },
            NullLogger<ChatAiClient>.Instance
        );

        var request = new RagQueryRequest(
            "Thue suat TNDN?",
            BusinessContext: new BusinessContextDto(
                DefaultPeriodStart: " 2025-01-01 ",
                DefaultPeriodEnd: " 2025-12-31 ",
                RevenueTier: " UNDER_3B ",
                BusinessSector: "  Software services  "
            )
        );

        await client.QueryAsync(request);

        using var sentJson = JsonDocument.Parse(handler.LastBody!);
        Assert.False(sentJson.RootElement.TryGetProperty("business_context", out _));
    }

    [Fact]
    public async Task QueryStreamAsync_omits_the_default_business_profile()
    {
        var ssePayload =
            "event: result\n"
            + "data: {\"scope_result\":\"IN_SCOPE\",\"answer_status\":\"ANSWERED\",\"answer\":\"15% [1]\",\"citations\":[]}\n\n";
        var handler = new StubHandler(
            HttpStatusCode.OK,
            ssePayload,
            contentType: "text/event-stream"
        );
        var client = new ChatAiClient(
            new HttpClient(handler) { BaseAddress = new Uri("https://ai.test") },
            NullLogger<ChatAiClient>.Instance
        );

        var request = new RagQueryRequest(
            "Thue suat TNDN?",
            BusinessContext: new BusinessContextDto(
                DefaultPeriodStart: "2026-01-01",
                DefaultPeriodEnd: "2026-12-31",
                RevenueTier: "FROM_3B_TO_50B",
                BusinessSector: "Manufacturing"
            )
        );

        var events = new List<RagStreamEventDto>();
        await foreach (var ev in client.QueryStreamAsync(request))
        {
            events.Add(ev);
        }

        Assert.Single(events);
        using var sentJson = JsonDocument.Parse(handler.LastBody!);
        Assert.False(sentJson.RootElement.TryGetProperty("business_context", out _));
    }

    [Fact]
    public async Task QueryAsync_and_QueryStreamAsync_omit_business_context_when_null_or_blank()
    {
        const string okJson =
            """{"scope_result":"IN_SCOPE","answer_status":"ANSWERED","answer":"OK"}""";
        const string okSse =
            "event: result\n"
            + "data: {\"scope_result\":\"IN_SCOPE\",\"answer_status\":\"ANSWERED\",\"answer\":\"OK\",\"citations\":[]}\n\n";

        var blankContext = new BusinessContextDto("  ", null, "\t", "   ");

        foreach (var context in new BusinessContextDto?[] { null, blankContext })
        {
            var jsonHandler = new StubHandler(HttpStatusCode.OK, okJson);
            var jsonClient = new ChatAiClient(
                new HttpClient(jsonHandler) { BaseAddress = new Uri("https://ai.test") },
                NullLogger<ChatAiClient>.Instance
            );
            await jsonClient.QueryAsync(
                new RagQueryRequest("Thue TNDN?", BusinessContext: context)
            );

            using var jsonDoc = JsonDocument.Parse(jsonHandler.LastBody!);
            Assert.False(jsonDoc.RootElement.TryGetProperty("business_context", out _));

            var streamHandler = new StubHandler(
                HttpStatusCode.OK,
                okSse,
                contentType: "text/event-stream"
            );
            var streamClient = new ChatAiClient(
                new HttpClient(streamHandler) { BaseAddress = new Uri("https://ai.test") },
                NullLogger<ChatAiClient>.Instance
            );
            await foreach (
                var _ in streamClient.QueryStreamAsync(
                    new RagQueryRequest("Thue TNDN?", BusinessContext: context)
                )
            ) { }

            using var streamDoc = JsonDocument.Parse(streamHandler.LastBody!);
            Assert.False(streamDoc.RootElement.TryGetProperty("business_context", out _));
        }
    }

    internal static bool TryValidate(object instance, out List<ValidationResult> errors)
    {
        // MVC validates primary-constructor metadata for records, unlike Validator.TryValidateObject.
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddControllers();
        using var provider = services.BuildServiceProvider();
        var context = new ActionContext(
            new DefaultHttpContext { RequestServices = provider },
            new(),
            new()
        );
        provider.GetRequiredService<IObjectModelValidator>().Validate(context, null, "", instance);
        errors = context
            .ModelState.SelectMany(entry =>
                entry.Value!.Errors.Select(error => new ValidationResult(
                    error.ErrorMessage,
                    [entry.Key]
                ))
            )
            .ToList();
        return context.ModelState.IsValid;
    }

    private sealed class StubHandler(
        HttpStatusCode statusCode = HttpStatusCode.OK,
        string responseJson = "{}",
        bool throwTimeout = false,
        string contentType = "application/json"
    ) : HttpMessageHandler
    {
        public string? LastPath { get; private set; }
        public string? LastBody { get; private set; }
        public string? LastInternalKey { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken
        )
        {
            LastPath = request.RequestUri?.PathAndQuery;
            LastBody = request.Content is null
                ? null
                : await request.Content.ReadAsStringAsync(cancellationToken);
            if (request.Headers.TryGetValues(RequireInternalKeyAttribute.Header, out var values))
            {
                LastInternalKey = values.FirstOrDefault();
            }

            if (throwTimeout)
            {
                throw new TaskCanceledException("Simulated HTTP client timeout");
            }

            return new HttpResponseMessage(statusCode)
            {
                Content = new StringContent(responseJson, Encoding.UTF8, contentType),
            };
        }
    }
}
