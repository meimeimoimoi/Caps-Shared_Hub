namespace Caps.Contracts;

/// <summary>Notifies the maker of the decision. Reasons stay behind the template permission.</summary>
public sealed record TemplateDecidedEvent(
    Guid Id,
    Guid MakerId,
    Guid TemplateId,
    string Code,
    string Status,
    DateTimeOffset OccurredAt
);

/// <summary>A knowledge admin submitted a template version: the operations inbox is asked to review it.</summary>
public sealed record TemplateSubmittedEvent(
    Guid Id,
    Guid TemplateId,
    string Code,
    int TaxYear,
    DateTimeOffset OccurredAt
);

/// <summary>
/// A knowledge admin paused or reopened a template. The expert service tells the experts who take its document type
/// that bookings stopped or started again.
/// </summary>
public sealed record TemplateActiveChangedEvent(
    Guid Id,
    Guid TemplateId,
    string Code,
    string Name,
    bool Active,
    DateTimeOffset OccurredAt
);
