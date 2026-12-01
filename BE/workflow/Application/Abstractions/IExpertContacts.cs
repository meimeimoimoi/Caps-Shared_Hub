namespace Caps.Workflow.Application.Abstractions;

/// <summary>The expert's current name and contact email, read for staff notices.</summary>
public interface IExpertContacts
{
    /// <summary>Never throws: an unreachable expert service gives (null, null).</summary>
    Task<(string? Name, string? Email)> FindAsync(Guid expertProfileId, CancellationToken ct);
}
