using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using Microsoft.EntityFrameworkCore;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>EF Core store for review cases.</summary>
public sealed class ReviewCaseRepository(WorkflowDbContext db)
    : IReviewCaseRepository,
        IReviewCaseLookup
{
    public Task<ReviewCase?> FindAsync(Guid reviewCaseId, CancellationToken ct) =>
        db.ReviewCases.AsNoTracking().SingleOrDefaultAsync(x => x.Id == reviewCaseId, ct);

    public Task<DateTimeOffset?> FindLastStatusAtAsync(Guid reviewCaseId, CancellationToken ct) =>
        db
            // The steps of a later claim do not move the date the case was settled
            .ReviewStatusHistories.Where(x =>
                x.ReviewCaseId == reviewCaseId
                && !x.ToStatus.StartsWith(ReviewCase.ClaimStepPrefix)
                && x.ToStatus != ReviewCase.FieldRevoked
            )
            .MaxAsync(x => (DateTimeOffset?)x.CreatedAt, ct);

    public void Add(ReviewCase reviewCase) => db.ReviewCases.Add(reviewCase);

    public void AddHistory(ReviewStatusHistory history) => db.ReviewStatusHistories.Add(history);

    //Row clock until the transaction ends, so a user action the expiry job never both move the case
    public async Task<ReviewCase?> FindForUpdateAsync(Guid reviewCaseId, CancellationToken ct)
    {
        var reviewCase = await db
            .ReviewCases.FromSqlInterpolated(
                $"SELECT * FROM review.review_case WHERE id = {reviewCaseId} FOR UPDATE"
            )
            .SingleOrDefaultAsync(x => x.Id == reviewCaseId, ct);
        // Its open question comes along, so a case that ends without an answer closes it (ReviewCase.MoveTo)
        if (reviewCase?.Status == ReviewCaseStatus.AwaitingUserInformation)
        {
            await db
                .InfoRequests.Where(x =>
                    x.ReviewCaseId == reviewCaseId && x.Status == InfoRequest.Open
                )
                .LoadAsync(ct);
        }
        return reviewCase;
    }

    //newest 100, no paging; add a cursor like the chat when use have more cases
    public async Task<IReadOnlyList<ReviewCase>> ListForUserAsync(Guid userId, CancellationToken ct)
    {
        var unpaid = ReviewCase.UnpaidStatuses;
        return await db
            .ReviewCases.AsNoTracking()
            .Where(x =>
                x.RequesterUserId == userId
                || (x.ExpertUserId == userId && !unpaid.Contains(x.Status))
            )
            .OrderByDescending(x => x.CreatedAt)
            .Take(100)
            .ToListAsync(ct);
    }

    public async Task<IReadOnlyList<Guid>> ListPendingIdsAsync(
        Guid expertUserId,
        string? serviceCode,
        CancellationToken ct
    ) =>
        await db
            .ReviewCases.Where(x =>
                x.ExpertUserId == expertUserId
                && (serviceCode == null || x.ServiceCode == serviceCode)
                && x.Status == ReviewCaseStatus.PendingExpertResponse
            )
            .Select(x => x.Id)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<ReviewCase>> ListByIdsAsync(
        IReadOnlyCollection<Guid> ids,
        CancellationToken ct
    ) => await db.ReviewCases.AsNoTracking().Where(x => ids.Contains(x.Id)).ToListAsync(ct);

    public async Task<(int AsClient, int AsExpert)> CountOpenForUserAsync(
        Guid userId,
        CancellationToken ct
    )
    {
        var open = db.ReviewCases.Where(x => ReviewCase.OpenStatuses.Contains(x.Status));
        // A client's running compensation claim keeps the case open for them, not for the expert (staff
        // still lock an expert at 0 open cases; the claim goes on after the lock)
        var asClient = await db.ReviewCases.CountAsync(
            x =>
                x.RequesterUserId == userId
                && (ReviewCase.OpenStatuses.Contains(x.Status) || x.ClaimOpen),
            ct
        );
        var asExpert = await open.CountAsync(x => x.ExpertUserId == userId, ct);
        return (asClient, asExpert);
    }

    public async Task<bool> HasOpenCaseForUpdateAsync(Guid documentId, CancellationToken ct)
    {
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT 1 FROM workspace.document WHERE id = {documentId} FOR UPDATE",
            ct
        );
        return await db.ReviewCases.AnyAsync(
            x => x.DocumentId == documentId && ReviewCase.OpenStatuses.Contains(x.Status),
            ct
        );
    }
}

