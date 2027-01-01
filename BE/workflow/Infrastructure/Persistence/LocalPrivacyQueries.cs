using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Features.Documents;

namespace Caps.Workflow.Infrastructure.Persistence;

public sealed class LocalPrivacyQueries(WorkflowDbContext db, TimeProvider clock, RetentionStart? start = null)
    : ILocalPrivacyQueries
{
    public Task<object> DashboardAsync(CancellationToken ct) =>
        LocalRetention.ReadDashboardAsync(db, clock, start, ct);

    public Task<IReadOnlyList<PrivacyPolicy.Sample>> InventoryAsync(string key, CancellationToken ct)
    {
        if (!PrivacyPolicy.Editable.Contains(key))
            throw new InvalidOperationException("Only editable rules support local previews.");
        return LocalRetention.ReadInventoryAsync(db, clock, start, null, key, ct);
    }
}
