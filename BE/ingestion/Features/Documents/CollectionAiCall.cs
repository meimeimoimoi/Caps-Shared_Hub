using System.Net;

namespace Caps.Ingestion.Features.Documents;

/// <summary>Runs one read or delete against ai-service for the collection pages, failing fast with AI_SERVICE_UNAVAILABLE.</summary>
internal static class CollectionAiCall
{
    // The shared HttpClient waits 10 min for embedding; these calls should fail fast when ai-service is down
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(30);

    public static async Task<T> RunAsync<T>(
        Func<CancellationToken, Task<T>> call,
        CancellationToken ct
    )
    {
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(Timeout);
        try
        {
            return await call(cts.Token);
        }
        catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.NotFound)
        {
            throw IngestionErrors.DocumentNotFound();
        }
        catch (HttpRequestException)
        {
            throw IngestionErrors.AiServiceUnavailable("AI vector service is unavailable.");
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw IngestionErrors.AiServiceUnavailable("AI vector service timed out.");
        }
    }
}
