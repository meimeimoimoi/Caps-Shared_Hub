using System.Security.Cryptography;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Passwords;

/// <summary>Retrieves anonymous progress using a private tracking code.</summary>
public sealed record TrackLocalClosureQuery(Guid TrackingKey);

/// <summary>Supports follow-up after sessions have been revoked.</summary>
public sealed class TrackLocalClosureHandler(IEnumerable<ILocalClosureJournal> journals)
    : IQueryHandler<TrackLocalClosureQuery, ClosureProgress>
{
    public async Task<ClosureProgress> HandleAsync(
        TrackLocalClosureQuery query,
        CancellationToken ct
    )
    {
        var journal = journals.SingleOrDefault() ?? throw CommonErrors.NotFound();
        return await journal.FindAsync(SHA256.HashData(query.TrackingKey.ToByteArray()), ct)
            ?? throw CommonErrors.NotFound();
    }
}
