using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Review;

/// <summary>
/// The expert pressed "Lưu nháp" on a case: only the time is kept, never the content, and the client and the admin
/// see it in the case log (2026-12-23). The autosave writes none.
/// </summary>
public sealed class DraftSave
{
    private DraftSave() { }

    internal DraftSave(Guid reviewCaseId, DateTimeOffset now)
    {
        ReviewCaseId = reviewCaseId;
        SavedAt = now;
    }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid ReviewCaseId { get; }
    public DateTimeOffset SavedAt { get; }
}
