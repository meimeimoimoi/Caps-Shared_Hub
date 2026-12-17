using System.Text.Json;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.AiChat;
using Caps.Workflow.Application.Features.ChatReports;
using Caps.Workflow.Domain.Workspace;
using static Caps.Workflow.Application.AiChat.DTOs.ChatDtos;

namespace Caps.Workflow.UnitTests;

public sealed class ChatAnswerReportTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 15, 9, 0, 0, TimeSpan.Zero);
    private static readonly Guid Owner = Guid.NewGuid();
    private static readonly Guid Admin = Guid.NewGuid();

    private static readonly string TwoCitations = JsonSerializer.Serialize(
        new[]
        {
            new CitationDto(
                "78/2021/TT-BTC",
                "Circular 78",
                "Article 9",
                null,
                null,
                "x",
                null,
                null
            ),
            new CitationDto(
                "320/2025/ND-CP",
                "Decree 320",
                "Article 11",
                null,
                null,
                "y",
                null,
                null
            ),
        }
    );

    private static ChatMessage Answer(
        Guid conversationId,
        DateTimeOffset at,
        string? citations = null
    ) =>
        ChatMessage.CreateAiMessage(
            conversationId,
            "The rate is 20%.",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.Answered,
            null,
            null,
            citations,
            at
        );

    private static ChatAnswerReport Report(
        ChatMessage message,
        string reason = ChatAnswerReportReason.WrongFigure,
        string? note = null,
        int? citationIndex = null
    ) =>
        ChatAnswerReport.Create(
            message,
            Owner,
            reason,
            note,
            citationIndex,
            2,
            null,
            null,
            "[]",
            Now
        );

    [Fact]
    public void Only_ai_answers_can_be_reported()
    {
        var question = ChatMessage.CreateUserMessage(Guid.NewGuid(), "Rate?", null, null, Now);

        var error = Assert.Throws<AppException>(() => Report(question));

        Assert.Equal("WORKFLOW_CHAT_REPORT_NOT_AI_ANSWER", error.Code);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("WRONG")]
    public void An_unknown_reason_is_rejected(string? reason)
    {
        var error = Assert.Throws<AppException>(() => Report(Answer(Guid.NewGuid(), Now), reason!));

        Assert.Equal("WORKFLOW_CHAT_REPORT_REASON_INVALID", error.Code);
    }

    [Fact]
    public void Other_needs_the_users_own_note()
    {
        var answer = Answer(Guid.NewGuid(), Now);

        var error = Assert.Throws<AppException>(() =>
            Report(answer, ChatAnswerReportReason.Other, "   ")
        );
        var report = Report(answer, ChatAnswerReportReason.Other, "  Wrong deadline  ");

        Assert.Equal("WORKFLOW_CHAT_REPORT_NOTE_REQUIRED", error.Code);
        Assert.Equal("Wrong deadline", report.ReasonNote);
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(2)]
    public void The_citation_index_must_point_at_a_citation(int index)
    {
        var error = Assert.Throws<AppException>(() =>
            Report(Answer(Guid.NewGuid(), Now), citationIndex: index)
        );

        Assert.Equal("WORKFLOW_CHAT_REPORT_CITATION_INVALID", error.Code);
    }

    [Fact]
    public void An_admin_resolves_a_report_once_with_an_optional_reply()
    {
        var report = Report(Answer(Guid.NewGuid(), Now));

        var badStatus = Assert.Throws<AppException>(() =>
            report.Resolve(Admin, ChatAnswerReportStatus.Open, null, Now)
        );
        report.Resolve(Admin, ChatAnswerReportStatus.NotAnError, "  ", Now);
        var again = Assert.Throws<AppException>(() =>
            report.Resolve(Admin, ChatAnswerReportStatus.Confirmed, null, Now)
        );

        Assert.Equal("WORKFLOW_CHAT_REPORT_STATUS_INVALID", badStatus.Code);
        Assert.Equal(
            (ChatAnswerReportStatus.NotAnError, Admin, (string?)null),
            (report.Status, report.ResolvedBy, report.AdminReply)
        );
        Assert.Equal("WORKFLOW_CHAT_REPORT_ALREADY_RESOLVED", again.Code);
    }

    [Fact]
    public async Task Reporting_snapshots_the_answer_and_the_three_turns_before_it()
    {
        var store = new Store();
        var conversation = Conversation.Create(Owner, "CIT", Now);
        store.Conversations.Add(conversation);
        for (var i = 0; i < 5; i++)
        {
            var at = Now.AddMinutes(i * 2);
            store.Messages.Add(
                ChatMessage.CreateUserMessage(conversation.Id, $"Q{i}", null, null, at)
            );
            store.Messages.Add(Answer(conversation.Id, at.AddMinutes(1), TwoCitations));
        }
        var reported = store.Messages[7]; // the answer to Q3
        store.Messages.Add(
            ChatMessage.CreateUserMessage(conversation.Id, "later", null, null, Now.AddHours(1))
        );

        var summary = await Handler(store)
            .HandleAsync(
                new(Owner, reported.Id, ChatAnswerReportReason.OutdatedLaw, null, 1, " 20% ", null),
                default
            );
        var detail = ChatAnswerReportDetail.From(Assert.Single(store.Reports));

        Assert.Equal(
            (reported.Id, 1, "20%"),
            (summary.MessageId, summary.CitationIndex, summary.QuotedText)
        );
        Assert.Equal(7, detail.Snapshot.Count);
        Assert.Equal("Q1", detail.Snapshot[1].Content); // starts three turns back, at the answer to Q0
        Assert.Equal(reported.Id, detail.Snapshot[^1].Id);
        Assert.Equal("320/2025/ND-CP", detail.Snapshot[^1].Citations![1].DocNumber);
        Assert.True(store.Saved);
    }

    [Fact]
    public async Task A_user_cannot_report_another_users_answer_or_the_same_answer_twice()
    {
        var store = new Store();
        var conversation = Conversation.Create(Owner, "CIT", Now);
        store.Conversations.Add(conversation);
        var answer = Answer(conversation.Id, Now);
        store.Messages.Add(answer);
        var handler = Handler(store);
        var command = new ReportChatAnswer.ReportChatAnswerCommand(
            Owner,
            answer.Id,
            ChatAnswerReportReason.NoBasis,
            null,
            null,
            null,
            null
        );

        var stranger = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(command with { UserId = Guid.NewGuid() }, default)
        );
        await handler.HandleAsync(command, default);
        var twice = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(command, default)
        );

        Assert.Equal("WORKFLOW_CONVERSATION_ACCESS_DENIED", stranger.Code);
        Assert.Equal("WORKFLOW_CHAT_ANSWER_ALREADY_REPORTED", twice.Code);
    }

    [Fact]
    public async Task The_admin_list_filters_by_reason()
    {
        var store = new Store();
        store.Reports.Add(Report(Answer(Guid.NewGuid(), Now), ChatAnswerReportReason.Other, "x"));
        store.Reports.Add(Report(Answer(Guid.NewGuid(), Now)));

        var others = await new ListChatAnswerReportsHandler(store).HandleAsync(
            new(false, ChatAnswerReportReason.Other),
            default
        );
        var all = await new ListChatAnswerReportsHandler(store).HandleAsync(
            new(false, " "),
            default
        );

        Assert.Equal(ChatAnswerReportReason.Other, Assert.Single(others).Reason);
        Assert.Equal(2, all.Length);
    }

    [Theory]
    [InlineData(
        ChatAnswerReportStatus.Confirmed,
        "  Updated the citation  ",
        "Updated the citation"
    )]
    [InlineData(ChatAnswerReportStatus.NotAnError, "   ", null)]
    public async Task Resolving_a_report_publishes_the_event_before_saving(
        string status,
        string? reply,
        string? expectedReply
    )
    {
        var store = new Store();
        var events = new SpyChatReportEvents(store);
        var report = Report(Answer(Guid.NewGuid(), Now));
        store.Reports.Add(report);

        var detail = await new ResolveChatAnswerReportHandler(
            store,
            events,
            store,
            new FixedClock()
        ).HandleAsync(new(Admin, report.Id, status, reply), default);

        Assert.Equal(["resolved", "saved"], store.Events);
        var published = Assert.Single(events.Resolved);
        Assert.Equal(
            (report.Id, status, expectedReply),
            (published.Id, published.Status, published.AdminReply)
        );
        Assert.Equal((status, expectedReply), (detail.Report.Status, detail.AdminReply));
    }

    [Fact]
    public async Task Resolving_does_not_publish_when_report_is_missing_or_invalid()
    {
        var store = new Store();
        var events = new SpyChatReportEvents(store);
        var handler = new ResolveChatAnswerReportHandler(store, events, store, new FixedClock());

        var missing = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(
                new(Admin, Guid.NewGuid(), ChatAnswerReportStatus.Confirmed, null),
                default
            )
        );
        Assert.Equal("WORKFLOW_CHAT_REPORT_NOT_FOUND", missing.Code);

        var openReport = Report(Answer(Guid.NewGuid(), Now));
        store.Reports.Add(openReport);
        var invalidStatus = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(
                new(Admin, openReport.Id, ChatAnswerReportStatus.Open, null),
                default
            )
        );
        Assert.Equal("WORKFLOW_CHAT_REPORT_STATUS_INVALID", invalidStatus.Code);

        openReport.Resolve(Admin, ChatAnswerReportStatus.NotAnError, null, Now);
        var alreadyResolved = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(
                new(Admin, openReport.Id, ChatAnswerReportStatus.Confirmed, null),
                default
            )
        );
        Assert.Equal("WORKFLOW_CHAT_REPORT_ALREADY_RESOLVED", alreadyResolved.Code);

        Assert.Empty(events.Resolved);
        Assert.False(store.Saved);
    }

    private static ReportChatAnswer.ReportChatAnswerHandler Handler(Store store) =>
        new(store, store, store, store, new FixedClock());

    private sealed class FixedClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class Store
        : IConversationRepository,
            IChatMessageRepository,
            IChatAnswerReportRepository,
            IUnitOfWork
    {
        public List<Conversation> Conversations { get; } = [];
        public List<ChatMessage> Messages { get; } = [];
        public List<ChatAnswerReport> Reports { get; } = [];
        public List<string> Events { get; } = [];
        public bool Saved { get; private set; }

        Task<Conversation?> IConversationRepository.GetByIdAsync(Guid id, CancellationToken ct) =>
            Task.FromResult(Conversations.SingleOrDefault(c => c.Id == id));

        public Task<IReadOnlyList<Conversation>> GetByUserIdAsync(
            Guid userId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task AddAsync(Conversation conversation, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<Conversation>> FindAllByUserForUpdateAsync(
            Guid userId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public void Remove(Conversation conversation) => throw new NotSupportedException();

        Task<ChatMessage?> IChatMessageRepository.GetByIdAsync(Guid id, CancellationToken ct) =>
            Task.FromResult(Messages.SingleOrDefault(m => m.Id == id));

        public Task<ChatMessage?> FindForUpdateAsync(Guid id, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<ChatMessage>> GetByConversationIdAsync(
            Guid conversationId,
            CancellationToken ct
        ) =>
            Task.FromResult<IReadOnlyList<ChatMessage>>([
                .. Messages
                    .Where(m => m.ConversationId == conversationId)
                    .OrderBy(m => m.CreatedAt),
            ]);

        public Task<ChatMessage?> GetLatestAnsweredMessageAsync(
            Guid conversationId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task AddAsync(ChatMessage chatMessage, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<bool> ExistsAsync(Guid messageId, Guid reporterUserId, CancellationToken ct) =>
            Task.FromResult(
                Reports.Any(r => r.MessageId == messageId && r.ReporterUserId == reporterUserId)
            );

        public Task<ChatAnswerReport?> FindAsync(Guid id, CancellationToken ct) =>
            Task.FromResult(Reports.SingleOrDefault(r => r.Id == id));

        public Task<IReadOnlyList<ChatAnswerReport>> ListAsync(
            bool open,
            string? reason,
            CancellationToken ct
        ) =>
            Task.FromResult<IReadOnlyList<ChatAnswerReport>>([
                .. Reports.Where(r => r.IsOpen == open && (reason == null || r.Reason == reason)),
            ]);

        public void Add(ChatAnswerReport report) => Reports.Add(report);

        public Task<ITransaction> BeginTransactionAsync(CancellationToken ct) =>
            throw new NotSupportedException();

        public Task SaveChangesAsync(CancellationToken ct)
        {
            Saved = true;
            Events.Add("saved");
            return Task.CompletedTask;
        }
    }

    private sealed class SpyChatReportEvents(Store store) : IChatReportEvents
    {
        public List<ChatAnswerReport> Resolved { get; } = [];

        public Task ResolvedAsync(ChatAnswerReport report, CancellationToken ct)
        {
            Resolved.Add(report);
            store.Events.Add("resolved");
            return Task.CompletedTask;
        }
    }
}
