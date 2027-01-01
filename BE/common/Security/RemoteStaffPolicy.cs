using System.Net.Http.Json;
using Caps.Common.Application;
using Microsoft.Extensions.Configuration;

namespace Caps.Common.Security;

// Scoped so the permission and action filters use the same policy revision.
internal sealed class RemoteStaffPolicy(IHttpClientFactory clients, IConfiguration config)
    : IStaffPolicy
{
    private Task<StaffPolicy>? current;

    public Task<StaffPolicy> ReadAsync(CancellationToken ct) => current ??= FetchAsync(ct);

    private async Task<StaffPolicy> FetchAsync(CancellationToken ct)
    {
        var origin = new Uri(config["Jwt:JwksUrl"]!);
        try
        {
            var client = clients.CreateClient(nameof(RemoteStaffPolicy));
            var result = await client.GetFromJsonAsync<PolicyResponse>(
                new Uri(origin, "/internal/staff-policy"),
                ct
            );
            if (
                result?.Enabled is not bool enabled
                || result.Version is not long version
                || version < 0
            )
            {
                throw CommonErrors.SessionCheckUnavailable();
            }
            return new StaffPolicy(enabled, version);
        }
        catch (Exception e)
            when (e
                    is HttpRequestException
                        or System.Text.Json.JsonException
                        or TaskCanceledException
            )
        {
            throw CommonErrors.SessionCheckUnavailable();
        }
    }

    private sealed record PolicyResponse(bool? Enabled, long? Version);
}
