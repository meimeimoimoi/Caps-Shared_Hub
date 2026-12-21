namespace Caps.Workflow.Application.DTOs.Responses;

/// <summary>Allowed evidence facts; the source file is never embedded in this view.</summary>
public sealed record DisputeEvidencePreview(string Kind, long? Amount, int? Page);

/// <summary>The part of the page to reveal, in thousandths of the displayed page.</summary>
public sealed record DisputeImageRegion(int Left, int Top, int Right, int Bottom)
{
    public bool IsPartial =>
        Left >= 0
        && Top >= 0
        && Right <= 1000
        && Bottom <= 1000
        && Right > Left
        && Bottom > Top
        && (Left != 0 || Top != 0 || Right != 1000 || Bottom != 1000);
}

/// <summary>One original without its storage URL or original name.</summary>
public sealed record DisputeFileResponse(Guid FileId, bool Source);

/// <summary>Current assignment and the files unlocked for this session.</summary>
public sealed record DisputeFilesResponse(
    bool AssignedToMe,
    bool CanClaim,
    DateTimeOffset? OriginalsUnlockedUntil,
    DisputeFileResponse[] Files
);
