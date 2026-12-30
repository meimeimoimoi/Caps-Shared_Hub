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
        if (!builder.Environment.IsDevelopment() || !section.GetValue<bool>("Enabled"))
            return;
        // FIX-06.17: the policy history lives in the disposable D03 database, never in a shared one.
        var pg = new NpgsqlConnectionStringBuilder(connection);
        if (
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
        if (fixture != Guid.Empty && section.GetValue<bool>("ChatFixtureClock"))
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
        else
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
                section.GetSection("Operators").Get<Guid[]>(),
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
