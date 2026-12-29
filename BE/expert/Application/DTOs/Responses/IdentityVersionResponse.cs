namespace Caps.Expert.Application.DTOs.Responses;

/// <summary>Image version metadata without a storage reference or image content.</summary>
public sealed record IdentityVersionResponse(
    Guid DocumentId,
    string Kind,
    DateTimeOffset UploadedAt,
    DateTimeOffset? SubmittedAt,
    DateTimeOffset? ErasedAt,
    IReadOnlyList<IdentityHoldResponse> Holds
);

/// <summary>Placement and optional release of a single case hold.</summary>
public sealed record IdentityHoldResponse(
    Guid Id,
    string CaseCode,
    string? Reason,
    Guid PlacedBy,
    DateTimeOffset PlacedAt,
    Guid? ReleasedBy,
    DateTimeOffset? ReleasedAt
);
