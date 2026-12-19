namespace Caps.Expert.Api.DTOs.Requests;

/// <summary>
/// The platform's share of one service, 0-50 percent, and the day it takes effect (Vietnam time, at least the
/// notice days away); EffectiveOn may be left out only for the first fee of a service.
/// </summary>
public sealed record SetPlatformFeeRequest(
    int Percent,
    int LatePenaltyHours,
    int LatePenaltyPercent,
    int LateCancelHours,
    int NoResponseDays,
    int NoResponseRefundPercent,
    int NoResponseExpertPercent,
    int? NoDeliveryRefundPercent,
    DateOnly? EffectiveOn,
    string? Reason
);

public sealed record SetDocumentTypeRequest(long? Fee, bool Accepting);
