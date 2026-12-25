using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Users;

/// <summary>Looks up the display name of the account associated with an audit event.</summary>
public sealed record GetAuditAccountNameQuery(Guid AccountId);

/// <summary>Returns the account's display name when the account exists.</summary>
public sealed class GetAuditAccountNameHandler(IUserRepository users)
    : IQueryHandler<GetAuditAccountNameQuery, string?>
{
    public async Task<string?> HandleAsync(GetAuditAccountNameQuery query, CancellationToken ct)
    {
        var account = await users.FindAsync(query.AccountId, ct);
        return account?.FullName;
    }
}
