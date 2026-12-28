using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using Microsoft.EntityFrameworkCore;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>Keeps each document in step with its review cases, inside the same save as the case's status change.</summary>
internal static class CaseDocuments
{
    // Paid and still running: these keep the document IN_REVIEW
    private static readonly string[] PaidOpen = ReviewCase
        .OpenStatuses.Where(s => s != ReviewCaseStatus.AwaitingPayment)
        .ToArray();

    public static async Task SyncAsync(WorkflowDbContext db, CancellationToken ct)
    {
        var newVersions = db
            .ChangeTracker.Entries<DocumentVersion>()
            .Where(e => e.State == EntityState.Added)
            .Select(e => e.Entity)
            .ToList();
        // A client's new version after verification is a new draft (expert versions come from the cases below)
        foreach (
            var version in newVersions.Where(v => v.VersionType != DocumentVersion.ExpertReviewed)
        )
        {
            var document = await db.Documents.FindAsync([version.DocumentId], ct);
            document?.StartNewDraft(version.CreatedAt);
        }
        var moves = db
            .ChangeTracker.Entries<ReviewStatusHistory>()
            .Where(e => e.State == EntityState.Added)
            .Select(e => e.Entity)
            .ToList();
        foreach (var move in moves)
        {
            // A closed case never moves again: this is a step of its compensation claim, which must not bring an
            // old result back over the drafts and cases the document had since
            if (move.FromStatus is { } from && !ReviewCase.OpenStatuses.Contains(from))
            {
                continue;
            }
            var reviewCase = await db.ReviewCases.FindAsync([move.ReviewCaseId], ct);
            if (
                reviewCase is null
                || (
                    move.FromStatus == ReviewCaseStatus.AwaitingPayment
                    && move.ToStatus != ReviewCaseStatus.PendingExpertResponse
                )
            )
            {
                continue; // never paid: the document was never in review
            }

            if (move.ToStatus == ReviewCaseStatus.PendingExpertResponse)
            {
                var source = await db.DocumentVersions.FindAsync([reviewCase.SourceVersionId], ct);
                source?.LockForReview(reviewCase.Id);
                await SyncDocumentAsync(db, reviewCase, true, null, move.CreatedAt, ct);
            }
            else if (
                move.FromStatus is ReviewCaseStatus.InReview or ReviewCaseStatus.AwaitingFix
                && move.ToStatus == ReviewCaseStatus.AwaitingAcceptance
            )
            {
                // A retried save must not add the expert's version twice
                if (
                    newVersions.Any(v =>
                        v.ReviewCaseId == reviewCase.Id
                        && v.VersionType == DocumentVersion.ExpertReviewed
                    )
                )
                {
                    continue;
                }
                // ponytail: max+1 can race a draft saved at the same moment, the unique fails the save, retry works
                var last =
                    await db
                        .DocumentVersions.Where(v => v.DocumentId == reviewCase.DocumentId)
                        .MaxAsync(v => (int?)v.VersionNo, ct)
                    ?? 0;
                db.DocumentVersions.Add(
                    DocumentVersion.ExpertReview(reviewCase, last + 1, move.CreatedAt)
                );
            }
            else if (!ReviewCase.OpenStatuses.Contains(move.ToStatus))
            {
                var verified = reviewCase.VerifiedOutcome
                    ? await db
                        .DocumentVersions.Where(v =>
                            v.ReviewCaseId == reviewCase.Id
                            && v.VersionType == DocumentVersion.ExpertReviewed
                        )
                        // A fixed delivery replaces the first one as the version the client keeps
                        .OrderByDescending(v => v.VersionNo)
                        .Select(v => (Guid?)v.Id)
                        .FirstOrDefaultAsync(ct)
                    : null;
                var stillOpen = await db.ReviewCases.AnyAsync(
                    x =>
                        x.DocumentId == reviewCase.DocumentId
                        && x.Id != reviewCase.Id
                        && PaidOpen.Contains(x.Status),
                    ct
                );
                await SyncDocumentAsync(db, reviewCase, stillOpen, verified, move.CreatedAt, ct);
            }
        }
    }

    private static async Task SyncDocumentAsync(
        WorkflowDbContext db,
        ReviewCase reviewCase,
        bool paidCaseOpen,
        Guid? verifiedVersionId,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        var document = await db.Documents.FindAsync([reviewCase.DocumentId], ct);
        if (document is null)
        {
            return;
        }
        var verifiedIsLatest = await VerifiedIsLatestAsync(db, document, ct);
        document?.SyncReview(paidCaseOpen, verifiedVersionId, verifiedIsLatest, now);
    }

    // No client version was added after the verified one
    // ponytail: reads saved rows only; a draft added in the same save as a case ending is not seen
    private static async Task<bool> VerifiedIsLatestAsync(
        WorkflowDbContext db,
        Document document,
        CancellationToken ct
    )
    {
        if (document.VerifiedVersionId is not { } verifiedId)
        {
            return false;
        }
        var verifiedNo = await db
            .DocumentVersions.Where(v => v.Id == verifiedId)
            .Select(v => v.VersionNo)
            .SingleAsync(ct);
        return !await db.DocumentVersions.AnyAsync(
            v =>
                v.DocumentId == document.Id
                && v.VersionNo > verifiedNo
                && v.VersionType != DocumentVersion.ExpertReviewed,
            ct
        );
    }
}
