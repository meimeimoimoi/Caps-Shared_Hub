namespace Caps.Billing.Api.DTOs.Requests;

public sealed record ActiveCheckoutRequest(Guid? CaseId, long? Amount);