/// <summary>EF Core store for client disputes; a case has at most one.</summary>
public sealed class ReviewDisputeRepository(WorkflowDbContext db)
    : IReviewDisputeRepository,
        IAssignedDisputeLookup
{
    public Task<ReviewDispute?> FindByCaseAsync(Guid reviewCaseId, CancellationToken ct) =>
        db.ReviewDisputes.SingleOrDefaultAsync(x => x.ReviewCaseId == reviewCaseId, ct);

    public void Add(ReviewDispute dispute) => db.ReviewDisputes.Add(dispute);

    public Task<Guid[]> ListOpenCaseIdsAsync(Guid staffId, CancellationToken ct) =>
        db
            .ReviewDisputes.AsNoTracking()
            .Where(dispute =>
                dispute.Status == ReviewDispute.Open && dispute.AssignedStaffId == staffId
            )
            .Select(dispute => dispute.ReviewCaseId)
            .ToArrayAsync(ct);

    // the 200 earliest deadlines, no paging; add a cursor when the queue grows
    public async Task<IReadOnlyList<(ReviewDispute Dispute, ReviewCase Case)>> ListAsync(
        bool open,
        CancellationToken ct
    )
    {
        var joined =
            from d in db.ReviewDisputes.AsNoTracking()
            join c in db.ReviewCases.AsNoTracking() on d.ReviewCaseId equals c.Id
            where (d.Status == ReviewDispute.Open) == open
            select new { d, c };
        // ponytail: newest 200 closed disputes; page them once the history outgrows that
        var rows = await (
            open ? joined.OrderBy(x => x.d.DecideBy) : joined.OrderByDescending(x => x.d.ClosedAt)
        )
            .Take(200)
            .ToListAsync(ct);
        return rows.ConvertAll(x => (x.d, x.c));
    }
}

/// <summary>EF Core store for compensation claims.</summary>
public sealed class CompensationClaimRepository(WorkflowDbContext db) : ICompensationClaimRepository
{
    public Task<CompensationClaim?> FindLatestAsync(Guid reviewCaseId, CancellationToken ct) =>
        db
            .CompensationClaims.Where(x => x.ReviewCaseId == reviewCaseId)
            .OrderByDescending(x => x.SubmittedAt)
            .FirstOrDefaultAsync(ct);

    public async Task<IReadOnlyList<(CompensationClaim Claim, ReviewCase Case)>> ListOthersAsync(
        ReviewCase reviewCase,
        CancellationToken ct
    )
    {
        var rows = await (
            from m in db.CompensationClaims.AsNoTracking()
            join c in db.ReviewCases.AsNoTracking() on m.ReviewCaseId equals c.Id
            where
                c.RequesterUserId == reviewCase.RequesterUserId
                && c.Id != reviewCase.Id
                && m.Status != CompensationClaim.Rejected
            orderby m.SubmittedAt descending
            select new { m, c }
        ).ToListAsync(ct);
        return rows.ConvertAll(x => (x.m, x.c));
    }

    public Task<int> CountRejectedAsync(Guid reviewCaseId, CancellationToken ct) =>
        db.CompensationClaims.CountAsync(
            x => x.ReviewCaseId == reviewCaseId && x.Status == CompensationClaim.Rejected,
            ct
        );

    public void Add(CompensationClaim claim) => db.CompensationClaims.Add(claim);

