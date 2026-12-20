using System.ComponentModel.DataAnnotations;
using System.Net;
using System.Net.Http.Json;
using System.Reflection;
using Caps.Common.Application;
using Caps.RagQuery.Controllers;
using Caps.Workflow.Api.Controllers;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http.Metadata;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using static Caps.RagQuery.Dtos.RagQueryDtos;
using static Caps.Workflow.Api.DTOs.Requests.AiChatRequests;

namespace Caps.Architecture.Tests;

public sealed class UploadLimitsTests
{
    private static string Encoded(int bytes)
    {
        var padding = (3 - (bytes % 3)) % 3;
        return new string('A', (((bytes + 2) / 3) * 4) - padding) + new string('=', padding);
    }

    [Fact]
    public void Exact_file_and_total_budgets_pass_without_decoding()
    {
        var file = Encoded(ChatAttachmentLimits.MaxFileBytes);
        Assert.Empty(ChatAttachmentLimits.Validate([file, file]));
    }

    [Fact]
    public void Extra_byte_in_same_encoded_length_is_rejected()
    {
        var value = Encoded(ChatAttachmentLimits.MaxFileBytes + 1);
        Assert.Equal(ChatAttachmentLimits.MaxEncodedChars, value.Length);
        Assert.NotEmpty(ChatAttachmentLimits.Validate([value]));
    }

