using System.Net;
using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Infrastructure.Persistence;
using Npgsql;

namespace Caps.Workflow.Api.Configuration;

internal static class LocalPrivacySetup
{
    internal static void ConfigureLocalPrivacy(
        this WebApplicationBuilder builder,
        string connection
    )
    {
        var section = builder.Configuration.GetSection("Fix06");
        if (!builder.Environment.IsDevelopment())
            return;
        var shared = section.GetValue<bool>("LocalPolicyEnabled");
        if (!shared && !section.GetValue<bool>("Enabled"))
            return;
        var pg = new NpgsqlConnectionStringBuilder(connection);
        if (shared)
        {
            if (
                section.GetValue<bool>("Enabled")
                || builder.Configuration.GetValue<bool>("D03:BusinessEnabled")
                || pg.Host is not ("localhost" or "127.0.0.1" or "::1")
                || pg.Database != "shared_hub_db"
                || pg.Username != "caps_workflow"
            )
            {
                throw new InvalidOperationException(
                    "Local policy requires the development Workflow database."
                );
            }

            builder.Services.AddScoped<ILocalPrivacyQueries, LocalPrivacyQueries>();
            if (
                Uri.TryCreate(builder.Configuration["Storage:ServiceUrl"], UriKind.Absolute, out var storage)
                && storage.IsLoopback
                && storage.Scheme == Uri.UriSchemeHttp
            )
            {
                builder.Services.AddSingleton(
                    new BusinessErasure.BusinessErasureReviewers(
                        new HashSet<Guid>(),
                        new Dictionary<Guid, IReadOnlySet<Guid>>(),
                        (section.GetSection("Editors").Get<Guid[]>() ?? []).ToHashSet()
                    )
                );
                builder.Services.AddScoped<IBusinessErasure, BusinessErasure>();
                builder.Services.AddHostedService<ErasureRetryWorker>();
                if (section.GetValue<bool>("RunMaintenance"))
                {
                    var start = section.GetValue<DateTimeOffset>("RetentionStartsAt");
                    if (start == default)
                        throw new InvalidOperationException("Configure a local retention start first.");
                    builder.Services.AddSingleton(RetentionStart.ForSharedLocal(start));
                    // Keep archive and account-closure operations out of the shared database.
                    builder.Services.AddScoped<LocalRetention>();
                    builder.Services.AddHostedService<LocalRetentionWorker>();
                }
            }
        }
        else if (
            !IPAddress.TryParse(pg.Host, out var host)
            || !IPAddress.IsLoopback(host)
            || !BusinessErasureSetup.FixtureName().IsMatch(pg.Database ?? string.Empty)
        )
        {
            throw new InvalidOperationException(
                "The local privacy policy requires a disposable D03 database."
            );
        }
        var editors = section.GetSection("Editors").Get<Guid[]>() ?? [];
        var approvers = section.GetSection("Approvers").Get<Guid[]>() ?? [];
        var fixture = section.GetValue<Guid>("FixtureId");
        if (!shared && fixture != Guid.Empty && section.GetValue<bool>("ChatFixtureClock"))
        {
            builder.Services.AddSingleton<ITemporaryChatStore>(provider =>
            {
                _ = provider.GetRequiredService<LocalFixturePolicy>();
                return new TemporaryChatStore(
                    new FixtureClock(fixture),
                    provider.GetRequiredService<ILocalPrivacyJournal>()
                );
            });
        }
        else if (!shared)
        {
            builder.Services.AddSingleton<ITemporaryChatStore, TemporaryChatStore>();
        }
        builder.Services.AddSingleton<ILocalPrivacyJournal>(provider =>
        {
            var journal = new LocalPrivacyJournal(
                PolicyHistory.Postgres(NpgsqlDataSource.Create(connection)),
                editors,
                approvers,
                provider.GetRequiredService<TimeProvider>(),
                shared ? [] : section.GetSection("Operators").Get<Guid[]>(),
                provider.GetService<LocalFixturePolicy>()
            );
            journal.RefreshDistribution();
            return journal;
        });
    }

    // Only the isolated development store advances. JWT, database and policy time stay real.
    private sealed class FixtureClock(Guid fixture) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow()
        {
            var path = Path.Combine(Path.GetTempPath(), $"fix06-{fixture:N}.minutes");
            var minutes = File.Exists(path)
                ? int.Parse(
                    File.ReadAllText(path),
                    global::System.Globalization.CultureInfo.InvariantCulture
                )
                : 0;
            if (minutes is < 0 or > 1440)
                throw new InvalidOperationException("Invalid chat fixture offset.");
            return TimeProvider.System.GetUtcNow().AddMinutes(minutes);
        }
    }
}
