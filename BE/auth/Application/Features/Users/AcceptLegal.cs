using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Domain.Users;
using Caps.Common.Application;
using Caps.Common.Domain;

namespace Caps.Auth.Application.Features.Users;

/// <summary>Confirms a specific version in the selected language.</summary>
public sealed record AcceptLegalCommand(Guid UserId, string Kind, Guid RevisionId, string Language);

/// <summary>Rejects stale versions and stores the first receipt.</summary>
public sealed class AcceptLegalHandler(ILegalStore store, TimeProvider clock)
    : ICommandHandler<AcceptLegalCommand>
{
    public async Task HandleAsync(AcceptLegalCommand command, CancellationToken ct)
    {
        LegalRevision.ValidateKind(command.Kind);
        var now = clock.GetUtcNow();
        var rows = await store.ReadAsync(command.Kind, false, now, ct);
        if (rows.FirstOrDefault(x => x.EffectiveAt <= now)?.Id != command.RevisionId)
        {
            throw new AppException(
                ErrorType.Conflict,
                "LEGAL_CHANGED",
                "Reload the current version."
            );
        }
        await store.AcceptAsync(
            LegalAcceptance.Create(command.RevisionId, command.UserId, now, command.Language),
            ct
        );
    }
}
