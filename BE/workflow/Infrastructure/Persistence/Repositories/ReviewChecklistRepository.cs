using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using Microsoft.EntityFrameworkCore;

namespace Caps.Workflow.Infrastructure.Persistence.Repositories;

/// <summary>EF Core store for review checklists.</summary>
public sealed class ReviewChecklistRepository(WorkflowDbContext db) : IReviewChecklistRepository
{
    public async Task<IReadOnlyList<ReviewChecklist>> ListAsync(
        bool publishedOnly,
        CancellationToken ct
    ) =>
        await db
            .ReviewChecklists.AsNoTracking()
            .Where(x => !publishedOnly || x.Status == TemplateVersionStatus.Published)
            .OrderBy(x => x.DocumentType)
            .ThenByDescending(x => x.TaxYear)
            .ThenByDescending(x => x.VersionNo)
            .ToListAsync(ct);

    // Saving and publishing lock the same row, so a save cannot rewrite a version that was just published
    public Task<ReviewChecklist?> FindForUpdateAsync(Guid id, CancellationToken ct) =>
        db
            .ReviewChecklists.FromSqlInterpolated(
                $"SELECT * FROM review.review_checklist WHERE id = {id} FOR UPDATE"
            )
            .SingleOrDefaultAsync(ct);

    public Task<ReviewChecklist?> FindLatestForUpdateAsync(
        string? documentType,
        int taxYear,
        CancellationToken ct
    ) =>
        db
            .ReviewChecklists.FromSqlInterpolated(
                $"""
                SELECT * FROM review.review_checklist
                WHERE document_type = {documentType} AND tax_year = {taxYear}
                ORDER BY version_no DESC LIMIT 1 FOR UPDATE
                """
            )
            .SingleOrDefaultAsync(ct);

    public Task<ReviewChecklist?> FindPublishedAsync(
        string documentType,
        int taxYear,
        CancellationToken ct
    ) =>
        db.ReviewChecklists.SingleOrDefaultAsync(
            x =>
                x.DocumentType == documentType
                && x.TaxYear == taxYear
                && x.Status == TemplateVersionStatus.Published,
            ct
        );

    public void Add(ReviewChecklist checklist) => db.ReviewChecklists.Add(checklist);
}
