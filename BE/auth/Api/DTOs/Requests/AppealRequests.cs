namespace Caps.Auth.Api.DTOs.Requests;

/// <summary>The token from the suspension email and the owner's explanation (20 to 2000 characters).</summary>
public sealed record SubmitAppealRequest(string Token, string? Text);

public sealed record AppealDetailsRequest(string Token);
