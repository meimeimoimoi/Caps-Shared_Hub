using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Domain.Workspace;
using Microsoft.EntityFrameworkCore;

namespace Caps.Workflow.Infrastructure.Persistence.Repositories;

/// <summary>EF Core removal of a document; the database cascades to its versions and input snapshots.</summary>
public sealed class DocumentDeletion(WorkflowDbContext dbContext) : IDocumentDeletion
{
    public Task<bool> HasReviewCaseAsync(Guid documentId, CancellationToken ct) =>
        dbContext.ReviewCases.AnyAsync(c => c.DocumentId == documentId, ct);

    public void Remove(Document document) => dbContext.Documents.Remove(document);
}
