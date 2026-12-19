using System.ComponentModel.DataAnnotations;
using System.Net;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using Caps.RagQuery.Controllers;
using Caps.RagQuery.Services;
using Caps.RagQuery.Services.Interfaces;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using static Caps.RagQuery.Dtos.RagQueryDtos;

namespace Caps.RagQuery.UnitTests;

public sealed class Phase4SuggestedActionsAndAttachmentsTests
{
    [Fact]
    public async Task QueryAsync_maps_suggested_actions_and_filters_incomplete_entries()
    {
        var handler = new StubHandler(
            HttpStatusCode.OK,
            """
            {
              "scope_result": "IN_SCOPE",
              "answer_status": "ANSWERED",
              "period_start": "2026-01-01",
              "period_end": "2026-12-31",
              "answer": "Thuế suất TNDN là 20% [1].",
              "citations": [],
              "suggested_actions": [
                {
                  "type": "TRANSFER_TO_DRAFT",
                  "label": "Chuyển sang soạn thảo",
                  "metadata": { "period_start": "2026-01-01", "period_end": "2026-12-31" }
                },
                {
                  "type": "   ",
                  "label": "Invalid empty type"
                },
                {
                  "type": "CONTACT_EXPERT",
                  "label": ""
                }
              ]
            }
            """
        );
        var client = new ChatAiClient(
            new HttpClient(handler) { BaseAddress = new Uri("https://ai.test") },
            NullLogger<ChatAiClient>.Instance
        );

        var response = await client.QueryAsync(new RagQueryRequest("Thuế suất TNDN 2026?"));

        Assert.NotNull(response.SuggestedActions);
        var action = Assert.Single(response.SuggestedActions);
        Assert.Equal("TRANSFER_TO_DRAFT", action.Type);
        Assert.Equal("Chuyển sang soạn thảo", action.Label);
        Assert.NotNull(action.Metadata);
        Assert.Equal("2026-01-01", action.Metadata["period_start"].GetString());
        Assert.Equal("2026-12-31", action.Metadata["period_end"].GetString());
    }

    [Fact]
    public async Task QueryStreamAsync_maps_suggested_actions_in_result_event_and_defaults_when_absent()
    {
        var ssePayload =
            "event: stage\n"
            + "data: {\"stage\":\"generation\"}\n\n"
            + "event: result\n"
            + "data: {\"scope_result\":\"IN_SCOPE\",\"answer_status\":\"NEED_CLARIFICATION\",\"period_start\":null,\"period_end\":null,\"answer\":\"Vui lòng chọn kỳ tính thuế.\",\"citations\":[],\"suggested_actions\":[{\"type\":\"PROVIDE_TAX_PERIOD\",\"label\":\"Chọn kỳ tính thuế\",\"metadata\":{\"scope\":\"turn\"}},{\"type\":\"CONFIGURE_TAX_PROFILE\",\"label\":\"Cài đặt hồ sơ thuế mặc định\",\"metadata\":{\"target\":\"tax_context_bar\"}}]}\n\n";
        var handler = new StubHandler(
            HttpStatusCode.OK,
            ssePayload,
            contentType: "text/event-stream"
        );
        var client = new ChatAiClient(
            new HttpClient(handler) { BaseAddress = new Uri("https://ai.test") },
            NullLogger<ChatAiClient>.Instance
        );

        var events = new List<RagStreamEventDto>();
        await foreach (
            var ev in client.QueryStreamAsync(new RagQueryRequest("Chi phí tiếp khách?"))
        )
        {
            events.Add(ev);
        }

        Assert.Equal(2, events.Count);
        var result = events[1].Result;
        Assert.NotNull(result);
        Assert.NotNull(result.SuggestedActions);
        Assert.Equal(2, result.SuggestedActions.Count);
        Assert.Equal("PROVIDE_TAX_PERIOD", result.SuggestedActions[0].Type);
        Assert.Equal("CONFIGURE_TAX_PROFILE", result.SuggestedActions[1].Type);

        var omittedHandler = new StubHandler(
            HttpStatusCode.OK,
            """{"scope_result":"IN_SCOPE","answer_status":"ANSWERED","answer":"OK","citations":[]}"""
        );
        var omittedClient = new ChatAiClient(
            new HttpClient(omittedHandler) { BaseAddress = new Uri("https://ai.test") },
            NullLogger<ChatAiClient>.Instance
        );
        var omittedResponse = await omittedClient.QueryAsync(new RagQueryRequest("OK?"));
        Assert.NotNull(omittedResponse.SuggestedActions);
        Assert.Empty(omittedResponse.SuggestedActions);
    }

