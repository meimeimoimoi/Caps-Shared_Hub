using Caps.Workflow.Application.Abstractions;
using Microsoft.EntityFrameworkCore;

namespace Caps.Workflow.Infrastructure.Persistence;

public sealed class SignedRegister(WorkflowDbContext db) : ISignedRegister
{
    public Task<SignedRow[]> ListAsync(int page, CancellationToken ct) =>
        db
            .ReviewCases.AsNoTracking()
            .Where(x =>
                x.AcceptedAt != null
                && x.AgreedContractVersion != null
                && x.ExpertContractVersion != null
            )
            .OrderByDescending(x => x.AcceptedAt)
            .ThenBy(x => x.Id)
            .Select(x => new SignedRow(
                x.Id,
                x.AgreedContractVersion!,
                x.ExpertContractVersion,
                x.AcceptedAt!.Value,
                "Review Case"
            ))
            .Skip((page - 1) * 30)
            .Take(30)
            .ToArrayAsync(ct);
}
