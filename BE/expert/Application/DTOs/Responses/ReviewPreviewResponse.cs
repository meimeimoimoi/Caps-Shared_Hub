using System.Text.Json.Serialization;

namespace Caps.Expert.Application.DTOs.Responses;

/// <summary>Claim state and a deliberately limited preview of an available review.</summary>
public sealed record ReviewPreviewResponse(
    Guid Id,
    string Status,
    DateTimeOffset? SubmittedAt,
    bool HeldByMe,
    bool HeldByOther,
    bool CanClaim,
    DateTimeOffset? ExpiresAt,
    string? ServiceName = null,
    ReviewPreviewGroup[]? Groups = null
)
{
    [JsonIgnore]
    public string? AuditServiceCode { get; init; }
}

/// <summary>Evidence count and optional description presence for an allowed review category.</summary>
public sealed record ReviewPreviewGroup(string Code, int FileCount, bool? HasDescription = null);
