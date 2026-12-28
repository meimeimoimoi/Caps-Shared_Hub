using Caps.Common.Security;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Infrastructure.Integrations;

namespace Caps.Expert.Api.Configuration;

/// <summary>Links the expert service to the workflow service's count of a user's open cases.</summary>
public static class ExpertClientCasesSetup
{
    /// <summary>
    /// Registers the client; <c>Workflow:Url</c> is required and <c>Workflow:InternalKey</c> (workflow's
    /// InternalApi:Key, from user-secrets or .env) must match, otherwise submitting answers 503.
    /// </summary>
    public static IServiceCollection AddExpertClientCases(
        this IServiceCollection services,
        IConfiguration config
    )
    {
        var url =
            config["Workflow:Url"]
            ?? throw new InvalidOperationException("Workflow:Url is not configured.");
        var key = config["Workflow:InternalKey"];
        services.AddHttpClient<IClientCases, WorkflowClientCases>(http =>
        {
            http.BaseAddress = new Uri(url.TrimEnd('/') + "/");
            http.Timeout = TimeSpan.FromSeconds(10);
            if (!string.IsNullOrEmpty(key))
                http.DefaultRequestHeaders.Add(RequireInternalKeyAttribute.Header, key);
        });
        return services;
    }
}
