using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Users;

public sealed record GetAuditAccountNameQuery(Guid AccountId);

public sealed class GetAuditAccountNameHandler(IUserRepository users)
    : IQueryHandler<GetAuditAccountNameQuery, string?>
{
    public async Task<string?> HandleAsync(GetAuditAccountNameQuery query, CancellationToken ct)
    {
        var account = await users.FindAsync(query.AccountId, ct);
        return account?.FullName;
    }
}