    // ponytail: 200 rows, no paging; claims are rare, add a cursor if that ever changes
    public async Task<IReadOnlyList<(CompensationClaim Claim, ReviewCase Case)>> ListAsync(
        bool open,
        CancellationToken ct
    )
    {
        var joined =
            from m in db.CompensationClaims.AsNoTracking()
            join c in db.ReviewCases.AsNoTracking() on m.ReviewCaseId equals c.Id
            where
                (m.Status != CompensationClaim.Rejected && m.Status != CompensationClaim.Closed)
                == open
            select new { m, c };
        var rows = await (
            open
                ? joined.OrderBy(x => x.m.SubmittedAt)
                : joined.OrderByDescending(x => x.m.ClosedAt ?? x.m.CheckedAt)
        )
            .Take(200)
            .ToListAsync(ct);
        return rows.ConvertAll(x => (x.m, x.c));
    }
}

/// <summary>EF Core reads of a case's evidence, and the log of opened files.</summary>
public sealed class CaseEvidenceRepository(WorkflowDbContext db) : ICaseEvidenceRepository
{
    public async Task<IReadOnlyList<DocumentVersion>> ListVersionsAsync(
        ReviewCase reviewCase,
        CancellationToken ct
    ) =>
        await db
            .DocumentVersions.AsNoTracking()
            .Where(x =>
                x.Id == reviewCase.SourceVersionId
                || (
                    x.ReviewCaseId == reviewCase.Id
                    && x.VersionType == DocumentVersion.ExpertReviewed
                )
            )
            .OrderBy(x => x.VersionNo)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<ReviewStatusHistory>> ListStepsAsync(
        Guid reviewCaseId,
        CancellationToken ct
    ) =>
        await db
            .ReviewStatusHistories.AsNoTracking()
            .Where(x => x.ReviewCaseId == reviewCaseId)
            .OrderBy(x => x.CreatedAt)
            .ToListAsync(ct);

    // ponytail: the newest 200 openings; page them if an admin ever needs more
    public async Task<IReadOnlyList<CaseFileOpen>> ListFileOpensAsync(
        Guid reviewCaseId,
        CancellationToken ct
    ) =>
        await db
            .CaseFileOpens.AsNoTracking()
            .Where(x => x.ReviewCaseId == reviewCaseId)
            .OrderByDescending(x => x.OpenedAt)
            .Take(200)
            .ToListAsync(ct);

    public async Task LogFileOpenAsync(CaseFileOpen opened, CancellationToken ct)
    {
        db.CaseFileOpens.Add(opened);
        await db.SaveChangesAsync(ct);
    }

    public async Task<IReadOnlyList<DateTimeOffset>> ListDraftSavesAsync(
        Guid reviewCaseId,
        CancellationToken ct
    ) =>
        await db
            .DraftSaves.Where(x => x.ReviewCaseId == reviewCaseId)
            .OrderBy(x => x.SavedAt)
            .Select(x => x.SavedAt)
            .ToListAsync(ct);

    public void AddDraftSave(DraftSave save) => db.DraftSaves.Add(save);
}

/// <summary>EF Core store for reports about experts.</summary>
public sealed class ExpertReportRepository(WorkflowDbContext db) : IExpertReportRepository
{
    public Task<ExpertReport?> FindAsync(Guid reviewCaseId, Guid reportId, CancellationToken ct) =>
        db.ExpertReports.SingleOrDefaultAsync(
            x => x.Id == reportId && x.ReviewCaseId == reviewCaseId,
            ct
        );

    public Task<bool> ExistsAsync(Guid reviewCaseId, Guid reporterUserId, CancellationToken ct) =>
        db.ExpertReports.AnyAsync(
            x => x.ReviewCaseId == reviewCaseId && x.ReporterUserId == reporterUserId,
            ct
        );

