using Caps.Workflow.Application.Features.Documents;

namespace Caps.Workflow.Application.Abstractions.Documents;

/// <summary>Provides policy revisions, scoped settings and decisions for synthetic data.</summary>
public interface ILocalPrivacyJournal
{
    int ReadSetting(string key, DateTimeOffset? created);
    bool CanOperate(Guid actor);
    object Snapshot(Guid actor);
    PrivacyPolicy.Impact Propose(
        Guid actor,
        PrivacyPolicy.Proposal input,
        bool preview,
        IReadOnlyList<PrivacyPolicy.Sample>? inventory = null,
        bool confirm = false
    );
    PrivacyPolicy.Announcement[] Announcements();
    string? InventoryForReview(Guid actor, int id, int version);
    void Review(
        Guid actor,
        int id,
        int version,
        bool approve,
        IReadOnlyList<PrivacyPolicy.Sample>? inventory = null
    );
}
