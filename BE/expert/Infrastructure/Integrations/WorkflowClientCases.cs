using System.Net.Http.Json;
using System.Text.Json;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Domain;
using Microsoft.Extensions.Logging;

namespace Caps.Expert.Infrastructure.Integrations;

/// <summary>Reads the user's open cases from the workflow service's internal endpoint.</summary>
public sealed class WorkflowClientCases(HttpClient http, ILogger<WorkflowClientCases> logger)
    : IClientCases
{
    public async Task<int> CountOpenAsync(Guid userId, CancellationToken ct)
    {
        CountEnvelope? body;
        try
        {
            body = await http.GetFromJsonAsync<CountEnvelope>(
                $"internal/users/{userId}/open-cases",
                ct
            );
        }
        catch (Exception e)
            when (e is HttpRequestException or JsonException
                || (e is TaskCanceledException && !ct.IsCancellationRequested)
            )
        {
            logger.LogWarning(e, "Reading open cases from workflow failed");
            throw ExpertErrors.OpenCasesUnavailable();
        }
        return body?.Data?.AsClient ?? throw ExpertErrors.OpenCasesUnavailable();
    }

    private sealed record CountEnvelope(OpenCases? Data);

    private sealed record OpenCases(int AsClient);
}
