namespace Caps.Common.Persistence;

/// <summary>Local fixture adapter. Each participant can only report its own result.</summary>
public interface IFixtureClosureStep
{
    string Service { get; }
    Task<FixtureReceipt> ProcessAsync(Guid subject, CancellationToken ct);
}