    [Fact]
    public void Aggregate_budget_prevents_third_file_before_forwarding()
    {
        var file = Encoded(ChatAttachmentLimits.MaxFileBytes);
        Assert.NotEmpty(ChatAttachmentLimits.Validate([file, file, "AA=="]));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void Empty_content_is_invalid(string? value) =>
        Assert.NotEmpty(ChatAttachmentLimits.Validate([value]));

    [Fact]
    public void Count_limit_is_enforced() =>
        Assert.NotEmpty(ChatAttachmentLimits.Validate(["AA==", "AA==", "AA==", "AA=="]));

    [Fact]
    public void Send_clarify_and_rag_requests_apply_aggregate_validation()
    {
        var file = Encoded(ChatAttachmentLimits.MaxFileBytes);
        ChatAttachmentRequest[] attachments =
        [
            new("fake.pdf", null, file),
            new("fake.pdf", null, file),
            new("fake.pdf", null, "AA=="),
        ];
        object[] requests =
        [
            new SendChatMessageRequest("fixture", null, null, attachments),
            new ClarifyChatMessageRequest("fixture", null, null, attachments),
            new RagQueryRequest(
                "fixture",
                Attachments: attachments
                    .Select(x => new RagChatAttachmentDto(
                        x.FileName,
                        x.ContentType,
                        x.ContentBase64
                    ))
                    .ToArray()
            ),
        ];
        foreach (var request in requests)
            Assert.False(Validator.TryValidateObject(request, new(request), [], true));
    }

    [Theory]
    [InlineData(typeof(ChatController), nameof(ChatController.SendChatMessage))]
    [InlineData(typeof(ChatController), nameof(ChatController.StreamChatMessage))]
    [InlineData(typeof(ChatController), nameof(ChatController.ClarifyMessage))]
    [InlineData(typeof(InternalRagController), nameof(InternalRagController.Query))]
    [InlineData(typeof(InternalRagController), nameof(InternalRagController.QueryStream))]
    public void Every_chat_entry_point_bounds_raw_body(Type controller, string action)
    {
        var method = controller.GetMethod(action)!;
        Assert.Equal(
            ChatAttachmentLimits.MaxRequestBytes,
            (
                (IRequestSizeLimitMetadata)
                    Assert.Single(method.GetCustomAttributes<RequestSizeLimitAttribute>())
            ).MaxRequestBodySize
        );
    }

    [Theory]
    [InlineData("send")]
    [InlineData("clarify")]
    [InlineData("rag")]
    public async Task Invalid_count_is_rejected_before_controller_handler(string path)
    {
        await using var app = App();
        await app.StartAsync();
        using var client = Client(app);
        using var response = await client.PostAsJsonAsync(
            "/upload-limit-fixture/" + path,
            new
            {
                content = "fixture",
                clarificationText = "fixture",
                question = "fixture",
                attachments = Enumerable
                    .Range(0, 4)
                    .Select(_ => new { fileName = "fake.pdf", contentBase64 = "AA==" }),
            }
        );
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(0, app.Services.GetRequiredService<UploadFixtureCounter>().Calls);
        await app.StopAsync();
    }

    [Theory]
    [InlineData("send")]
    [InlineData("clarify")]
    [InlineData("rag")]
    public async Task Valid_small_requests_still_reach_controller_handler(string path)
    {
        await using var app = App();
        await app.StartAsync();
        using var client = Client(app);
        using var response = await client.PostAsJsonAsync(
            "/upload-limit-fixture/" + path,
            new
            {
                content = "fixture",
                clarificationText = "fixture",
                question = "fixture",
                history = new[] { new { role = "user", content = "fixture" } },
                businessContext = new { revenueTier = "UNDER_3B" },
                attachments = new[] { new { fileName = "fake.pdf", contentBase64 = "AA==" } },
            }
        );
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(1, app.Services.GetRequiredService<UploadFixtureCounter>().Calls);
        await app.StopAsync();
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Raw_body_cap_rejects_declared_and_chunked_payloads(bool chunked)
    {
        await using var app = App();
        await app.StartAsync();
        using var client = Client(app);
        var bytes = System.Text.Encoding.UTF8.GetBytes(
            "{\"content\":\"" + new string('x', 100) + "\"}"
        );
        using HttpContent content = chunked
            ? new UnknownLengthContent(bytes)
            : new ByteArrayContent(bytes);
        content.Headers.ContentType = new("application/json");
        using var response = await client.PostAsync("/upload-limit-fixture/raw", content);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
        Assert.Equal(0, app.Services.GetRequiredService<UploadFixtureCounter>().Calls);
        await app.StopAsync();
    }

    private static WebApplication App()
    {
        var builder = WebApplication.CreateBuilder(
            new WebApplicationOptions
            {
                EnvironmentName = "Production",
                ContentRootPath = Path.GetTempPath(),
            }
        );
        builder.Logging.ClearProviders();
        builder
            .Services.AddControllers()
            .AddApplicationPart(typeof(UploadLimitFixtureController).Assembly);
        builder.Services.AddSingleton<UploadFixtureCounter>();
        var app = builder.Build();
        app.Urls.Add("http://127.0.0.1:0");
        app.MapControllers();
        return app;
    }

    private static HttpClient Client(WebApplication app) =>
        new()
        {
            BaseAddress = new Uri(
                app.Services.GetRequiredService<IServer>()
                    .Features.Get<IServerAddressesFeature>()!
                    .Addresses.Single()
            ),
        };

    private sealed class UnknownLengthContent(byte[] bytes) : HttpContent
    {
        protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context) =>
            stream.WriteAsync(bytes).AsTask();

        protected override bool TryComputeLength(out long length)
        {
            length = 0;
            return false;
        }
    }
}

public sealed class UploadFixtureCounter
{
    public int Calls { get; set; }
}

[ApiController, Route("upload-limit-fixture")]
public sealed class UploadLimitFixtureController(UploadFixtureCounter counter) : ControllerBase
{
    [HttpPost("send")]
    public IActionResult Send(SendChatMessageRequest request)
    {
        counter.Calls++;
        return Ok();
    }

    [HttpPost("clarify")]
    public IActionResult Clarify(ClarifyChatMessageRequest request)
    {
        counter.Calls++;
        return Ok();
    }

    [HttpPost("rag")]
    public IActionResult Rag(RagQueryRequest request)
    {
        counter.Calls++;
        return Ok();
    }

    [HttpPost("raw"), RequestSizeLimit(64)]
    public IActionResult Raw(SendChatMessageRequest request)
    {
        counter.Calls++;
        return Ok();
    }
}
