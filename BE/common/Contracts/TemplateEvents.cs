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
