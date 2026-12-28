using Caps.Expert.Domain.Profiles;

namespace Caps.Expert.Application.Abstractions;

/// <summary>Requests to add or replace an expertise field, with their expert.</summary>
public interface IFieldChangeRequests
{
    /// <summary>The expert's requests in any status, newest first, tracked for changes.</summary>
    Task<IReadOnlyList<FieldChangeRequest>> ListByProfileAsync(
        Guid profileId,
        CancellationToken ct
    );

    /// <summary>Requests waiting for a reviewer with their experts, oldest submission first.</summary>
    Task<IReadOnlyList<FieldChangeRequest>> ListPendingAsync(CancellationToken ct);

    /// <summary>The request with its expert, tracked for changes.</summary>
    Task<FieldChangeRequest?> FindAsync(Guid id, CancellationToken ct);

    /// <summary>Account id of the request's expert, without tracking anything.</summary>
    Task<Guid?> FindExpertUserIdAsync(Guid id, CancellationToken ct);

    void Add(FieldChangeRequest request);
}
