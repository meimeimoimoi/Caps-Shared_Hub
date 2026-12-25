using Caps.Contracts;

namespace Caps.Expert.Application.Abstractions;

/// <summary>
/// Messages for other services, stored in the same transaction as the change they describe and published
/// afterwards, so a broker outage never loses or invents a notification.
/// </summary>
public interface IExpertNotificationOutbox
{
    void Enqueue(ExpertPriceOutOfRangeEvent message, DateTimeOffset now);

    void Enqueue(ExpertEligibilityDecidedEvent message, DateTimeOffset now);

    void Enqueue(ExpertCompetencyDecidedEvent message, DateTimeOffset now);

    void Enqueue(ExpertFieldChangeDecidedEvent message, DateTimeOffset now);

    void Enqueue(ExpertServiceAccessChangedEvent message, DateTimeOffset now);
    void Enqueue(ExpertExcuseRequestedEvent message, DateTimeOffset now);

    void Enqueue(PlatformFeeChangeAnnouncedEvent message, DateTimeOffset now);
    void Enqueue(ExpertApplicationSupplementedEvent message, DateTimeOffset now);

    void Enqueue(ExpertDocumentTypeActiveChangedEvent message, DateTimeOffset now);
}
