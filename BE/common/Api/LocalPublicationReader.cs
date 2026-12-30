using System.Net.Http.Json;
using Caps.Common.Application;
using Caps.Common.Domain;
using Microsoft.Extensions.DependencyInjection;

namespace Caps.Common.Api;

/// <summary>Development-only client for local Auth publications. Never forwards user credentials.</summary>
public sealed class LocalPublicationReader(HttpClient client) : ILegalPublicationReader
{
    private sealed record Section(string Title, string Body);

    private sealed record Text(string Title, string Intro, Section[] Sections);

    private sealed record Copy(Text Vi);

    private sealed record Revision(Guid Id, int Version, Copy Copy);

    private sealed record Result(Guid? CurrentId, Revision[] Versions);

    private sealed record Envelope(Result Data);

    public async Task<LegalPublication?> CurrentAsync(string kind, CancellationToken ct)
    {
        try
        {
            var data =
                (
                    await client.GetFromJsonAsync<Envelope>(
                        "api/v1/users/legal/" + Uri.EscapeDataString(kind),
                        ct
                    )
                )?.Data
                ?? throw new InvalidOperationException();
            if (data.CurrentId == null)
                return null;
            var row = data.Versions.Single(v => v.Id == data.CurrentId);
            var text = row.Copy.Vi;
            return new(
                row.Id,
                row.Version,
                string.Join(
                    "\n\n",
                    new[] { text.Title, text.Intro }.Concat(
                        text.Sections.Select(s => s.Title + "\n" + s.Body)
                    )
                )
            );
        }
        catch (Exception e)
            when (!ct.IsCancellationRequested
                && e
                    is HttpRequestException
                        or TaskCanceledException
                        or InvalidOperationException
                        or System.Text.Json.JsonException
            )
        {
            throw new AppException(
                ErrorType.Unavailable,
                "LEGAL_UNAVAILABLE",
                "The active publication could not be verified."
            );
        }
    }
}

/// <summary>Registers the local reader exclusively in development hosts.</summary>
public static class LocalPublicationSetup
{
    public static void AddLocalPublications(this IServiceCollection services)
    {
        services
            .AddHttpClient<ILegalPublicationReader, LocalPublicationReader>(c =>
            {
                c.BaseAddress = new Uri("http://localhost:5194/");
                c.Timeout = TimeSpan.FromSeconds(5);
            })
            .ConfigurePrimaryHttpMessageHandler(() =>
                new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }
            );
    }
}
