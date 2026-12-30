using Caps.Auth.Application.Abstractions.Persistence;

namespace Caps.Auth.UnitTests;

/// <summary>Keeps what the handlers write to the authentication log, as (event, user, reason).</summary>
internal sealed class RecordingAuthenticationLog : IAuthenticationLog
{
    public List<(string Event, Guid? UserId, string? Reason)> Entries { get; } = [];

    public void Record(
        string eventType,
        Guid? userId,
        string? authMethod = null,
        Guid? sessionReference = null,
        string? reasonCode = null
    ) => Entries.Add((eventType, userId, reasonCode));

    public Task RecordFailureAsync(
        Guid? userId,
        string authMethod,
        string reasonCode,
        CancellationToken ct,
        string eventType = "LOGIN_FAILED"
    )
    {
        Entries.Add((eventType, userId, reasonCode));
        return Task.CompletedTask;
    }
}
