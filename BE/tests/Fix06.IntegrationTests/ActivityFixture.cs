using System.Text.Json;
using Caps.Workflow.Application.Features.Documents;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;

internal static class ActivityFixture
{
    public static async Task RunAsync(
        WorkflowDbContext db,
        NpgsqlConnectionStringBuilder connection,
        ReviewCase review,
        DocumentVersion original,
        Guid owner,
        DateTimeOffset now,
        Action<bool, string> check
    )
    {
        await using var source = NpgsqlDataSource.Create(connection.ConnectionString);
        var history = PolicyHistory.Postgres(source);
        var proposal = new PrivacyPolicy.Change(
            new("history", 60, 1, false, now.AddDays(15), "PRIVATE_REASON"),
            90,
            owner,
            now
        );
        history.Save(JsonSerializer.SerializeToUtf8Bytes(new[] { proposal }));
        var reviewed = JsonSerializer.SerializeToUtf8Bytes(
            new[] { proposal with { Reviewer = Guid.NewGuid(), ReviewedAt = now.AddHours(2) } }
        );
        history.Save(reviewed);
        history.Save(reviewed);
        var policies = await db
            .EventOutbox.AsNoTracking()
            .Where(x => x.Payload.Contains("RETENTION_POLICY"))
            .Select(x => x.Payload)
            .ToListAsync();
        check(
            policies.Count == 2
                && policies.All(x => !x.Contains("PRIVATE_REASON"))
                && policies.Any(x => x.Contains("POLICY_PROPOSED"))
                && policies.Any(x => x.Contains("POLICY_APPROVED")),
            "policy save and approval create only two receipts even after replay"
        );

        await using (var tx = await db.Database.BeginTransactionAsync())
        {
            var revision = DocumentVersion.ExpertReview(
                review,
                original.VersionNo + 1,
                now.AddMinutes(2)
            );
            db.DocumentVersions.Add(revision);
            var first = ReviewStatusHistory.Record(
                review.Id,
                ReviewCaseStatus.InReview,
                ReviewCaseStatus.AwaitingAcceptance,
                review.ExpertUserId,
                "PRIVATE_NOTE",
                now
            );
            var fix = ReviewStatusHistory.Record(
                review.Id,
                ReviewCaseStatus.AwaitingAcceptance,
                ReviewCaseStatus.AwaitingFix,
                owner,
                null,
                now.AddMinutes(1)
            );
            var second = ReviewStatusHistory.Record(
                review.Id,
                ReviewCaseStatus.AwaitingFix,
                ReviewCaseStatus.AwaitingAcceptance,
                review.ExpertUserId,
                null,
                now.AddMinutes(2)
            );
            db.ReviewStatusHistories.AddRange(first, fix, second);
            await db.SaveChangesAsync();
            var accepted = ReviewStatusHistory.Record(
                review.Id,
                ReviewCaseStatus.AwaitingAcceptance,
                ReviewCaseStatus.Completed,
                owner,
                null,
                now.AddMinutes(3)
            );
            db.ReviewStatusHistories.Add(accepted);
            await db.SaveChangesAsync();
            var expected = new Dictionary<Guid, Guid>
            {
                [first.Id] = original.Id,
                [fix.Id] = original.Id,
                [second.Id] = revision.Id,
                [accepted.Id] = revision.Id,
            };
            foreach (var (move, version) in expected)
            {
                var payload = (
                    await db.EventOutbox.AsNoTracking().SingleAsync(x => x.Id == move)
                ).Payload;
                if (payload.Contains("PRIVATE_NOTE") || !payload.Contains(version.ToString()))
                    throw new InvalidOperationException("Invalid audit version at " + move);
            }
            check(
                true,
                "first delivery and requested fix reference the original, redelivery and acceptance reference the revision"
            );
            await tx.RollbackAsync();
        }
        db.ChangeTracker.Clear();
        var services = new ServiceCollection();
        services.AddDbContext<WorkflowDbContext>(o => o.UseNpgsql(connection.ConnectionString));
        await using var provider = services.BuildServiceProvider();
        var scopes = provider.GetRequiredService<IServiceScopeFactory>();
        var audit = new ChatActivity(
            db,
            scopes,
            TimeProvider.System,
            NullLogger<ChatActivity>.Instance
        );
        var conversation = Guid.NewGuid();
        var failed = ChatMessage.CreateUserMessage(
            conversation,
            "PRIVATE_QUESTION",
            null,
            null,
            now
        );
        await audit.FailedAsync(owner, failed, 2, false);
        var related = await db
            .EventOutbox.AsNoTracking()
            .Where(x => x.Payload.Contains(conversation.ToString()))
            .Select(x => x.Payload)
            .ToListAsync();
        check(
            related.Count == 2
                && related.All(x =>
                    x.Contains(failed.Id.ToString()) && !x.Contains("PRIVATE_QUESTION")
                )
                && related.Any(x => x.Contains("AI_ANSWER_FAILED"))
                && !await db.ChatMessages.AnyAsync(x => x.Id == failed.Id),
            "failed turn persists only two linked receipts, never message content"
        );
        var followUp = ChatMessage.CreateUserMessage(
            conversation,
            "PRIVATE_FOLLOWUP",
            null,
            null,
            now,
            rootQuestionId: failed.Id
        );
        var answer = ChatMessage.CreateAiMessage(
            conversation,
            "PRIVATE_ANSWER",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.Answered,
            null,
            null,
            null,
            now,
            rootQuestionId: failed.Id
        );
        audit.Completed(owner, followUp, answer, 1);
        await db.SaveChangesAsync();
        var success = await db
            .EventOutbox.AsNoTracking()
            .Where(x => x.Id == followUp.Id || x.Id == answer.Id)
            .Select(x => x.Payload)
            .ToListAsync();
        check(
            success.Count == 2
                && success.Any(x => x.Contains("AI_CLARIFICATION_SENT"))
                && success.All(x =>
                    x.Contains(followUp.Id.ToString())
                    && x.Contains(failed.Id.ToString())
                    && !x.Contains("PRIVATE_")
                ),
            "clarification and answer share a turn id and original question without retaining their text"
        );
        var fileAudit = new FileActivity(
            db,
            scopes,
            TimeProvider.System,
            NullLogger<FileActivity>.Instance
        );
        var candidate = Guid.NewGuid();
        await fileAudit.RefusedAsync(owner, review.Id, candidate, true, "FILE_SCAN_REJECTED");
        await fileAudit.DeliveryAsync(
            new(owner, original.DocumentId, original.Id, original.VersionNo, review.Id),
            "SERVER_WRITE_COMPLETED"
        );
        var receipts = await db
            .EventOutbox.AsNoTracking()
            .Where(x => x.Payload.Contains(review.Id.ToString()))
            .Select(x => x.Payload)
            .ToListAsync();
        check(
            receipts.Any(x => x.Contains(candidate.ToString()) && x.Contains("FILE_SCAN_REJECTED"))
                && receipts.Any(x =>
                    x.Contains(original.Id.ToString()) && x.Contains("SERVER_WRITE_COMPLETED")
                )
                && receipts.All(x => !x.Contains("PRIVATE_NOTE")),
            "scan refusal and server transfer identify their own versions and rolled-back move events do not survive"
        );
    }
}
