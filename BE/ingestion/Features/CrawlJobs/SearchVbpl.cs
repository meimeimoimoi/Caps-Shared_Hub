using System.Text.Json;
using Caps.Common.Application;
using Caps.Ingestion.DTOs.Responses;

namespace Caps.Ingestion.Features.CrawlJobs;

public sealed record SearchVbplQuery(string Keyword, int Page);

public sealed class SearchVbplHandler(IHttpClientFactory clients, ILogger<SearchVbplHandler> logger)
    : IQueryHandler<SearchVbplQuery, VbplSearchResponse>
{
    public async Task<VbplSearchResponse> HandleAsync(SearchVbplQuery query, CancellationToken ct)
    {
        var keyword = query.Keyword.Trim();
        if (keyword.Length is < 1 or > 200 || keyword.Any(char.IsControl))
        {
            throw IngestionErrors.InvalidSearchKeyword();
        }

        if (query.Page is < 1 or > 1000)
        {
            throw IngestionErrors.InvalidPaging(1000);
        }

        using var client = clients.CreateClient("Crawler");
        using var body = new StringContent(keyword);
        try
        {
            using var response = await client.PostAsync($"search/{query.Page}", body, ct);
            response.EnsureSuccessStatusCode();
            var results = await response.Content.ReadFromJsonAsync<VbplSearchResponse>(ct);
            return results is { Items: not null, PageSize: > 0, Total: >= 0 }
                ? results
                : throw IngestionErrors.VbplSearchUnavailable();
        }
        catch (Exception ex)
            when (ex is HttpRequestException or JsonException
                || (ex is OperationCanceledException && !ct.IsCancellationRequested)
            )
        {
            logger.LogWarning(ex, "VBPL search failed");
            throw IngestionErrors.VbplSearchUnavailable();
        }
    }
}
