using System.Text.Json;
using Caps.Common.Api;
using Caps.Common.Security;

namespace Caps.Notification.Features.AuditLogs;

/// <summary>Resolves display names and verifies eligible alert recipients with Auth.</summary>
public sealed class AuditAccountNameClient(HttpClient client, IConfiguration configuration)
{
    public async Task<string?> GetAsync(Guid accountId, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(
            HttpMethod.Get,
            $"internal/audit-accounts/{accountId:D}/name"
        );
        var name = await LookupAsync<string>(request, ct);
        return string.IsNullOrWhiteSpace(name) ? null : name.Trim();
    }

    public async Task<Guid[]> GetAlertRecipientsAsync(Guid actorId, CancellationToken ct)
    {
        var recipients = new List<Guid>();
        foreach (
            var batch in DesignatedRecipients().Where(id => id != actorId).Distinct().Chunk(100)
        )
        {
            var eligible = await LookUpEligibleAsync(batch, ct);
            recipients.AddRange(batch.Intersect(eligible));
        }
        return recipients.ToArray();
    }

    public async Task<bool> CanReceiveAlertsAsync(Guid accountId, CancellationToken ct) =>
        DesignatedRecipients().Contains(accountId)
        && (await LookUpEligibleAsync([accountId], ct)).Contains(accountId);

    private IEnumerable<Guid> DesignatedRecipients() =>
        configuration
            .GetSection("SensitiveAudit:AlertRecipients")
            .GetChildren()
            .Select(entry => Guid.TryParse(entry.Value, out var id) ? id : Guid.Empty)
            .Where(id => id != Guid.Empty);

    private async Task<Guid[]> LookUpEligibleAsync(Guid[] accountIds, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(
            HttpMethod.Post,
            "internal/audit-accounts/alert-recipients"
        )
        {
            Content = JsonContent.Create(accountIds),
        };
        return await LookupAsync<Guid[]>(request, ct) ?? [];
    }

    private async Task<T?> LookupAsync<T>(HttpRequestMessage request, CancellationToken ct)
        where T : class
    {
        var key = configuration["SensitiveAudit:AuthLookupKey"];
        if (client.BaseAddress is null || string.IsNullOrWhiteSpace(key))
        {
            return null;
        }

        request.Headers.Add(RequireInternalKeyAttribute.Header, key);
        try
        {
            using var response = await client.SendAsync(request, ct);
            if (!response.IsSuccessStatusCode)
            {
                return null;
            }

            var result = await response.Content.ReadFromJsonAsync<ApiResponse<T>>(ct);
            return result is { Success: true } ? result.Data : null;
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
