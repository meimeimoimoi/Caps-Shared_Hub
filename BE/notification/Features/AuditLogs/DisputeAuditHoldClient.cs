using System.Text.Json;
using Caps.Common.Api;
using Caps.Common.Security;

namespace Caps.Notification.Features.AuditLogs;

/// <summary>Uses Workflow's current case hold. An unavailable or untrusted decision means retain.</summary>
public sealed class DisputeAuditHoldClient(HttpClient client, IConfiguration configuration)
{
    public async Task<bool?> GetAsync(Guid caseId, CancellationToken ct)
    {
        var key = configuration["SensitiveAudit:WorkflowHoldKey"];
        if (client.BaseAddress is null || string.IsNullOrWhiteSpace(key))
        {
            return null;
        }

        using var request = new HttpRequestMessage(
            HttpMethod.Get,
            $"internal/dispute-audit-holds/{caseId:D}"
        );
        request.Headers.Add(RequireInternalKeyAttribute.Header, key);
        try
        {
            using var response = await client.SendAsync(request, ct);
            if (!response.IsSuccessStatusCode)
            {
                return null;
            }

            var result = await response.Content.ReadFromJsonAsync<ApiResponse<bool?>>(ct);
            return result is { Success: true, Data: bool hold } ? hold : null;
        }
        catch (Exception error)
            when (error is HttpRequestException or JsonException or NotSupportedException
                || (error is OperationCanceledException && !ct.IsCancellationRequested)
            )
        {
            return null;
        }
    }
}
