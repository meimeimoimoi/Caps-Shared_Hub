using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Domain.Users;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Users;

/// <summary>Requests a publication status change with an audit reason and concurrency check.</summary>
public sealed record ChangeLegalStatusCommand(
    Guid Actor,
    string Kind,
    Guid RevisionId,
    string Action,
    string Reason,
    Guid? Expected
);

/// <summary>Validates the document kind and persists the status transition.</summary>
public sealed class ChangeLegalStatusHandler(ILegalStore store)
    : ICommandHandler<ChangeLegalStatusCommand>
{
    public Task HandleAsync(ChangeLegalStatusCommand command, CancellationToken ct)
    {
        LegalRevision.ValidateKind(command.Kind);
        return store.ChangeAsync(command, ct);
    }
}
