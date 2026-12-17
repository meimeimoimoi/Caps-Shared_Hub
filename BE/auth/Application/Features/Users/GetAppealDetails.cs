using Caps.Auth.Application.Common;
using Caps.Auth.Domain;
using Caps.Auth.Domain.Verification;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Users;

/// <summary>Requests appeal details using a valid appeal token.</summary>
/// <summary>Requests appeal details using a valid appeal token.</summary>
public sealed record GetAppealDetailsQuery(string Token);

/// <summary>Contains the suspension reason shown to the recipient of an appeal link.</summary>
/// <summary>Contains the suspension reason shown to the recipient of an appeal link.</summary>
public sealed record AppealDetails(string? Reason);

/// <summary>Reads the suspension reason after verifying that the appeal is still available.</summary>
/// <summary>Reads the suspension reason after verifying that the appeal is still available.</summary>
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
