namespace Caps.Billing.Application.Abstractions;

/// <summary>The email a client paid a case fee with, so the notices about their refund reach them.</summary>
public interface ICasePayerEmail
{
    /// <summary>From the client's latest successful fee payment for the case; null when none recorded one.</summary>
    Task<string?> FindPayerEmailAsync(Guid reviewCaseId, Guid userId, CancellationToken ct);
}
