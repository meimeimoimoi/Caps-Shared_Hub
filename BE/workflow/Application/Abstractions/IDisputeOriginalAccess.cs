namespace Caps.Workflow.Application.Abstractions;

/// <summary>Scopes original-file access to one case assignment and one signed staff session.</summary>
public sealed record DisputeOriginalAccessKey(
    Guid DisputeId,
    Guid AssignmentRevision,
    string SessionScope
);

/// <summary>A temporary grant to open originals in the assigned dispute.</summary>
public sealed record DisputeOriginalAccessGrant(Guid Id, DateTimeOffset ExpiresAt);

/// <summary>Stores temporary access granted by a fresh staff verification.</summary>
public interface IDisputeOriginalAccess
{
    Task SetAsync(
        DisputeOriginalAccessKey key,
        DisputeOriginalAccessGrant grant,
        CancellationToken ct
    );
    Task<DisputeOriginalAccessGrant?> FindAsync(DisputeOriginalAccessKey key, CancellationToken ct);
}