    // ponytail: 200 rows, no paging; add a cursor when the queue grows
    public async Task<IReadOnlyList<(ExpertReport Report, ReviewCase Case)>> ListAsync(
        bool open,
        CancellationToken ct
    )
    {
        var joined =
            from r in db.ExpertReports.AsNoTracking()
            join c in db.ReviewCases.AsNoTracking() on r.ReviewCaseId equals c.Id
            where (r.ClosedAt == null) == open
            select new { r, c };
        var rows = await joined
            .OrderByDescending(x => x.r.ClosedAt ?? x.r.CreatedAt)
            .Take(200)
            .ToListAsync(ct);
        return rows.ConvertAll(x => (x.r, x.c));
    }

    public async Task<IReadOnlyList<ReviewCase>> ListStuckAsync(
        Guid expertUserId,
        IReadOnlyCollection<string> statuses,
        CancellationToken ct
    ) =>
        await db
            .ReviewCases.AsNoTracking()
            .Where(x => x.ExpertUserId == expertUserId && statuses.Contains(x.Status))
            .ToListAsync(ct);

    public void Add(ExpertReport report) => db.ExpertReports.Add(report);

    public Task<int> CountReturnsAsync(
        Guid expertUserId,
        DateTimeOffset since,
        CancellationToken ct
    ) =>
        db.ReviewStatusHistories.CountAsync(
            x =>
                x.Note == ReviewCase.ExpertReturned
                && x.ActorUserId == expertUserId
                && x.CreatedAt >= since,
            ct
        );

    public async Task<IReadOnlyList<Guid>> ListEasyPaidAsync(
        Guid expertUserId,
        string kind,
        DateTimeOffset since,
        CancellationToken ct
    )
    {
        var closed = db.ReviewCases.Where(x =>
            x.ExpertUserId == expertUserId && x.CompletedAt >= since
        );
        // The same rule as ReviewCase.EasyPayKind
        closed =
            kind == ReviewCase.UserNonResponse
                ? closed.Where(x => x.TerminationReason == kind)
                : closed.Where(x =>
                    x.Result == kind
                    && (
                        x.Status == ReviewCaseStatus.Completed
                        || x.Status == ReviewCaseStatus.AutoConfirmed
                    )
                );
        return await closed.OrderByDescending(x => x.CompletedAt).Select(x => x.Id).ToListAsync(ct);
    }
}

/// <summary>EF Core store for users' reports about wrong AI chat answers.</summary>
public sealed class ChatAnswerReportRepository(WorkflowDbContext db) : IChatAnswerReportRepository
{
    public Task<bool> ExistsAsync(Guid messageId, Guid reporterUserId, CancellationToken ct) =>
        db.ChatAnswerReports.AnyAsync(
            x => x.MessageId == messageId && x.ReporterUserId == reporterUserId,
            ct
        );

    public Task<ChatAnswerReport?> FindAsync(Guid id, CancellationToken ct) =>
        db.ChatAnswerReports.SingleOrDefaultAsync(x => x.Id == id, ct);

    // shortcut: 200 rows, no paging; add a cursor when the queue grows
    public async Task<IReadOnlyList<ChatAnswerReport>> ListAsync(
        bool open,
        string? reason,
        CancellationToken ct
    )
    {
        var query = db.ChatAnswerReports.AsNoTracking();
        if (reason != null)
        {
            query = query.Where(x => x.Reason == reason);
        }
        query = open
            ? query
                .Where(x => x.Status == ChatAnswerReportStatus.Open)
                .OrderByDescending(x => x.CreatedAt)
            : query
                .Where(x => x.Status != ChatAnswerReportStatus.Open)
                .OrderByDescending(x => x.ResolvedAt);
        return await query.Take(200).ToListAsync(ct);
    }

    public void Add(ChatAnswerReport report) => db.ChatAnswerReports.Add(report);
}

/// <summary>EF Core store for the expert's questions to the client.</summary>
public sealed class InfoRequestRepository(WorkflowDbContext db) : IInfoRequestRepository
{
    public Task<InfoRequest?> FindOpenForUpdateAsync(Guid reviewCaseId, CancellationToken ct) =>
        db.InfoRequests.SingleOrDefaultAsync(
            x => x.ReviewCaseId == reviewCaseId && x.Status == InfoRequest.Open,
            ct
        );

