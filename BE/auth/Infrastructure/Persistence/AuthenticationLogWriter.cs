using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Abstractions.Security;
using Caps.Auth.Domain.Sessions;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Caps.Auth.Infrastructure.Persistence;

/// <summary>Adds authentication log entries, stamped with the request's verified origin.</summary>
public sealed class AuthenticationLogWriter(
    AuthDbContext db,
    IServiceScopeFactory scopes,
    IRequestOrigin origin,
    TimeProvider clock,
    ILogger<AuthenticationLogWriter> logger
) : IAuthenticationLog
{
    private static readonly System.Diagnostics.Metrics.Meter Meter = new(
        "Caps.Auth.AuthenticationLog"
    );
    private static readonly System.Diagnostics.Metrics.Counter<long> MissingPort =
        Meter.CreateCounter<long>("caps.auth.unverified_source_port");

    public void Record(
        string eventType,
        Guid? userId,
        string? authMethod = null,
        Guid? sessionReference = null,
        string? reasonCode = null
    ) =>
        db.AuthenticationLogs.Add(
            Entry(eventType, userId, authMethod, sessionReference, reasonCode)
        );

    public async Task RecordFailedLoginAsync(
        Guid? userId,
        string authMethod,
        string reasonCode,
        CancellationToken ct
    )
    {
        var entry = Entry(
            AuthenticationLog.Events.LoginFailed,
            userId,
            authMethod,
            null,
            reasonCode
        );
        try
        {
            // A fresh context: the request's own context may hold changes that must not be saved
            await using var scope = scopes.CreateAsyncScope();
            var own = scope.ServiceProvider.GetRequiredService<AuthDbContext>();
            own.AuthenticationLogs.Add(entry);
            await own.SaveChangesAsync(ct);
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            logger.LogError(
                error,
                "Failed sign-in could not be written to the authentication log."
            );
        }
    }

    private AuthenticationLog Entry(
        string eventType,
        Guid? userId,
        string? authMethod,
        Guid? sessionReference,
        string? reasonCode
    )
    {
        var entry = AuthenticationLog.Record(
            eventType,
            userId,
            authMethod,
            sessionReference,
            reasonCode,
            origin.IpAddress,
            origin.SourcePort,
            origin.CorrelationId,
            clock.GetUtcNow()
        );
        // A request came in but the entry point did not vouch for its port: count these, never block on them
        if (entry.IpAddress is not null && entry.SourcePort is null)
        {
            MissingPort.Add(1);
            logger.LogWarning(
                "Authentication log {EventType} has no verified source port.",
                eventType
            );
        }
        return entry;
    }
}
