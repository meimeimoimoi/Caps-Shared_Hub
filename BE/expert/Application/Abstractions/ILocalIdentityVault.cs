namespace Caps.Expert.Application.Abstractions;

/// <summary>Metadata for an approver, without an image, applicant name or storage location.</summary>
public sealed record IdentityReviewItem(
    Guid Application,
    string Kind,
    Guid Version,
    string Stage,
    DateTimeOffset Anchor,
    DateTimeOffset? Deadline,
    bool Held,
    bool CanRecord
);

/// <summary>Single-host identity proof processing separated from qualification files and AI.</summary>
public interface ILocalIdentityVault
{
    Task<Guid> UploadAsync(
        Guid application,
        Guid owner,
        string kind,
        byte[] image,
        CancellationToken ct
    );
    Task<(Stream Image, Guid Version, int IdleMinutes)> PreviewAsync(
        Guid application,
        Guid actor,
        string kind,
        bool reviewer,
        CancellationToken ct
    );
    Task WithdrawAsync(Guid application, Guid owner, string kind, CancellationToken ct);
    Task VerifyAsync(
        Guid application,
        Guid reviewer,
        string kind,
        Guid version,
        CancellationToken ct
    );
    Task HoldAsync(
        Guid application,
        Guid reviewer,
        string kind,
        Guid version,
        Guid dispute,
        bool release,
        CancellationToken ct
    );
    Task<IReadOnlyList<IdentityReviewItem>> ReviewQueueAsync(Guid actor, CancellationToken ct);
    Task RecordResponseAsync(
        Guid application,
        Guid actor,
        string kind,
        Guid version,
        DateTimeOffset decisionAt,
        DateTimeOffset responseEnd,
        CancellationToken ct
    );
    Task SweepAsync(CancellationToken ct);
}