    public async Task<IReadOnlyList<InfoRequest>> ListAsync(
        Guid reviewCaseId,
        CancellationToken ct
    ) =>
        await db
            .InfoRequests.AsNoTracking()
            .Where(x => x.ReviewCaseId == reviewCaseId)
            .OrderBy(x => x.CreatedAt)
            .ToListAsync(ct);

    public void Add(InfoRequest request) => db.InfoRequests.Add(request);
}

/// <summary>EF Core store for review case messages.</summary>
public sealed class CaseMessageRepository(WorkflowDbContext db) : ICaseMessageRepository
{
    public Task<CaseMessage?> FindAsync(Guid reviewCaseId, Guid messageId, CancellationToken ct) =>
        db
            .CaseMessages.AsNoTracking()
            .SingleOrDefaultAsync(x => x.Id == messageId && x.ReviewCaseId == reviewCaseId, ct);

    public async Task<IReadOnlyList<CaseMessage>> ListAsync(
        Guid reviewCaseId,
        DateTimeOffset? before,
        DateTimeOffset? after,
        int limit,
        CancellationToken ct
    )
    {
        var query = db.CaseMessages.AsNoTracking().Where(x => x.ReviewCaseId == reviewCaseId);
        if (before is { } b)
            query = query.Where(x => x.CreatedAt < b);
        if (after is { } a)
        {
            return await query
                .Where(x => x.CreatedAt > a)
                .OrderBy(x => x.CreatedAt)
                .Take(limit)
                .ToListAsync(ct);
        }
        var newest = await query.OrderByDescending(x => x.CreatedAt).Take(limit).ToListAsync(ct);
        newest.Reverse();
        return newest;
    }

    public async Task<IReadOnlyDictionary<Guid, int>> CountUnreadAsync(
        Guid userId,
        CancellationToken ct
    ) =>
        await (
            from m in db.CaseMessages
            join c in db.ReviewCases on m.ReviewCaseId equals c.Id
            where
                (c.RequesterUserId == userId || c.ExpertUserId == userId)
                && m.SenderUserId != userId
            join r in db.CaseReadMarkers.Where(r => r.UserId == userId)
                on m.ReviewCaseId equals r.ReviewCaseId
                into markers
            from r in markers.DefaultIfEmpty()
            where r == null || m.CreatedAt > r.LastReadAt
            group m by m.ReviewCaseId into g
            select new { g.Key, Count = g.Count() }
        ).ToDictionaryAsync(x => x.Key, x => x.Count, ct);

    public void Add(CaseMessage message) => db.CaseMessages.Add(message);
}

/// <summary>EF Core store for how far each party has read a case's messages.</summary>
public sealed class CaseReadMarkerRepository(WorkflowDbContext db) : ICaseReadMarkerRepository
{
    public Task<CaseReadMarker?> FindAsync(Guid reviewCaseId, Guid userId, CancellationToken ct) =>
        db.CaseReadMarkers.SingleOrDefaultAsync(
            x => x.ReviewCaseId == reviewCaseId && x.UserId == userId,
            ct
        );

    public void Add(CaseReadMarker marker) => db.CaseReadMarkers.Add(marker);
}

/// <summary>EF Core store for the files added to review cases.</summary>
public sealed class ReviewAttachmentRepository(WorkflowDbContext db) : IReviewAttachmentRepository
{
    public async Task<IReadOnlyList<ReviewAttachment>> ListAsync(
        Guid reviewCaseId,
        CancellationToken ct
    ) =>
        await db
            .ReviewAttachments.AsNoTracking()
            // The question decides whether a file is still a draft
            .Include(x => x.InfoRequest)
            .Where(x => x.ReviewCaseId == reviewCaseId)
            .OrderBy(x => x.UploadedAt)
            .ToListAsync(ct);

