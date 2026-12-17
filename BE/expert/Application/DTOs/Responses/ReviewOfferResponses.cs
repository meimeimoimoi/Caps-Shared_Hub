namespace Caps.Expert.Application.DTOs.Responses;

/// <summary>
/// What the workflow service freezes into a new review case: the expert's price and turnaround, the platform fee
/// and late delivery rule in force, and the free slots right now.
/// </summary>
public sealed record ReviewOfferResponse(
    Guid ExpertUserId,
    Guid ServiceOfferingId,
    long Fee,
    int TurnaroundHours,
    int PlatformFeePercent,
    int LatePenaltyHours,
    int LatePenaltyPercent,
    int LateCancelHours,
    int NoResponseDays,
    int NoResponseRefundPercent,
    int NoResponseExpertPercent,
    int FreeSlots,
    int NoDeliveryRefundPercent,
    string? ExpertEmail = null,
    string[]? Fields = null,
    DocumentTypeOfferResponse[]? Types = null
);

/// <summary>What the expert has left after a case took its slot.</summary>
public sealed record CaseSlotResponse(int FreeSlots);

/// <summary>Who the expert is, for staff notices (a report about them); either part may be unknown.</summary>
public sealed record ExpertStaffContactResponse(string? DisplayName, string? ContactEmail);
