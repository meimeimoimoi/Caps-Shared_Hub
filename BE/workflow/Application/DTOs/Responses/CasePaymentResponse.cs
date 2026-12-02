namespace Caps.Workflow.Application.DTOs.Responses;

/// <summary>A PayOS payment for a case fee: show the QR code and poll billing's top-up status with PaymentId.</summary>
public sealed record CasePaymentResponse(
    string PaymentId,
    long OrderCode,
    long Amount,
    string CheckoutUrl,
    string QrCode,
    DateTimeOffset ExpiresAt,
    string? AccountNumber,
    string? AccountName,
    string? TransferNote
);
