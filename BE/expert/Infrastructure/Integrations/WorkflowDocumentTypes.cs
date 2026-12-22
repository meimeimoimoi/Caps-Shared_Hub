using System.Net.Http.Json;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Domain;
using Microsoft.Extensions.Logging;

namespace Caps.Expert.Infrastructure.Integrations;

/// <summary>Reads the document type catalog from the workflow service's public template list.</summary>
public sealed class WorkflowDocumentTypes(HttpClient http, ILogger<WorkflowDocumentTypes> logger)
    : IDocumentTypeCatalog
{
    public async Task<string[]?> FieldsOfAsync(string documentType, CancellationToken ct)
    {
        TemplateList? list;
        try
        {
            // Suspended templates stay bookable (suspension only stops new drafting), so they can be priced
            list = await http.GetFromJsonAsync<TemplateList>(
                "api/v1/templates?includeSuspended=true",
                ct
            );
        }
        catch (Exception e)
            when (e is HttpRequestException
                || (e is TaskCanceledException && !ct.IsCancellationRequested)
            )
        {
            logger.LogWarning(e, "Reading document types from workflow failed");
            throw ExpertErrors.DocumentTypesUnavailable();
        }
        var fields = list?.Data?.FirstOrDefault(x => x.Code == documentType)?.ExpertFields;
        return fields is { Length: > 0 } ? fields : null;
    }

    private sealed record TemplateList(TemplateItem[]? Data);

    private sealed record TemplateItem(string Code, string[]? ExpertFields);
}
