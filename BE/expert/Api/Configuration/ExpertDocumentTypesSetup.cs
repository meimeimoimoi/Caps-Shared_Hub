using Caps.Expert.Application.Abstractions;
using Caps.Expert.Infrastructure.Integrations;

namespace Caps.Expert.Api.Configuration;

/// <summary>Links the expert service to the workflow service's document type catalog.</summary>
public static class ExpertDocumentTypesSetup
{
    /// <summary>Registers the catalog client; <c>Workflow:Url</c> is required.</summary>
    public static IServiceCollection AddExpertDocumentTypes(
        this IServiceCollection services,
        IConfiguration config
    )
    {
        var url =
            config["Workflow:Url"]
            ?? throw new InvalidOperationException("Workflow:Url is not configured.");
        services.AddHttpClient<IDocumentTypeCatalog, WorkflowDocumentTypes>(http =>
        {
            http.BaseAddress = new Uri(url.TrimEnd('/') + "/");
            http.Timeout = TimeSpan.FromSeconds(10);
        });
        return services;
    }
}