    [Fact]
    public async Task QueryAsync_and_QueryStreamAsync_forward_attachments_as_snake_case_and_omit_when_empty()
    {
        const string okJson =
            """{"scope_result":"IN_SCOPE","answer_status":"ANSWERED","answer":"OK","citations":[]}""";
        const string okSse =
            "event: result\n"
            + "data: {\"scope_result\":\"IN_SCOPE\",\"answer_status\":\"ANSWERED\",\"answer\":\"OK\",\"citations\":[]}\n\n";

        var attachments = new[]
        {
            new RagChatAttachmentDto("invoice.pdf", "application/pdf", "JVBERi0xLjQK"),
        };

        var jsonHandler = new StubHandler(HttpStatusCode.OK, okJson);
        var jsonClient = new ChatAiClient(
            new HttpClient(jsonHandler) { BaseAddress = new Uri("https://ai.test") },
            NullLogger<ChatAiClient>.Instance
        );
        await jsonClient.QueryAsync(
            new RagQueryRequest("Kiểm tra hóa đơn?", Attachments: attachments)
        );

        using (var doc = JsonDocument.Parse(jsonHandler.LastBody!))
        {
            Assert.True(doc.RootElement.TryGetProperty("attachments", out var el));
            Assert.Equal(1, el.GetArrayLength());
            Assert.Equal("invoice.pdf", el[0].GetProperty("file_name").GetString());
            Assert.Equal("application/pdf", el[0].GetProperty("content_type").GetString());
            Assert.Equal("JVBERi0xLjQK", el[0].GetProperty("content_base64").GetString());
        }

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
                new RagQueryRequest("Kiểm tra hóa đơn?", Attachments: [])
            )
        ) { }

        using (var doc = JsonDocument.Parse(streamHandler.LastBody!))
        {
            Assert.False(doc.RootElement.TryGetProperty("attachments", out _));
        }
    }

    [Fact]
    public void RagQueryRequest_validates_attachment_count_and_field_bounds()
    {
        var fourAttachments = Enumerable
            .Range(1, 4)
            .Select(i => new RagChatAttachmentDto($"file_{i}.pdf", "application/pdf", "AA=="))
            .ToList();
        var tooManyRequest = new RagQueryRequest("Question", Attachments: fourAttachments);

        Assert.False(TryValidate(tooManyRequest, out var requestErrors));
        Assert.Contains(
            requestErrors,
            e => e.MemberNames.Contains(nameof(RagQueryRequest.Attachments))
        );

        var invalidAttachment = new RagChatAttachmentDto(new string('a', 256), null, "");
        Assert.False(TryValidate(invalidAttachment, out var itemErrors));
        Assert.Contains(
            itemErrors,
            e => e.MemberNames.Contains(nameof(RagChatAttachmentDto.FileName))
        );
        Assert.Contains(
            itemErrors,
            e => e.MemberNames.Contains(nameof(RagChatAttachmentDto.ContentBase64))
        );
    }

    [Theory]
    [InlineData(HttpStatusCode.BadRequest)]
    [InlineData(HttpStatusCode.RequestEntityTooLarge)]
    [InlineData(HttpStatusCode.UnprocessableEntity)]
    public async Task ChatAiClient_propagates_400_413_422_status_codes_for_query_and_stream(
        HttpStatusCode expectedStatus
    )
    {
        var queryHandler = new StubHandler(expectedStatus, """{"detail":"Attachment error"}""");
        var queryClient = new ChatAiClient(
            new HttpClient(queryHandler) { BaseAddress = new Uri("https://ai.test") },
            NullLogger<ChatAiClient>.Instance
        );

        var queryEx = await Assert.ThrowsAsync<HttpRequestException>(() =>
            queryClient.QueryAsync(new RagQueryRequest("Question"))
        );
        Assert.Equal(expectedStatus, queryEx.StatusCode);
        Assert.DoesNotContain("Attachment error", queryEx.Message);

        var streamHandler = new StubHandler(expectedStatus, """{"detail":"Attachment error"}""");
        var streamClient = new ChatAiClient(
            new HttpClient(streamHandler) { BaseAddress = new Uri("https://ai.test") },
            NullLogger<ChatAiClient>.Instance
        );

        var streamEx = await Assert.ThrowsAsync<HttpRequestException>(async () =>
        {
            await foreach (var _ in streamClient.QueryStreamAsync(new RagQueryRequest("Question")))
            { }
        });
        Assert.Equal(expectedStatus, streamEx.StatusCode);
        Assert.DoesNotContain("Attachment error", streamEx.Message);
    }

    [Theory]
    [InlineData(HttpStatusCode.BadRequest, StatusCodes.Status400BadRequest)]
    [InlineData(HttpStatusCode.RequestEntityTooLarge, StatusCodes.Status413PayloadTooLarge)]
    [InlineData(HttpStatusCode.UnprocessableEntity, StatusCodes.Status422UnprocessableEntity)]
    public async Task InternalRagController_preserves_400_413_422_on_query_and_pre_stream(
        HttpStatusCode upstreamStatus,
        int expectedHttpStatus
    )
    {
        var ai = new FakeChatAiClient
        {
            Error = new HttpRequestException(
                """{"detail":"Invalid attachment payload"}""",
                null,
                upstreamStatus
            ),
        };
        var controller = new InternalRagController(ai, NullLogger<InternalRagController>.Instance);

        var queryAction = await controller.Query(
            new RagQueryRequest("Kiểm tra hóa đơn"),
            CancellationToken.None
        );
        var objectResult = Assert.IsAssignableFrom<ObjectResult>(queryAction);
        Assert.Equal(expectedHttpStatus, objectResult.StatusCode);

        var streamContext = new DefaultHttpContext();
        await using var streamBody = new MemoryStream();
        streamContext.Response.Body = streamBody;
        controller.ControllerContext = new ControllerContext { HttpContext = streamContext };

        await controller.QueryStream(
            new RagQueryRequest("Kiểm tra hóa đơn"),
            CancellationToken.None
        );

        Assert.Equal(expectedHttpStatus, streamContext.Response.StatusCode);
        Assert.DoesNotContain(
            "text/event-stream",
            streamContext.Response.ContentType ?? string.Empty,
            StringComparison.OrdinalIgnoreCase
        );
    }

    [Fact]
    public async Task InternalRagController_stream_emits_camelCase_suggestedActions_and_numeric_error_status()
    {
        var suggested = new List<SuggestedActionDto>
        {
            new(
                "TRANSFER_TO_DRAFT",
                "Chuyển sang soạn thảo",
                new Dictionary<string, JsonElement>
                {
                    ["period_start"] = JsonSerializer.SerializeToElement("2026-01-01"),
                }
            ),
        };
        var ai = new FakeChatAiClient
        {
            StreamEvents =
            [
                new RagStreamEventDto("stage", Stage: "retrieval"),
                new RagStreamEventDto(
                    "result",
                    Result: new RagQueryResponse(
                        "IN_SCOPE",
                        "ANSWERED",
                        "2026-01-01",
                        "2026-12-31",
                        "20% [1]",
                        [],
                        suggested
                    )
                ),
            ],
        };
        var controller = new InternalRagController(ai, NullLogger<InternalRagController>.Instance);
        var context = new DefaultHttpContext();
        await using var body = new MemoryStream();
        context.Response.Body = body;
        controller.ControllerContext = new ControllerContext { HttpContext = context };

        await controller.QueryStream(
            new RagQueryRequest("Thuế suất 2026?"),
            CancellationToken.None
        );

        body.Position = 0;
        var sseText = await new StreamReader(body, Encoding.UTF8).ReadToEndAsync();
        Assert.Contains("event: result", sseText);
        Assert.Contains("\"suggestedActions\"", sseText);
        Assert.Contains("TRANSFER_TO_DRAFT", sseText);

        var errorAi = new FakeChatAiClient
        {
            StreamEvents =
            [
                new RagStreamEventDto(
                    "error",
                    ErrorMessage: "Unsupported attachment",
                    ErrorStatus: StatusCodes.Status422UnprocessableEntity
                ),
            ],
        };
        var errController = new InternalRagController(
            errorAi,
            NullLogger<InternalRagController>.Instance
        );
        var errContext = new DefaultHttpContext();
        await using var errBody = new MemoryStream();
        errContext.Response.Body = errBody;
        errController.ControllerContext = new ControllerContext { HttpContext = errContext };

        await errController.QueryStream(new RagQueryRequest("Test"), CancellationToken.None);

        errBody.Position = 0;
        var errText = await new StreamReader(errBody, Encoding.UTF8).ReadToEndAsync();
        Assert.Contains("event: error", errText);
        Assert.Contains("\"status\":422", errText);
        Assert.DoesNotContain("Unsupported attachment", errText);
    }

    [Fact]
    public void Positional_record_dtos_do_not_place_validation_attributes_on_properties()
    {
        var dtoTypes = new[]
        {
            typeof(ChatHistoryTurnDto),
            typeof(BusinessContextDto),
            typeof(RagChatAttachmentDto),
            typeof(RagQueryRequest),
        };

        foreach (var dtoType in dtoTypes)
        {
            foreach (var prop in dtoType.GetProperties())
            {
                var propertyValidationAttrs = prop.GetCustomAttributes(
                    typeof(ValidationAttribute),
                    inherit: false
                );
                Assert.True(
                    propertyValidationAttrs.Length == 0,
                    $"{dtoType.Name}.{prop.Name} must place ValidationAttribute on its primary constructor parameter, not [property:]."
                );
            }
        }
    }

    private static bool TryValidate(object instance, out List<ValidationResult> errors)
    {
        errors = [];
        var valid = Validator.TryValidateObject(
            instance,
            new ValidationContext(instance),
            errors,
            validateAllProperties: true
        );

        var type = instance.GetType();
        var ctor = type.GetConstructors().FirstOrDefault();
        if (ctor is not null)
        {
            foreach (var param in ctor.GetParameters())
            {
                var attrs = param
                    .GetCustomAttributes(typeof(ValidationAttribute), true)
                    .OfType<ValidationAttribute>()
                    .ToArray();
                if (attrs.Length == 0 || param.Name is null)
                {
                    continue;
                }

                var prop = type.GetProperty(param.Name);
                var value = prop?.GetValue(instance);
                var ctx = new ValidationContext(instance) { MemberName = prop?.Name ?? param.Name };
                if (!Validator.TryValidateValue(value, ctx, errors, attrs))
                {
                    valid = false;
                }
            }
        }

        return valid;
    }

    private sealed class StubHandler(
        HttpStatusCode statusCode = HttpStatusCode.OK,
        string responseBody = "{}",
        string contentType = "application/json"
    ) : HttpMessageHandler
    {
        public string? LastBody { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken
        )
        {
            LastBody = request.Content is null
                ? null
                : await request.Content.ReadAsStringAsync(cancellationToken);

            return new HttpResponseMessage(statusCode)
            {
                Content = new StringContent(responseBody, Encoding.UTF8, contentType),
            };
        }
    }

    private sealed class FakeChatAiClient : IChatAiClient
    {
        public Exception? Error { get; set; }
        public IReadOnlyList<RagStreamEventDto>? StreamEvents { get; set; }

        public Task<RagQueryResponse> QueryAsync(
            RagQueryRequest request,
            CancellationToken cancellationToken = default
        )
        {
            if (Error is not null)
            {
                throw Error;
            }

            return Task.FromResult(
                new RagQueryResponse("IN_SCOPE", "ANSWERED", null, null, "OK", [])
            );
        }

        public async IAsyncEnumerable<RagStreamEventDto> QueryStreamAsync(
            RagQueryRequest request,
            [EnumeratorCancellation] CancellationToken cancellationToken = default
        )
        {
            if (Error is not null)
            {
                throw Error;
            }

            await Task.CompletedTask;
            foreach (var ev in StreamEvents ?? [])
            {
                yield return ev;
            }
        }
    }
}
