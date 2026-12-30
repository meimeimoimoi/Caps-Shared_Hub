using Caps.Common.Domain;

namespace Caps.Expert.Domain.Applications;

/// <summary>One preservation order on exactly one EV-01 version.</summary>
public sealed class IdentityDocumentHold
{
    private IdentityDocumentHold() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid DocumentId { get; private set; }
    public string CaseCode { get; private set; } = default!;
    public string? Reason { get; private set; }
    public Guid PlacedBy { get; private set; }
    public DateTimeOffset PlacedAt { get; private set; }
    public Guid? ReleasedBy { get; private set; }
    public DateTimeOffset? ReleasedAt { get; private set; }

    public static string Normalize(string? value)
    {
        var code = value?.Trim().ToUpperInvariant();
        if (
            code is not { Length: >= 4 and <= 32 }
            || code[..3] is not ("KN-" or "DT-" or "BT-")
            || !char.IsAsciiLetterOrDigit(code[3])
            || !char.IsAsciiLetterOrDigit(code[^1])
            || !code.All(c => char.IsAsciiLetterOrDigit(c) || c == '-')
        )
        {
            throw ExpertErrors.InvalidIdentityCase();
        }
        return code;
    }

    public static IdentityDocumentHold Place(
        IdentityDocument version,
        string? reason,
        Guid actor,
        DateTimeOffset now
    )
    {
        if (version.IsErased)
            throw ExpertErrors.EvidenceLocked();
        reason = reason?.Trim();
        if (string.IsNullOrWhiteSpace(reason) || reason.Length > 500 || reason.Contains('\0'))
            throw ExpertErrors.InvalidHoldReason();
        return new()
        {
            DocumentId = version.Id,
            CaseCode = $"BT-{Guid.NewGuid().ToString("N")[..16].ToUpperInvariant()}",
            Reason = reason,
            PlacedBy = actor,
            PlacedAt = now,
        };
    }

    public void Release(string caseCode, Guid actor, DateTimeOffset now)
    {
        if (ReleasedAt != null || Normalize(caseCode) != CaseCode || now < PlacedAt)
            throw ExpertErrors.IdentityHoldConflict();
        ReleasedBy = actor;
        ReleasedAt = now;
    }
}
