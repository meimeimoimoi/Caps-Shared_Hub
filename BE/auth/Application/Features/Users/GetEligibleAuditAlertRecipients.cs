using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Domain.Users;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Users;

/// <summary>Identifies which proposed accounts may receive sensitive audit alerts.</summary>
public sealed record GetEligibleAuditAlertRecipientsQuery(Guid[] AccountIds);

/// <summary>Restricts the candidates to active accounts with the Author/Reviewer role.</summary>
public sealed class GetEligibleAuditAlertRecipientsHandler(IUserAccessReader access)
    : IQueryHandler<GetEligibleAuditAlertRecipientsQuery, Guid[]>
{
    public Task<Guid[]> HandleAsync(
        GetEligibleAuditAlertRecipientsQuery query,
        CancellationToken ct
    ) => access.FilterActiveAccountsByRoleAsync(query.AccountIds, RoleCodes.AuthorReviewer, ct);
}
