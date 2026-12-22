using System.Net;
using System.Net.Http.Json;
using Caps.Common.Api;
using Caps.Notification.Features.AuditLogs;
using Microsoft.Extensions.Configuration;

namespace Caps.Architecture.Tests;

public sealed class DisputeAuditScopeTests
{
    [Fact]
    public async Task Rechecks_assignments_and_fails_closed_when_workflow_is_unavailable()
    {
        var caseId = Guid.NewGuid();
        var investigator = Guid.NewGuid();
        using var handler = new WorkflowStub { CaseIds = [caseId] };
        using var http = new HttpClient(handler, disposeHandler: false)
        {
            BaseAddress = new Uri("http://example.test/"),
        };
        var scope = new DisputeAuditScope(
            http,
            new ConfigurationBuilder().Build(),
            TimeProvider.System
        );

        Assert.Equal(
            new[] { caseId },
            await scope.GetAsync(investigator, "Bearer test-token", default)
        );

        handler.CaseIds = [];
        Assert.Empty((await scope.GetAsync(investigator, "Bearer test-token", default))!);

        handler.Status = HttpStatusCode.ServiceUnavailable;
        Assert.Null(await scope.GetAsync(investigator, "Bearer test-token", default));
    }

    private sealed class WorkflowStub : HttpMessageHandler
    {
        public Guid[] CaseIds { get; set; } = [];
        public HttpStatusCode Status { get; set; } = HttpStatusCode.OK;

        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken
        )
        {
            Assert.Equal(
                "/api/v1/admin/review-cases/disputes/audit-scope",
                request.RequestUri?.AbsolutePath
            );
            Assert.Equal("Bearer test-token", request.Headers.Authorization?.ToString());
            return Task.FromResult(
                new HttpResponseMessage(Status)
                {
                    Content = JsonContent.Create(ApiResponse<Guid[]>.Ok(CaseIds)),
                }
            );
        }
    }
}
