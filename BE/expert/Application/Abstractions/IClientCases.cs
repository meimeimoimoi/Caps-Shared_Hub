namespace Caps.Expert.Application.Abstractions;

/// <summary>Review cases a user still has open as a client, kept by the workflow service.</summary>
public interface IClientCases
{
    /// <summary>
    /// How many cases the user booked that have not ended; throws OPEN_CASES_UNAVAILABLE when the workflow
    /// service cannot answer, so an application is never sent unchecked.
    /// </summary>
    Task<int> CountOpenAsync(Guid userId, CancellationToken ct);
}
