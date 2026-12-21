using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Infrastructure.Persistence;
using Caps.Common.Domain;
using Npgsql;

namespace Caps.Auth.Api.Configuration;

internal static partial class LocalClosureSetup
{
    internal static void ConfigureFixtureClosure(
        this WebApplicationBuilder builder,
        string connection
    )
    {
        if (
            !builder.Environment.IsDevelopment()
            || !builder.Configuration.GetValue<bool>("Fix06:Enabled")
            || builder.Configuration.GetValue<Guid?>("Fix06:ClosureSubject") is not { } user
            || user == Guid.Empty
        )
        {
            return;
        }
        var pg = new NpgsqlConnectionStringBuilder(connection);
        if (pg.Host != "127.0.0.1" || !Fixture().IsMatch(pg.Database ?? ""))
        {
            throw new InvalidOperationException(
                "Account closure requires a disposable D03 database."
            );
        }
        builder.Services.AddScoped<ILocalClosureJournal>(s => new LocalClosureJournal(
            s.GetRequiredService<AuthDbContext>(),
            user,
            new WorkCalendar(
                builder.Configuration.GetSection("WorkCalendar:Holidays").Get<string[]>() ?? []
            ),
            builder.Configuration.GetValue<bool>("Fix06:ThirdParty"),
            builder.Configuration.GetSection("Fix06:Operators").Get<Guid[]>(),
            builder.Configuration.GetSection("Fix06:Approvers").Get<Guid[]>(),
            s.GetRequiredService<TimeProvider>()
        ));
    }

    internal static async Task InitializeFixtureClosureAsync(this WebApplication app)
    {
        await using var scope = app.Services.CreateAsyncScope();
        if (scope.ServiceProvider.GetService<ILocalClosureJournal>() is null)
            return;
        var db = scope.ServiceProvider.GetRequiredService<AuthDbContext>();
        await LocalClosureJournal.InitializeAsync(db, app.Lifetime.ApplicationStopping);
    }

    [System.Text.RegularExpressions.GeneratedRegex("^d03-[a-f0-9]{12}$")]
    private static partial System.Text.RegularExpressions.Regex Fixture();
}
