namespace Caps.Auth.Application.Abstractions.Persistence;

/// <summary>Writes the authentication log; the request's address, port and trace id are filled in for the caller.</summary>
public interface IAuthenticationLog
{
    /// <summary>Adds an entry that is saved with the current unit of work.</summary>
    void Record(
        string eventType,
        Guid? userId,
        string? authMethod = null,
        Guid? sessionReference = null,
        string? reasonCode = null
    );

    /// <summary>
    /// Saves a failed authentication attempt on its own, so it survives the rollback of the failed request. A storage error is
    /// logged and swallowed: the caller's own error still reaches the client.
    /// </summary>
    Task RecordFailureAsync(
        Guid? userId,
        string authMethod,
        string reasonCode,
        CancellationToken ct,
        string eventType = "LOGIN_FAILED"
    );
}
