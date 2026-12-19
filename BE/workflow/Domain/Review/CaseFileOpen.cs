using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Review;

/// <summary>A party opened one of the case's files; kept as evidence of who saw which client data and when.</summary>
public sealed class CaseFileOpen
{
    private CaseFileOpen() { }

    public CaseFileOpen(Guid reviewCaseId, Guid userId, string fileName, DateTimeOffset now)
    {
        ReviewCaseId = reviewCaseId;
        UserId = userId;
        FileName = fileName;
        OpenedAt = now;
    }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid ReviewCaseId { get; }
    public Guid UserId { get; }
    public string FileName { get; } = default!;
    public DateTimeOffset OpenedAt { get; }
}
