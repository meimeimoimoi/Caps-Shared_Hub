using Caps.Common.Persistence;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Domain.Review;
using Microsoft.EntityFrameworkCore;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>Processes only the service-owned data of the paired synthetic account.</summary>
public sealed class WorkflowClosureStep(
    WorkflowDbContext db,
    IEnumerable<ITemporaryChatStore> stores,
    IEnumerable<ILocalRetention> retention
) : IFixtureClosureStep
{
    public string Service => "Workflow";

    public async Task<FixtureReceipt> ProcessAsync(Guid subject, CancellationToken ct)
    {
        var cases = db.ReviewCases.Where(c =>
            c.RequesterUserId == subject || c.ExpertUserId == subject
        );
        var retained = await cases.AnyAsync(ct);
        var active = await cases.AnyAsync(c => ReviewCase.OpenStatuses.Contains(c.Status), ct);
        var chats = db.Conversations.Where(c => c.UserId == subject);
        await db
            .AiUsages.Where(u =>
                u.ConversationId != null && chats.Any(c => c.Id == u.ConversationId)
            )
            .ExecuteUpdateAsync(
                s =>
                    s.SetProperty(u => u.ConversationId, (Guid?)null)
                        .SetProperty(u => u.QuestionId, (Guid?)null),
                ct
            );
        await chats.ExecuteDeleteAsync(ct);
        await db.UserTaxProfiles.Where(p => p.UserId == subject).ExecuteDeleteAsync(ct);
        foreach (var store in stores)
            store.Clear(subject, null, null);
        if (retention.SingleOrDefault() is { } maintenance)
            await maintenance.SweepClosingDraftsAsync(subject, ct);
        if (active)
            return new("Held", "ActiveReview");
        if (
            retained
            || await db.Documents.AnyAsync(d => d.OwnerUserId == subject, ct)
            || await db.ChatAnswerReports.AnyAsync(r => r.ReporterUserId == subject, ct)
        )
        {
            return new("Review", "CheckDocumentsAndReports");
        }
        return new("Confirmed", "ChatAndTaxProfileCleared");
    }
}
