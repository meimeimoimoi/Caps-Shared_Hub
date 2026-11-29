using Caps.Auth.Application.Abstractions.Messaging;
using Caps.Auth.Application.Common;
using Caps.Auth.Domain.Verification;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Users;

/// <summary>The suspended owner explains through the link in their suspension email.</summary>
public sealed record SubmitAppealCommand(string Token, string? Text);

/// <summary>Stores the explanation once per suspension and emails the operations inbox through the outbox.</summary>
public sealed class SubmitAppealHandler(
    IVerificationTokenRedeemer redeemer,
    IAccountEventOutbox accountEvents,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<SubmitAppealCommand>
{
    public async Task HandleAsync(SubmitAppealCommand command, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var (user, token) = await redeemer.FindUsableAsync(
            command.Token,
            VerificationPurpose.Appeal,
            ct
        );
        var now = clock.GetUtcNow();
        user.Appeal(command.Text, now);
        token.MarkUsed(now);
        accountEvents.Appealed(user);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }
}
