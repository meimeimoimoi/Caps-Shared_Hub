using Microsoft.AspNetCore.Builder;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Npgsql;

namespace Caps.Common.Persistence;

/// <summary>Minimal status, without monetary amounts, identity data, URLs or file paths.</summary>
public sealed record FixtureReceipt(string State, string Reason, DateTimeOffset? Recheck = null);

/// <summary>Postgres mailbox for a single explicitly paired test account in one disposable D03 database.</summary>
public static partial class FixtureClosure
{
    [System.Text.RegularExpressions.GeneratedRegex("^d03-[a-f0-9]{12}$")]
    private static partial System.Text.RegularExpressions.Regex Fixture();

    public static void AddFixtureClosure<TContext, TStep>(this WebApplicationBuilder builder)
        where TContext : DbContext
        where TStep : class, IFixtureClosureStep
    {
        if (
            builder.Environment.IsDevelopment()
            && builder.Configuration.GetValue<bool>("Fix06:Enabled")
            && builder.Configuration.GetValue<Guid?>("Fix06:ClosureSubject") is { } id
            && id != Guid.Empty
        )
        {
            builder.Services.AddScoped<IFixtureClosureStep, TStep>();
            builder.Services.AddHostedService<Worker<TContext>>();
        }
    }

    public static async Task<bool> RunAsync(
        DbContext db,
        IFixtureClosureStep step,
        Guid subject,
        TimeProvider clock,
        CancellationToken ct
    )
    {
        var pg = new NpgsqlConnectionStringBuilder(db.Database.GetConnectionString());
        if (
            subject == Guid.Empty
            || pg.Host != "127.0.0.1"
            || !Fixture().IsMatch(pg.Database ?? "")
            || step.Service is not ("Expert" or "Workflow" or "Notification" or "Billing")
        )
        {
            throw new InvalidOperationException("Not a paired local closure fixture.");
        }
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var now = clock.GetUtcNow();
        var ticket = await db
            .Database.SqlQuery<Guid>(
                $"""
                SELECT ticket AS "Value" FROM identity.closure_local
                WHERE subject={subject} AND {step.Service}=ANY(pending)
                AND NOT EXISTS(SELECT 1 FROM identity.closure_receipt_local r
                    WHERE r.ticket=closure_local.ticket AND r.service={step.Service} AND r.recheck>{now})
                FOR UPDATE SKIP LOCKED
                """
            )
            .ToArrayAsync(ct);
        if (ticket.Length == 0)
            return false;
        var result = await step.ProcessAsync(subject, ct);
        if (
            result.State is not ("Confirmed" or "Held" or "Review")
            || string.IsNullOrWhiteSpace(result.Reason)
            || result.Reason.Length > 64
            || result.Reason.Any(c => !char.IsAsciiLetterOrDigit(c) && c != '-')
        )
        {
            throw new InvalidOperationException("Invalid closure outcome.");
        }
        DateTimeOffset? recheck =
            result.State == "Confirmed" ? null : result.Recheck ?? now.AddHours(24);
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO identity.closure_receipt_local(ticket,service,state,reason,checked_at,recheck)
            VALUES({ticket[0]},{step.Service},{result.State},{result.Reason},{now},{recheck})
            ON CONFLICT(ticket,service) DO UPDATE SET state=excluded.state,reason=excluded.reason,
                checked_at=excluded.checked_at,recheck=excluded.recheck
            """,
            ct
        );
        if (result.State == "Confirmed")
        {
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"""
                UPDATE identity.closure_local SET pending=array_remove(pending,{step.Service})
                WHERE ticket={ticket[0]}
                """,
                ct
            );
        }
        await tx.CommitAsync(ct);
        return true;
    }

    private sealed class Worker<TContext>(
        IServiceScopeFactory scopes,
        IConfiguration config,
        TimeProvider clock,
        ILogger<Worker<TContext>> logger
    ) : BackgroundService
        where TContext : DbContext
    {
        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            var subject = config.GetValue<Guid>("Fix06:ClosureSubject");
            while (!stoppingToken.IsCancellationRequested)
            {
                try
                {
                    await using var scope = scopes.CreateAsyncScope();
                    var services = scope.ServiceProvider;
                    await RunAsync(
                        services.GetRequiredService<TContext>(),
                        services.GetRequiredService<IFixtureClosureStep>(),
                        subject,
                        clock,
                        stoppingToken
                    );
                }
                catch (Exception e) when (!stoppingToken.IsCancellationRequested)
                {
                    logger.LogWarning("Fixture closure pending ({Type})", e.GetType().Name);
                }
                await Task.Delay(TimeSpan.FromMinutes(1), clock, stoppingToken);
            }
        }
    }
}
