using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using Caps.Common.Api;

namespace Caps.Notification.Features.AuditLogs;

public sealed class DisputeAuditScope(
    HttpClient client,
    IConfiguration configuration,
    TimeProvider clock
)
{
    public async Task<Guid[]?> GetAsync(
        Guid investigator,
        string authorization,
        CancellationToken ct
    )
    {
        if (
            !AuthenticationHeaderValue.TryParse(authorization, out var bearer)
            || !string.Equals(bearer.Scheme, "Bearer", StringComparison.OrdinalIgnoreCase)
            || string.IsNullOrWhiteSpace(bearer.Parameter)
        )
        {
            return [];
        }

        if (client.BaseAddress is null)
        {
            return null;
        }

        using var request = new HttpRequestMessage(
            HttpMethod.Get,
            "api/v1/admin/review-cases/disputes/audit-scope"
        );
        request.Headers.Authorization = bearer;
        try
        {
            using var response = await client.SendAsync(request, ct);
            if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
            {
                return [];
            }
            if (!response.IsSuccessStatusCode)
            {
                return null;
            }

            var scope = await response.Content.ReadFromJsonAsync<ApiResponse<Guid[]>>(ct);
            if (scope is not { Success: true, Data: { } caseIds })
            {
                return null;
            }

            var now = clock.GetUtcNow();
            var grants = configuration.GetSection(
                $"SensitiveAudit:ExceptionalGrants:{investigator:D}"
            );
            var approvedCaseIds = grants
                .GetChildren()
                .Where(grant =>
                    Guid.TryParse(grant["ApprovedBy"], out var approver)
                    && approver != Guid.Empty
                    && approver != investigator
                    && !string.IsNullOrWhiteSpace(grant["Reason"])
                    && DateTimeOffset.TryParse(
                        grant["ExpiresAt"],
                        CultureInfo.InvariantCulture,
                        DateTimeStyles.AssumeUniversal,
                        out var expiry
                    )
                    && expiry > now
                )
                .Select(grant => Guid.TryParse(grant.Key, out var caseId) ? caseId : Guid.Empty);

            return caseIds
                .Concat(approvedCaseIds)
                .Where(id => id != Guid.Empty)
                .Distinct()
                .ToArray();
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
