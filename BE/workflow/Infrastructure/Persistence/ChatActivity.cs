using Caps.Common.Domain;
using Caps.Contracts;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain.Workspace;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>Only turn identifiers, counts and controlled codes enter the activity outbox.</summary>
public sealed class ChatActivity(
    WorkflowDbContext db,
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<ChatActivity> logger
) : IChatActivity
{
    private static AuditRecordedEvent Question(Guid actor, ChatMessage question, int attachments) =>
        ActivityAudit.Event(
            question.Id,
            "AI_CONVERSATION",
            question.ConversationId,
            question.RootQuestionId != null || question.ClarificationRound > 0
                ? "AI_CLARIFICATION_SENT"
                : "AI_QUESTION_SENT",
            actor,
            question.CreatedAt,
            new
            {
                questionId = question.RootQuestionId ?? question.Id,
                correlationId = question.Id,
                attachmentCount = attachments,
                actorRole = "USER",
                result = "SUBMITTED",
            }
        );

    public void Completed(Guid userId, ChatMessage question, ChatMessage answer, int attachments) =>
        ActivityAudit.Queue(
            db,
            [
                Question(userId, question, attachments),
                ActivityAudit.Event(
                    answer.Id,
                    "AI_CONVERSATION",
                    question.ConversationId,
                    "AI_ANSWER_RECORDED",
                    null,
                    answer.CreatedAt,
                    new
                    {
                        questionId = question.RootQuestionId ?? question.Id,
                        correlationId = question.Id,
                        answerStatus = answer.AnswerStatus,
                        actorRole = "SYSTEM",
                        result = "SUCCESS",
                    }
                ),
            ]
        );

    public async Task FailedAsync(
        Guid userId,
        ChatMessage question,
        int attachments,
        bool cancelled
    )
    {
        // A cancelled HTTP request must not cancel its receipt. Never save the failed turn's tracked graph.
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            await using var scope = scopes.CreateAsyncScope();
            var isolated = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
            ActivityAudit.Queue(
                isolated,
                [
                    Question(userId, question, attachments),
                    ActivityAudit.Event(
                        UuidV7.NewGuid(),
                        "AI_CONVERSATION",
                        question.ConversationId,
                        "AI_ANSWER_FAILED",
                        null,
                        clock.GetUtcNow(),
                        new
                        {
                            questionId = question.RootQuestionId ?? question.Id,
                            correlationId = question.Id,
                            actorRole = "SYSTEM",
                            result = "FAILED",
                            reasonCode = cancelled ? "CANCELLED" : "PROCESSING_FAILED",
                        }
                    ),
                ]
            );
            await isolated.SaveChangesAsync(timeout.Token);
        }
        catch (Exception error)
        {
            logger.LogError(
                "Failed to persist an AI failure receipt ({Type}).",
                error.GetType().Name
            );
        }
    }

    public async Task DraftPreparedAsync(
        Guid userId,
        Guid conversationId,
        Guid messageId,
        CancellationToken ct
    )
    {
        ActivityAudit.Queue(
            db,
            [
                ActivityAudit.Event(
                    UuidV7.NewGuid(),
                    "AI_CONVERSATION",
                    conversationId,
                    "AI_DRAFT_PREPARED",
                    userId,
                    clock.GetUtcNow(),
                    new { messageId, result = "PREPARED" }
                ),
            ]
        );
        await db.SaveChangesAsync(ct);
    }
}
