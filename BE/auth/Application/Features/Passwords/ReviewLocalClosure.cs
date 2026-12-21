using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Passwords;

/// <summary>Returns the delegated closure inbox or records a decision for the isolated subject.</summary>
public sealed record ReviewLocalClosureCommand(
    Guid Actor,
    Guid? Ticket = null,
    ClosureReview? Action = null,
    bool? Approve = null
);

/// <summary>Delegates one authenticated local case to its paired review journal.</summary>
public sealed class ReviewLocalClosureHandler(IEnumerable<ILocalClosureJournal> journals)
    : ICommandHandler<ReviewLocalClosureCommand, ClosureWork?>
{
    public async Task<ClosureWork?> HandleAsync(
        ReviewLocalClosureCommand command,
        CancellationToken ct
    )
    {
        var journal = journals.SingleOrDefault() ?? throw CommonErrors.NotFound();
        if (command.Ticket is { } ticket && command.Action is { } action)
        {
            await journal.ReviewAsync(command.Actor, ticket, action, command.Approve, ct);
        }
        return await journal.WorkAsync(command.Actor, ct);
    }
}
