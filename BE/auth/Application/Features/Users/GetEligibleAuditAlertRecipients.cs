using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Domain.Users;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Users;

public sealed record GetEligibleAuditAlertRecipientsQuery(Guid[] AccountIds);

public sealed class GetEligibleAuditAlertRecipientsHandler(IUserAccessReader access)
    : IQueryHandler<GetEligibleAuditAlertRecipientsQuery, Guid[]>
{
    public Task<Guid[]> HandleAsync(
        GetEligibleAuditAlertRecipientsQuery query,
        CancellationToken ct
    ) => access.FilterActiveAccountsByRoleAsync(query.AccountIds, RoleCodes.AuthorReviewer, ct);
}
