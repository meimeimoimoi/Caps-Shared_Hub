namespace Caps.Auth.Application.Abstractions.Persistence;

/// <summary>Read-only result for a holder of the tracking code. No subject identity is exposed.</summary>
public sealed record ClosureProgress(Guid Ticket, DateTimeOffset Received, string[] Pending)
{
    public DateTimeOffset AcknowledgeBy { get; init; }
    public DateTimeOffset CompleteBy { get; init; }
    public int ExtendedDays { get; init; }
    public string? ExtensionReason { get; init; }
    public ClosureReceipt[] Receipts { get; init; } = [];
    public string Status =>
        Pending.Length == 0 ? "Completed"
        : Receipts.Any(r => r.State == "Held") ? "AwaitingObligations"
        : Receipts.Length > 0 ? "Partial"
        : "Received";
}

/// <summary>Minimal per-service update returned only with a valid tracking capability.</summary>
public sealed record ClosureReceipt(
    string Service,
    string State,
    string Reason,
    DateTimeOffset CheckedAt,
    DateTimeOffset? Recheck
);

/// <summary>One delegated two-person decision. Evidence references are opaque, never file paths.</summary>
public sealed record ClosureReview(
    Guid Id,
    string Service,
    Guid Evidence,
    string Reason,
    int Days,
    Guid Author,
    DateTimeOffset CreatedAt
);

/// <summary>Independent, synthetic check available to staff for this ticket.</summary>
public sealed record ClosureProof(Guid Evidence, string Service, DateTimeOffset CheckedAt);

/// <summary>Minimal case details and open proposals visible to the current delegated staff member.</summary>
public sealed record ClosureWork(
    ClosureProgress Progress,
    ClosureReview[] Reviews,
    bool CanPropose,
    bool CanReview,
    Guid Actor,
    ClosureProof[] Proofs
);

/// <summary>Local account closure intake stored atomically with token revocation.</summary>
public interface ILocalClosureJournal
{
    bool Allowed(Guid subject);
    Task<ClosureWork?> WorkAsync(Guid actor, CancellationToken ct);
    Task ReviewAsync(
        Guid actor,
        Guid ticket,
        ClosureReview action,
        bool? approve,
        CancellationToken ct
    );
    Task<ClosureProgress> StartAsync(
        Guid subject,
        byte[] digest,
        DateTimeOffset now,
        CancellationToken ct
    );
    Task<ClosureProgress?> FindAsync(byte[] digest, CancellationToken ct);
}
