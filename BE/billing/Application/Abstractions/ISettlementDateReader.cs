namespace Caps.Billing.Application.Abstractions;

/// <summary>Reads the recorded settlement time without loading monetary details.</summary>
public interface ISettlementDateReader
{
    Task<DateTimeOffset?> FindAsync(Guid reviewCaseId, CancellationToken ct);
}