    public Task<ReviewAttachment?> FindAsync(
        Guid reviewCaseId,
        Guid attachmentId,
        CancellationToken ct
    ) =>
        db
            .ReviewAttachments.AsNoTracking()
            .Include(x => x.InfoRequest)
            .SingleOrDefaultAsync(x => x.Id == attachmentId && x.ReviewCaseId == reviewCaseId, ct);

    public void Add(ReviewAttachment attachment) => db.ReviewAttachments.Add(attachment);

    // Only the file row: FindAsync loads it untracked with its question, which the locked case already tracks
    public void Remove(ReviewAttachment attachment) =>
        db.Entry(attachment).State = EntityState.Deleted;

    public Task<DocumentVersion?> FindSourceAsync(Guid versionId, CancellationToken ct) =>
        db.DocumentVersions.AsNoTracking().SingleOrDefaultAsync(x => x.Id == versionId, ct);
}

/// <summary>EF Core store for document templates and their versions.</summary>
public sealed class TemplateRepository(WorkflowDbContext db) : ITemplateRepository
{
    public Task LockAsync(Guid id, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT 1 FROM workspace.template WHERE id = {id} FOR UPDATE",
            ct
        );

    public async Task<IReadOnlyList<TemplateVersion>> ListPublishedAsync(CancellationToken ct) =>
        await Published().OrderBy(x => x.Template.Name).ToListAsync(ct);

    public Task<TemplateVersion?> FindPublishedAsync(Guid templateId, CancellationToken ct) =>
        Published()
            .Where(x => x.TemplateId == templateId)
            .OrderByDescending(x => x.VersionNo)
            .FirstOrDefaultAsync(ct);

    public Task<Template?> FindByCodeAsync(string code, CancellationToken ct) =>
        db.Templates.SingleOrDefaultAsync(x => x.Code == code, ct);

    public Task<TemplateVersion?> FindLatestVersionAsync(Guid templateId, CancellationToken ct) =>
        db
            .TemplateVersions.Include(x => x.Template)
            .Where(x => x.TemplateId == templateId)
            .OrderByDescending(x => x.VersionNo)
            .FirstOrDefaultAsync(ct);

    public Task<TemplateVersion?> FindPublishedVersionAsync(
        Guid templateId,
        CancellationToken ct
    ) =>
        db
            .TemplateVersions.Include(x => x.Template)
            .SingleOrDefaultAsync(
                x => x.TemplateId == templateId && x.Status == TemplateVersionStatus.Published,
                ct
            );

    public Task<TemplateVersion?> FindReleasedVersionAsync(Guid versionId, CancellationToken ct) =>
        db
            .TemplateVersions.AsNoTracking()
            .Include(x => x.Template)
            .SingleOrDefaultAsync(
                x =>
                    x.Id == versionId
                    && (
                        x.Status == TemplateVersionStatus.Published
                        || x.Status == TemplateVersionStatus.Deprecated
                    ),
                ct
            );

    public async Task<IReadOnlyList<Template>> ListWithVersionsAsync(CancellationToken ct) =>
        await db
            .Templates.AsNoTracking()
            .Include(x => x.Versions)
            .OrderBy(x => x.Name)
            .ToListAsync(ct);

    public Task<Template?> FindWithVersionsAsync(Guid templateId, CancellationToken ct) =>
        db
            .Templates.AsNoTracking()
            .Include(x => x.Versions)
            .SingleOrDefaultAsync(x => x.Id == templateId, ct);

    public void Add(Template newTemplate) => db.Templates.Add(newTemplate);

    public void Add(TemplateVersion version) => db.TemplateVersions.Add(version);

    private IQueryable<TemplateVersion> Published() =>
        db
            .TemplateVersions.AsNoTracking()
            .Include(x => x.Template)
            .Where(x => x.Status == TemplateVersionStatus.Published && x.Template.IsActive);
}
