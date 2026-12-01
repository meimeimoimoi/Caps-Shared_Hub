using Caps.Auth.Domain.Users;

namespace Caps.Auth.Application.Common;

/// <summary>Sends account emails (verification, password reset) through the outbox, with a cooldown.</summary>
public interface IAccountEmailQueue
{
    /// <summary>
    /// Replaces any unused token of the purpose and queues the email (verification or password reset).
    /// Throws EMAIL_COOLDOWN when one was requested too recently.
    /// </summary>
    Task QueueAsync(User user, string purpose, CancellationToken ct);

    /// <summary>
    /// Emails the suspended owner a one-time appeal link. With onlyIfMissing, nothing is sent when they already
    /// explained or still hold a usable link, so signing in again does not spam them.
    /// </summary>
    Task QueueAppealAsync(User user, bool onlyIfMissing, CancellationToken ct);
}
