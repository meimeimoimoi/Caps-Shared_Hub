using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace Caps.Auth.Api;

/// <summary>Public invalidations only. Documents and receipts still require their normal API checks.</summary>
[AllowAnonymous]
public sealed class LegalPublicationHub : Hub;

public sealed class LegalPublicationUpdates(
    IHubContext<LegalPublicationHub> hub,
    ILogger<LegalPublicationUpdates> logger
)
{
    public async Task NotifyAsync(string kind)
    {
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(3));
            await hub.Clients.All.SendAsync("publicationChanged", kind, timeout.Token);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to announce legal publication change for {Kind}", kind);
        }
    }
}
