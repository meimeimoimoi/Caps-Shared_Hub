using System.Text.Json;
using Caps.Common.Api;
using Caps.Common.Security;

namespace Caps.Notification.Features.AuditLogs;

/// <summary>Resolves a display name without making alert delivery depend on Auth availability.</summary>
public sealed class AuditAccountNameClient(HttpClient client, IConfiguration configuration)
{
    public async Task<string?> GetAsync(Guid accountId, CancellationToken ct)
    {
        var key = configuration["SensitiveAudit:AuthLookupKey"];
        if (client.BaseAddress is null || string.IsNullOrWhiteSpace(key))
        {
            return null;
        }

        using var request = new HttpRequestMessage(HttpMethod.Get, $"internal/audit-accounts/{accountId:D}/name");
        request.Headers.Add(RequireInternalKeyAttribute.Header, key);
        try
        {
            using var response = await client.SendAsync(request, ct);
            if (!response.IsSuccessStatusCode)
            {
                return null;
            }

            var result = await response.Content.ReadFromJsonAsync<ApiResponse<string>>(ct);
            return result is { Success: true, Data: { } name } && !string.IsNullOrWhiteSpace(name)
                ? name.Trim()
                : null;
        }
        catch (Exception error) when (error is HttpRequestException or JsonException or NotSupportedException
            || (error is OperationCanceledException && !ct.IsCancellationRequested))
        {
            return null;
        }
    }
}
