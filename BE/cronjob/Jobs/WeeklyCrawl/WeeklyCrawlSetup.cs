using Microsoft.Extensions.Options;

namespace Caps.Cronjob.Jobs.WeeklyCrawl;

public static class WeeklyCrawlSetup
{
    /// <summary>Registers the weekly crawl job and the HTTP client it uses to call ingestion's /internal API.</summary>
    public static IServiceCollection AddWeeklyCrawl(this IServiceCollection services)
    {
        services
            .AddOptions<WeeklyCrawlOptions>()
            .BindConfiguration(WeeklyCrawlOptions.Section)
            .Validate(
                o => o.IsValid(),
                "Jobs:WeeklyCrawl needs DayOfWeek, Hour 0-23, Sources, CheckEvery, IngestionUrl and InternalKey when Enabled."
            )
            .ValidateOnStart();
        services.AddHttpClient(
            WeeklyCrawlJob.HttpClientName,
            (sp, client) =>
            {
                var o = sp.GetRequiredService<IOptions<WeeklyCrawlOptions>>().Value;
                client.BaseAddress = new Uri(o.IngestionUrl);
                client.DefaultRequestHeaders.Add("X-Internal-Key", o.InternalKey);
                client.Timeout = TimeSpan.FromSeconds(30);
            }
        );
        services.AddHostedService<WeeklyCrawlJob>();
        return services;
    }
}
