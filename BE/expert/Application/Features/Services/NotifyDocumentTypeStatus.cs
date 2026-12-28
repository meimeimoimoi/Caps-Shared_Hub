using Caps.Common.Application;
using Caps.Contracts;
using Caps.Expert.Application.Abstractions;

namespace Caps.Expert.Application.Features.Services;

/// <summary>Workflow paused or reopened the template of a document type.</summary>
public sealed record NotifyDocumentTypeStatusCommand(
    Guid EventId,
    string DocumentType,
    string Name,
    bool Active,
    DateTimeOffset OccurredAt
);

/// <summary>
/// Tells each expert who takes the type, once, that bookings stopped or started again; prices stay saved. A
/// redelivered event makes the same message ids, so it adds nothing.
/// </summary>
public sealed class NotifyDocumentTypeStatusHandler(
    IServiceOfferingRepository offerings,
    IExpertNotificationOutbox outbox,
    IUnitOfWork unitOfWork
) : ICommandHandler<NotifyDocumentTypeStatusCommand>
{
    public async Task HandleAsync(NotifyDocumentTypeStatusCommand command, CancellationToken ct)
    {
        var taking = await offerings.ListTakingTypeAsync(command.DocumentType, ct);
        // One message per expert, even when two of their services take the type
        foreach (var (type, expert) in taking.DistinctBy(x => x.Expert.Id))
        {
            outbox.Enqueue(
                new ExpertDocumentTypeActiveChangedEvent(
                    MessageId(command.EventId, expert.UserId),
                    expert.UserId,
                    expert.ContactEmail!,
                    type.ServiceCode,
                    command.DocumentType,
                    command.Name,
                    command.Active,
                    command.OccurredAt
                ),
                command.OccurredAt
            );
        }
        try
        {
            await unitOfWork.SaveChangesAsync(ct);
        }
        catch (UniqueConstraintException)
        {
            // Already queued by the first delivery
        }
    }

    /// <summary>The same event and expert always give the same id.</summary>
    public static Guid MessageId(Guid eventId, Guid userId)
    {
        var bytes = eventId.ToByteArray();
        var user = userId.ToByteArray();
        for (var i = 0; i < bytes.Length; i++)
        {
            bytes[i] ^= user[i];
        }
        return new Guid(bytes);
    }
}
