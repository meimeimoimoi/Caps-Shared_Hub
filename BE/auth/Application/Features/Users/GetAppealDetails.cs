using Caps.Auth.Application.Common;
using Caps.Auth.Domain;
using Caps.Auth.Domain.Verification;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Users;

public sealed record GetAppealDetailsQuery(string Token);

public sealed record AppealDetails(string? Reason);

public sealed class GetAppealDetailsHandler(
    IVerificationTokenRedeemer redeemer,
    IUnitOfWork unitOfWork
) : IQueryHandler<GetAppealDetailsQuery, AppealDetails>
{
    public async Task<AppealDetails> HandleAsync(GetAppealDetailsQuery query, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var (user, _) = await redeemer.FindUsableAsync(query.Token, VerificationPurpose.Appeal, ct);
        if (!user.IsSuspended || user.AppealedAt is not null)
            throw AuthErrors.AppealNotAllowed();
        await tx.CommitAsync(ct);
        return new(user.SuspendedReason);
    }
}
