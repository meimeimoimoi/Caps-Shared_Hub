namespace Caps.Expert.Api.DTOs.Requests;

/// <summary>Provide a reason for placement or the existing reference for release.</summary>
public sealed record IdentityHoldRequest(string? Reason = null, string? CaseCode = null);
