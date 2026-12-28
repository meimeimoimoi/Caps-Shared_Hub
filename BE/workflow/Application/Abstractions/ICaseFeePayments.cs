using Caps.Workflow.Application.DTOs.Responses;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>Billing's PayOS link for a case fee, so the client can pay by bank transfer instead of credits.</summary>
public interface ICaseFeePayments
{
    Task<CasePaymentResponse> CreateAsync(
        Guid userId,
        Guid reviewCaseId,
        long amount,
        DateTimeOffset? payBy,
        string? payerEmail,
        CancellationToken ct
    );
}
