using System.Net;
using System.Text;
using System.Text.Json;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Application.Features.AiChat;
using Caps.Workflow.Domain.Exceptions;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Clients;
using Microsoft.Extensions.Logging.Abstractions;

namespace Caps.Workflow.UnitTests;

public sealed class LocalChatStackFactAttribute : FactAttribute
{
    public LocalChatStackFactAttribute()
    {
        if (Environment.GetEnvironmentVariable("FIX06_CHAT_LOOPBACK") != "1")
        {
            Skip = "Run the isolated ai-service/tests/unit/run_fix06_chat.py fixture.";
        }
    }
}

public sealed class AiChatHandlerTests
{
    private static readonly Guid Owner = Guid.NewGuid();
    private static readonly Guid Stranger = Guid.NewGuid();
    private static readonly DateTimeOffset Now = new(2026, 11, 15, 10, 0, 0, TimeSpan.Zero);
    private static readonly DateOnly Jan1 = new(2026, 1, 1);
    private static readonly DateOnly Dec31 = new(2026, 12, 31);

    private sealed class VolatileClock : TimeProvider
    {
        public DateTimeOffset Current = Now;

        public override DateTimeOffset GetUtcNow() => Current;
    }

    private sealed class PrivateResponseHandler()
        : DelegatingHandler(
            new HttpClientHandler
            {
                AllowAutoRedirect = false,
                UseCookies = false,
                UseProxy = false,
            }
        )
    {
        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken ct
        )
        {
            var response = await base.SendAsync(request, ct);
            if (response.IsSuccessStatusCode)
                Assert.True(response.Headers.CacheControl?.NoStore);
            return response;
        }
    }

    [LocalChatStackFact]
    public async Task Local_chat_stack_reuses_only_the_chosen_file_across_http_and_sse()
    {
        var port = int.Parse(Environment.GetEnvironmentVariable("FIX06_RAG_PORT")!);
        Assert.InRange(port, 1024, 65535);
        using var http = new HttpClient(new PrivateResponseHandler())
        {
            BaseAddress = new Uri($"http://127.0.0.1:{port}"),
            Timeout = TimeSpan.FromSeconds(30),
        };
        http.DefaultRequestHeaders.Add(
            "X-Internal-Key",
            Environment.GetEnvironmentVariable("FIX06_RAG_KEY")!
        );
        var db = new Store();
        var clock = new VolatileClock();
        var journal = new Infrastructure.Persistence.LocalPrivacyJournal(
            Infrastructure.Persistence.PolicyHistory.File(
                Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString())
            ),
            [],
            [],
            clock
        );
        using var cache = new Infrastructure.Persistence.TemporaryChatStore(clock, journal);
        var scope = cache.Start(Owner, Guid.NewGuid());
        var rag = new RagQueryClient(http, NullLogger<RagQueryClient>.Instance);
        var charges = new AiCreditChargeService(db, db, db, db, FreeBillingSettings, clock);
        var handler = new SendChatMessage.SendChatMessageHandler(
            db,
            db,
            rag,
            charges,
            db,
            clock,
            db,
            journal
        );
        const string mime =
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        Application.AiChat.DTOs.ChatDtos.ChatAttachmentInputDto[] files =
        [
            new("same.docx", mime, Environment.GetEnvironmentVariable("FIX06_DOC_A")!),
            new("same.docx", mime, Environment.GetEnvironmentVariable("FIX06_DOC_B")!),
        ];
        var turn = cache.Begin(scope, []);
        var first = await handler.HandleAsync(
            new(
                scope.Conversation,
                Owner,
                "Chi phí dịch vụ trên hóa đơn được trừ khi tính thuế TNDN năm 2025?",
                null,
                null,
                Attachments: files,
                Continuation: turn
            ),
            default
        );
        Assert.Equal(ChatMessageAnswerStatus.Answered, first.AiMessageDto.AnswerStatus);
        cache.Finish(turn, first, files);
        var refs = cache.Files(scope);
        Assert.Equal(2, refs.Length);
        Assert.NotEqual(refs[0].Id, refs[1].Id);
        var stages = new List<string>();
        for (var i = 0; i < 2; i++)
        {
            clock.Current = clock.Current.AddMinutes(1);
            var selected = cache.Begin(scope, [refs[i].Id]);
            Assert.Equal(files[i], Assert.Single(selected.Files));
            var result = await handler.HandleAsync(
                new(
                    scope.Conversation,
                    Owner,
                    "Còn năm 2026?",
                    Jan1,
                    Dec31,
                    OnStage: i == 0
                        ? null
                        : (stage, _) =>
                        {
                            stages.Add(stage);
                            return Task.CompletedTask;
                        },
                    Continuation: selected
                ),
                default
            );
            Assert.Equal(ChatMessageAnswerStatus.Answered, result.AiMessageDto.AnswerStatus);
            Assert.Equal(Jan1, result.AiMessageDto.PeriodStart);
            Assert.NotEmpty(result.AiMessageDto.Citations!);
            cache.Finish(selected, result, null);
        }
        Assert.NotEmpty(stages);
        clock.Current = clock.Current.AddMinutes(1);
        var reset = cache.Begin(scope, []);
        var changed = await handler.HandleAsync(
            new(
                scope.Conversation,
                Owner,
                "Công ty khác, thuế TNDN năm 2026 được tính như thế nào?",
                Jan1,
                Dec31,
                Continuation: reset
            ),
            default
        );
        Assert.Equal(ChatMessageAnswerStatus.Answered, changed.AiMessageDto.AnswerStatus);
        cache.Finish(reset, changed, null);
        Assert.Empty(db.Messages);
        Assert.Empty(db.Conversations);
        Assert.All(db.Usages, u => Assert.Null(u.ConversationId));
        clock.Current = clock.Current.AddHours(5);
        Assert.Throws<AppException>(() => cache.Begin(scope, [refs[1].Id]));
    }

    [Fact]
    public async Task Temporary_turns_are_isolated_expire_and_do_not_persist_history()
    {
        var db = new Store();
        var clock = new VolatileClock();
        var journal = new Infrastructure.Persistence.LocalPrivacyJournal(
            Infrastructure.Persistence.PolicyHistory.File(
                Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString())
            ),
            [],
            [],
            clock
        );
        using var cache = new Infrastructure.Persistence.TemporaryChatStore(clock, journal);
        var scope = cache.Start(Owner, Guid.NewGuid());
        var first = cache.Begin(scope, []);
        Assert.Throws<AppException>(() => cache.Begin(scope, []));
        var result = await SendHandler(db)
            .HandleAsync(
                new(
                    scope.Conversation,
                    Owner,
                    "Synthetic question",
                    Jan1,
                    Dec31,
                    Continuation: first
                ),
                default
            );
        Assert.Empty(db.Messages);
        Assert.Empty(db.Conversations);
        Assert.Null(Assert.Single(db.Usages).ConversationId);
        cache.Finish(first, result, [new("fixture.txt", "text/plain", "YWJj")]);
        var file = Assert.Single(cache.Files(scope));
        Assert.Equal(3, file.SizeBytes);
        Assert.Throws<AppException>(() => cache.Begin(scope with { Owner = Stranger }, [file.Id]));
        Assert.Throws<AppException>(() =>
            cache.Begin(scope with { Session = Guid.NewGuid() }, [file.Id])
        );
        Assert.Throws<AppException>(() =>
            cache.Begin(scope with { Conversation = Guid.NewGuid() }, [file.Id])
        );
        var next = cache.Begin(scope, [file.Id]);
        Assert.Equal("Synthetic question", next.History[0].Content);
        Assert.Equal("Default", next.History[1].Content);
        Assert.Equal("YWJj", Assert.Single(next.Files).ContentBase64);
        cache.Finish(next, null, null);
        Assert.Empty(cache.Files(scope));
        clock.Current = Now.AddMinutes(60);
        Assert.Throws<AppException>(() => cache.Begin(scope, []));
    }

    [Fact]
    public async Task Temporary_clarification_keeps_the_question_period_and_round_without_database_history()
    {
        var db = new Store();
        var clock = new VolatileClock();
        var journal = new Infrastructure.Persistence.LocalPrivacyJournal(
            Infrastructure.Persistence.PolicyHistory.File(
                Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString())
            ),
            [],
            [],
            clock
        );
        using var cache = new Infrastructure.Persistence.TemporaryChatStore(clock, journal);
        var scope = cache.Start(Owner, Guid.NewGuid());
        var turn = cache.Begin(scope, []);
        db.NextRagResponse = new(
            "Which amount?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            []
        );
        var ask = await SendHandler(db)
            .HandleAsync(
                new(
                    scope.Conversation,
                    Owner,
                    "Which cost is deductible?",
                    Jan1,
                    Dec31,
                    Continuation: turn
                ),
                default
            );
        cache.Finish(turn, ask, null);
        var next = cache.Begin(scope, []);
        var id = ask.AiMessageDto.Id;
        await Assert.ThrowsAsync<AppException>(() =>
            ClarifyHandler(db)
                .HandleAsync(new(id, Stranger, "other", null, null, Continuation: next), default)
        );
        db.NextRagResponse = new(
            "Synthetic answer",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.Answered,
            null,
            null,
            []
        );
        var answer = await ClarifyHandler(db)
            .HandleAsync(
                new(
                    id,
                    Owner,
                    "The second amount",
                    null,
                    null,
                    [new("document.pdf", "application/pdf", "JVBERi0xLjQ=")],
                    next
                ),
                default
            );
        Assert.Equal("Which cost is deductible?", db.LastRagRequest!.Query);
        Assert.Equal("The second amount", db.LastRagRequest.Clarification);
        Assert.Equal(Jan1, db.LastRagRequest.PeriodStart);
        Assert.Single(db.LastRagRequest.Attachments!);
        cache.Finish(next, answer, null);
        var persisted = cache.Begin(scope, []).History;
        Assert.Equal(4, persisted.Count);
        Assert.False(persisted[1].IsAwaitingClarification);
        Assert.Equal(persisted[0].Id, persisted[3].RootQuestionId);
        Assert.Empty(db.Messages);
        Assert.Empty(db.Conversations);
    }

    [Fact]
    public async Task Follow_up_keeps_prior_period_and_distinct_file_versions_until_expiry()
    {
        var db = new Store();
        var chat = db.AddConversation(Owner, "Synthetic");
        var clock = new VolatileClock();
        var path = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString());
        var journal = new Infrastructure.Persistence.LocalPrivacyJournal(
            Infrastructure.Persistence.PolicyHistory.File(path),
            [],
            [],
            clock
        );
        using var cache = new Infrastructure.Persistence.TemporaryChatStore(clock, journal);
        var scope = new ChatScope(Owner, Guid.NewGuid(), chat.Id, false);
        var first = cache.Begin(scope, []);
        var a = new Application.AiChat.DTOs.ChatDtos.ChatAttachmentInputDto(
            "sample.pdf",
            "application/pdf",
            "JVBERi0xLjQKQQ=="
        );
        var b = a with { ContentBase64 = "JVBERi0xLjQKQg==" };
        const string query = "Doanh thu là 120000000 đồng";
        var answer = await SendHandler(db)
            .HandleAsync(
                new(chat.Id, Owner, query, Jan1, Dec31, Attachments: [a], Continuation: first),
                default
            );
        cache.Finish(first, answer, [a]);
        var file = Assert.Single(cache.Files(scope));
        var next = cache.Begin(scope, [file.Id]);
        var compared = await SendHandler(db)
            .HandleAsync(
                new(
                    chat.Id,
                    Owner,
                    "So sánh hai tài liệu",
                    null,
                    null,
                    Attachments: [b],
                    Continuation: next
                ),
                default
            );
        var request = db.LastRagRequest!;
        Assert.Contains(
            request.History!,
            h => h.Content == query && h.PeriodStart == Jan1 && h.PeriodEnd == Dec31
        );
        Assert.Equal(
            new[] { a.ContentBase64, b.ContentBase64 },
            request.Attachments!.Select(f => f.ContentBase64)
        );
        cache.Finish(next, compared, [b]);
        var second = Assert.Single(cache.Files(scope), f => f.Id != file.Id);
        cache.Forget(scope, file.Id);
        Assert.Throws<AppException>(() => cache.Begin(scope, [file.Id]));
        var interrupted = cache.Begin(scope, [second.Id]);
        Assert.Equal(b.ContentBase64, Assert.Single(interrupted.Files).ContentBase64);
        File.WriteAllText(path, "{");
        Assert.Throws<JsonException>(() => cache.Finish(interrupted, compared, null));
        File.WriteAllText(path, "[]");
        var retry = cache.Begin(scope, [second.Id]);
        cache.Finish(retry, compared, null);
        clock.Current = Now.AddMinutes(60);
        Assert.Throws<AppException>(() => cache.Begin(scope, [second.Id]));
        var resumed = cache.Begin(scope, []);
        var final = await SendHandler(db)
            .HandleAsync(
                new(chat.Id, Owner, "Còn khoản đó?", null, null, Continuation: resumed),
                default
            );
        Assert.Null(db.LastRagRequest!.Attachments);
        Assert.Contains(db.LastRagRequest.History!, h => h.Content == query);
        cache.Finish(resumed, final, null);
    }

    [Fact]
    public async Task Reuse_does_not_extend_absolute_lifetime_and_logout_invalidates_pending_writes()
    {
        var db = new Store();
        var chat = db.AddConversation(Owner, "sample");
        var result = await SendHandler(db)
            .HandleAsync(new(chat.Id, Owner, "sample", Jan1, Dec31), default);
        var clock = new VolatileClock();
        var journal = new Infrastructure.Persistence.LocalPrivacyJournal(
            Infrastructure.Persistence.PolicyHistory.File(
                Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString())
            ),
            [],
            [],
            clock
        );
        using var cache = new Infrastructure.Persistence.TemporaryChatStore(clock, journal);
        var scope = new ChatScope(Owner, Guid.NewGuid(), chat.Id, false);
        cache.Finish(cache.Begin(scope, []), result, [new("fixture.txt", "text/plain", "YWJj")]);
        var file = Assert.Single(cache.Files(scope));
        for (var i = 1; i <= 4; i++)
        {
            clock.Current = Now.AddMinutes(55 * i);
            cache.Finish(cache.Begin(scope, [file.Id]), result, null);
        }
        Assert.Equal(Now.AddHours(4), Assert.Single(cache.Files(scope)).ExpiresAt);
        clock.Current = Now.AddHours(4);
        Assert.Empty(cache.Files(scope));
        var pending = cache.Begin(scope, []);
        cache.Clear(Owner, null, scope.Session);
        Assert.Throws<AppException>(() => cache.Finish(pending, result, null));
    }

    [Theory]
    [InlineData("Giả sử doanh thu là 900 triệu đồng", true)]
    [InlineData("Đổi công ty, xem xét hồ sơ mới", false)]
    [InlineData("Doanh thu đúng là 130 triệu đồng", false)]
    public async Task Long_chat_rebuilds_user_amount_without_importing_old_assistant_content(
        string change,
        bool retain
    )
    {
        var db = new Store();
        var chat = db.AddConversation(Owner, "sample");
        for (var i = 0; i < 20; i++)
        {
            var content =
                i == 0 ? "Doanh thu là 120.000.000 đồng"
                : i == 14 ? change
                : $"Q{i}";
            db.Messages.Add(
                ChatMessage.CreateUserMessage(chat.Id, content, null, null, Now.AddMinutes(i - 30))
            );
            db.Messages.Add(
                ChatMessage.CreateAiMessage(
                    chat.Id,
                    "A" + i,
                    ChatMessageScopeResult.InScope,
                    ChatMessageAnswerStatus.Answered,
                    null,
                    null,
                    null,
                    Now.AddMinutes(i - 30).AddSeconds(1)
                )
            );
        }
        await SendHandler(db).HandleAsync(new(chat.Id, Owner, "Còn thực tế?", null, null), default);
        var history = db.LastRagRequest!.History!;
        Assert.True(history.Count <= 12);
        Assert.Equal(retain, history.Any(t => t.Content.Contains("120.000.000 đồng")));
        Assert.DoesNotContain(history, t => t.Content == "A0");
    }

    [Fact]
    public async Task Create_and_list_conversations_persist_and_return_owner_items()
    {
        var store = new Store();
        var created = await new CreateConversation.CreateConversationHandler(
            store,
            store,
            new FixedClock()
        ).HandleAsync(new(Owner, "CIT 2026"), default);

        var list = await new ListConversations.ListConversationsHandler(store).HandleAsync(
            new(Owner),
            default
        );

        Assert.Single(list);
        Assert.Equal((created.Id, "CIT 2026"), (list[0].Id, list[0].Title));
        Assert.True(store.Saved);
    }

    [Fact]
    public async Task Send_records_free_usage_when_answered_and_stores_citations()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "New Conversation");
        store.NextRagResponse = new(
            "The standard CIT rate is 20%.",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.Answered,
            Jan1,
            Dec31,
            [
                new(
                    "320/2025/ND-CP",
                    "Decree 320",
                    "Article 11",
                    null,
                    null,
                    "20% tax rate",
                    Jan1,
                    null
                ),
            ]
        );

        var result = await SendHandler(store)
            .HandleAsync(
                new(conversation.Id, Owner, "What is the CIT rate in 2026?", Jan1, Dec31),
                default
            );

        Assert.Equal(AiUsagePaidWith.Free, Assert.Single(store.Usages).PaidWith);
        Assert.Equal(2, store.Messages.Count);
        Assert.Equal("What is the CIT rate in 2026?", conversation.Title);
        Assert.Single(result.AiMessageDto.Citations!);
    }

    [Fact]
    public async Task Send_does_not_record_usage_when_clarification_is_needed()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Tax question");
        store.NextRagResponse = new(
            "Which tax period do you mean?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            []
        );

        await SendHandler(store)
            .HandleAsync(new(conversation.Id, Owner, "What is the CIT rate?", null, null), default);

        Assert.Empty(store.Usages);
    }

    [Fact]
    public async Task Send_and_clarify_stay_free_when_ai_billing_is_disabled()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Tax question");
        var freeSettings = new AiBillingSettings { Enabled = false };

        var sent = await SendHandler(store, freeSettings)
            .HandleAsync(new(conversation.Id, Owner, "Question", Jan1, Dec31), default);

        var clarifyConversation = store.AddConversation(Owner, "Clarify topic");
        var userPrompt = ChatMessage.CreateUserMessage(
            clarifyConversation.Id,
            "What is the VAT rate?",
            null,
            null,
            Now.AddMinutes(-2)
        );
        var aiPrompt = ChatMessage.CreateAiMessage(
            clarifyConversation.Id,
            "Which period?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            null,
            Now.AddMinutes(-1)
        );
        store.Messages.AddRange([userPrompt, aiPrompt]);

        var clarified = await ClarifyHandler(store, freeSettings)
            .HandleAsync(new(aiPrompt.Id, Owner, "For 2026", Jan1, Dec31), default);

        Assert.Equal(ChatMessageSender.AI, sent.AiMessageDto.Sender);
        Assert.Equal(ChatMessageSender.AI, clarified.AiMessageDto.Sender);
        Assert.Empty(store.HoldCalls);
        Assert.Empty(store.CaptureCalls);
        Assert.Empty(store.ReleaseCalls);
        Assert.Equal(2, store.Usages.Count);
        Assert.All(
            store.Usages,
            usage =>
                Assert.Equal(
                    (AiUsagePaidWith.Free, 0L, AiUsageState.Captured),
                    (usage.PaidWith, usage.CreditHold, usage.State)
                )
        );
    }

    [Fact]
    public async Task The_admin_switch_turned_off_makes_ai_free_even_when_the_setting_charges()
    {
        var store = new Store
        {
            BillingSwitch = AiBillingSwitch.Create(false, Guid.NewGuid(), Now),
        };
        var conversation = store.AddConversation(Owner, "Tax question");

        await SendHandler(store, EnabledBillingSettings)
            .HandleAsync(new(conversation.Id, Owner, "Question", Jan1, Dec31), default);

        Assert.Empty(store.HoldCalls);
        Assert.Equal(AiUsagePaidWith.Free, Assert.Single(store.Usages).PaidWith);
    }

    [Fact]
    public async Task The_admin_switch_values_override_settings_for_chat_cost_and_free_quota()
    {
        var store = new Store
        {
            WalletBalance = 5_000,
            BillingSwitch = AiBillingSwitch.Create(
                true,
                Guid.NewGuid(),
                Now,
                freeQuotaEnabled: false,
                initialFreeQuota: 0,
                chatCreditCost: 2_500,
                draftCreditCost: 4_000
            ),
        };
        var conversation = store.AddConversation(Owner, "Tax question");
        var settings = new AiBillingSettings
        {
            Enabled = false,
            FreeQuotaEnabled = true,
            InitialFreeQuota = 10,
            ChatCreditCost = 1_000,
        };

        await SendHandler(store, settings)
            .HandleAsync(new(conversation.Id, Owner, "Question", Jan1, Dec31), default);

        Assert.Empty(store.Quotas);
        Assert.Equal(2_500, store.WalletBalance);
        Assert.Single(store.HoldCalls);
        Assert.Equal(2_500, Assert.Single(store.Usages).CreditHold);
        Assert.Equal(AiUsagePaidWith.Credit, Assert.Single(store.Usages).PaidWith);
    }

    [Fact]
    public async Task Send_rejects_when_wallet_credits_are_exhausted()
    {
        var store = new Store { WalletBalance = 500 };
        var conversation = store.AddConversation(Owner, "Tax question");

        var ex = await Assert.ThrowsAsync<AppException>(() =>
            SendHandler(store, EnabledBillingSettings)
                .HandleAsync(new(conversation.Id, Owner, "Question", Jan1, Dec31), default)
        );

        Assert.Equal("INSUFFICIENT_CREDITS", ex.Code);
        Assert.Null(store.LastRagRequest);
        Assert.False(store.Saved);
    }

    [Fact]
    public async Task Send_holds_and_captures_credits_when_answered()
    {
        var store = new Store { WalletBalance = 5_000 };
        var conversation = store.AddConversation(Owner, "Tax question");

        await SendHandler(store, EnabledBillingSettings)
            .HandleAsync(new(conversation.Id, Owner, "Question", Jan1, Dec31), default);

        Assert.Equal(4_000, store.WalletBalance);
        Assert.Single(store.HoldCalls);
        Assert.Single(store.CaptureCalls);
        Assert.Empty(store.ReleaseCalls);
        var usage = Assert.Single(store.Usages);
        Assert.Equal(
            (AiUsagePaidWith.Credit, 1_000L, AiUsageState.Captured),
            (usage.PaidWith, usage.CreditHold, usage.State)
        );
    }

    [Fact]
    public async Task Send_releases_held_credits_when_clarification_is_needed_or_rag_fails()
    {
        var clarifyStore = new Store { WalletBalance = 5_000 };
        var conv1 = clarifyStore.AddConversation(Owner, "Tax question");
        clarifyStore.NextRagResponse = new(
            "Which period?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            []
        );

        await SendHandler(clarifyStore, EnabledBillingSettings)
            .HandleAsync(new(conv1.Id, Owner, "Question", null, null), default);

        Assert.Equal(5_000, clarifyStore.WalletBalance);
        Assert.Single(clarifyStore.HoldCalls);
        Assert.Empty(clarifyStore.CaptureCalls);
        Assert.Single(clarifyStore.ReleaseCalls);
        Assert.Equal(AiUsageState.Refunded, Assert.Single(clarifyStore.Usages).State);

        var failStore = new Store { WalletBalance = 5_000, FailRag = true };
        var conv2 = failStore.AddConversation(Owner, "Tax question");

        await Assert.ThrowsAsync<AppException>(() =>
            SendHandler(failStore, EnabledBillingSettings)
                .HandleAsync(new(conv2.Id, Owner, "Question", Jan1, Dec31), default)
        );

        Assert.Equal(5_000, failStore.WalletBalance);
        Assert.Single(failStore.HoldCalls);
        Assert.Single(failStore.ReleaseCalls);
        Assert.False(failStore.Saved);
    }

    [Fact]
    public async Task Clarify_rejects_message_not_awaiting_clarification()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Tax question");
        var aiMessage = ChatMessage.CreateAiMessage(
            conversation.Id,
            "Answered",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.Answered,
            Jan1,
            Dec31,
            null,
            Now
        );
        store.Messages.Add(aiMessage);

        var ex = await Assert.ThrowsAsync<AppException>(() =>
            ClarifyHandler(store)
                .HandleAsync(new(aiMessage.Id, Owner, "Year 2026", Jan1, Dec31), default)
        );

        Assert.Equal("WORKFLOW_INVALID_CLARIFICATION_TARGET", ex.Code);
        Assert.Null(store.LastRagRequest);
    }

    [Fact]
    public async Task Clarify_forwards_original_question_and_records_free_usage_when_answered()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Tax question");
        var userQuestion = ChatMessage.CreateUserMessage(
            conversation.Id,
            "What is the CIT rate?",
            null,
            null,
            Now.AddMinutes(-2)
        );
        var aiPrompt = ChatMessage.CreateAiMessage(
            conversation.Id,
            "Which tax period?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            null,
            Now.AddMinutes(-1)
        );
        store.Messages.AddRange([userQuestion, aiPrompt]);
        store.NextRagResponse = new(
            "20% for 2026.",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.Answered,
            Jan1,
            Dec31,
            []
        );

        await ClarifyHandler(store)
            .HandleAsync(new(aiPrompt.Id, Owner, "For fiscal year 2026", Jan1, Dec31), default);

        Assert.Equal("What is the CIT rate?", store.LastRagRequest?.Query);
        Assert.Equal("For fiscal year 2026", store.LastRagRequest?.Clarification);
        Assert.Equal(AiUsagePaidWith.Free, Assert.Single(store.Usages).PaidWith);
    }

    [Fact]
    public async Task Delete_removes_owner_conversation_and_keeps_usage_detached()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Topic");
        await SendHandler(store)
            .HandleAsync(new(conversation.Id, Owner, "Question", Jan1, Dec31), default);
        var handler = new DeleteConversation.DeleteConversationHandler(
            store,
            store,
            store,
            new FixedClock()
        );

        var ex = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(new(conversation.Id, Stranger), default)
        );
        Assert.Equal(ErrorType.NotFound, ex.Type);
        Assert.Single(store.Conversations);

        await handler.HandleAsync(new(conversation.Id, Owner), default);

        Assert.Empty(store.Conversations);
        Assert.Empty(store.Messages);
        var usage = Assert.Single(store.Usages);
        Assert.Null(usage.ConversationId);
        Assert.Null(usage.QuestionId);
        Assert.True(store.Saved);
    }

    [Fact]
    public async Task Delete_all_clears_only_owner_history_and_keeps_usage_detached()
    {
        var store = new Store();
        var first = store.AddConversation(Owner, "First");
        store.AddConversation(Owner, "Second");
        var strangers = store.AddConversation(Stranger, "Other");
        await SendHandler(store)
            .HandleAsync(new(first.Id, Owner, "Question", Jan1, Dec31), default);

        var deleted = await new DeleteAllConversations.DeleteAllConversationsHandler(
            store,
            store,
            store,
            new FixedClock()
        ).HandleAsync(new(Owner), default);

        Assert.Equal(2, deleted);
        Assert.Equal(strangers.Id, Assert.Single(store.Conversations).Id);
        Assert.Empty(store.Messages);
        Assert.Null(Assert.Single(store.Usages).ConversationId);
        Assert.True(store.Saved);
    }

    [Fact]
    public async Task Messages_and_citations_reject_strangers_and_deserialize_citations()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Topic");
        store.NextRagResponse = new(
            "Answer",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.Answered,
            Jan1,
            Dec31,
            [new("123/2026/TT-BTC", "Circular 123", "Art 5", null, null, "Text", Jan1, null)]
        );
        var sent = await SendHandler(store)
            .HandleAsync(new(conversation.Id, Owner, "Question", Jan1, Dec31), default);

        await Assert.ThrowsAsync<AppException>(() =>
            new GetConversationMessages.GetConversationMessageHandler(store, store).HandleAsync(
                new(conversation.Id, Stranger),
                default
            )
        );
        await Assert.ThrowsAsync<AppException>(() =>
            new GetMessageCitations.GetMessageCitationsHandler(store, store).HandleAsync(
                new(sent.AiMessageDto.Id, Stranger),
                default
            )
        );

        var messages = await new GetConversationMessages.GetConversationMessageHandler(
            store,
            store
        ).HandleAsync(new(conversation.Id, Owner), default);
        var citations = await new GetMessageCitations.GetMessageCitationsHandler(
            store,
            store
        ).HandleAsync(new(sent.AiMessageDto.Id, Owner), default);

        Assert.Equal(2, messages.Count);
        Assert.Equal("123/2026/TT-BTC", Assert.Single(citations).DocNumber);
    }

    [Fact]
    public async Task Send_ignores_free_quota_when_ai_billing_is_disabled()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Tax question");
        var settings = new AiBillingSettings
        {
            Enabled = false,
            FreeQuotaEnabled = true,
            InitialFreeQuota = 10,
        };

        await SendHandler(store, settings)
            .HandleAsync(new(conversation.Id, Owner, "Question", Jan1, Dec31), default);

        Assert.Empty(store.Quotas);
        Assert.Empty(store.HoldCalls);
        Assert.Equal(AiUsagePaidWith.Free, Assert.Single(store.Usages).PaidWith);
    }

    [Fact]
    public async Task Send_charges_credits_immediately_when_free_quota_is_disabled()
    {
        var store = new Store { WalletBalance = 2_000 };
        var conversation = store.AddConversation(Owner, "Tax question");
        var settings = new AiBillingSettings
        {
            Enabled = true,
            FreeQuotaEnabled = false,
            InitialFreeQuota = 10,
            ChatCreditCost = 1_000,
        };

        await SendHandler(store, settings)
            .HandleAsync(new(conversation.Id, Owner, "Question", Jan1, Dec31), default);

        Assert.Empty(store.Quotas);
        Assert.Equal(1_000, store.WalletBalance);
        Assert.Single(store.HoldCalls);
        Assert.Equal(AiUsagePaidWith.Credit, Assert.Single(store.Usages).PaidWith);
    }

    [Fact]
    public async Task Send_uses_initial_free_quota_then_falls_back_to_credits_when_enabled()
    {
        var store = new Store { WalletBalance = 1_500 };
        var conversation = store.AddConversation(Owner, "Tax question");
        var settings = new AiBillingSettings
        {
            Enabled = true,
            FreeQuotaEnabled = true,
            InitialFreeQuota = 2,
            ChatCreditCost = 1_000,
        };

        await SendHandler(store, settings)
            .HandleAsync(new(conversation.Id, Owner, "Question 1", Jan1, Dec31), default);
        await SendHandler(store, settings)
            .HandleAsync(new(conversation.Id, Owner, "Question 2", Jan1, Dec31), default);

        Assert.Equal(0, store.Quotas[Owner].Balance);
        Assert.Empty(store.HoldCalls);
        Assert.Equal(1_500, store.WalletBalance);

        await SendHandler(store, settings)
            .HandleAsync(new(conversation.Id, Owner, "Question 3", Jan1, Dec31), default);

        Assert.Equal(500, store.WalletBalance);
        Assert.Single(store.HoldCalls);
        Assert.Equal(
            [AiUsagePaidWith.Quota, AiUsagePaidWith.Quota, AiUsagePaidWith.Credit],
            store.Usages.Select(u => u.PaidWith).ToArray()
        );

        var ex = await Assert.ThrowsAsync<AppException>(() =>
            SendHandler(store, settings)
                .HandleAsync(new(conversation.Id, Owner, "Question 4", Jan1, Dec31), default)
        );
        Assert.Equal("INSUFFICIENT_CREDITS", ex.Code);
    }

    [Fact]
    public async Task Send_refunds_free_quota_when_clarification_is_needed_or_rag_fails()
    {
        var clarifyStore = new Store();
        var conv1 = clarifyStore.AddConversation(Owner, "Tax question");
        clarifyStore.NextRagResponse = new(
            "Which period?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            []
        );
        var settings = new AiBillingSettings
        {
            Enabled = true,
            FreeQuotaEnabled = true,
            InitialFreeQuota = 2,
            ChatCreditCost = 1_000,
        };

        await SendHandler(clarifyStore, settings)
            .HandleAsync(new(conv1.Id, Owner, "Question", null, null), default);

        Assert.Equal(2, clarifyStore.Quotas[Owner].Balance);
        Assert.Empty(clarifyStore.Usages);
        Assert.Empty(clarifyStore.HoldCalls);

        var failStore = new Store { FailRag = true };
        var conv2 = failStore.AddConversation(Owner, "Tax question");

        await Assert.ThrowsAsync<AppException>(() =>
            SendHandler(failStore, settings)
                .HandleAsync(new(conv2.Id, Owner, "Question", Jan1, Dec31), default)
        );

        Assert.Equal(2, failStore.Quotas[Owner].Balance);
        Assert.Empty(failStore.Usages);
        Assert.False(failStore.Saved);
    }

    [Fact]
    public async Task Send_sets_round_one_and_24h_deadline_when_clarification_is_needed()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Tax question");
        store.NextRagResponse = new(
            "Vui lòng cho biết kỳ tính thuế áp dụng?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            []
        );

        var result = await SendHandler(store)
            .HandleAsync(
                new(conversation.Id, Owner, "Chi phí tiếp khách có được trừ?", null, null),
                default
            );

        Assert.Equal(ChatMessageAnswerStatus.NeedClarification, result.AiMessageDto.AnswerStatus);
        Assert.Equal(1, result.AiMessageDto.ClarificationRound);
        Assert.Equal(Now.AddHours(24), result.AiMessageDto.ClarificationDeadline);
        Assert.Null(result.AiMessageDto.ClosureReason);
        Assert.Equal(result.UserMessageDto.Id, store.Messages.Last().RootQuestionId);
    }

    [Fact]
    public async Task Clarify_allows_two_rounds_then_closes_as_insufficient_information_with_summary()
    {
        var clock = new MutableClock(Now);
        var store = new Store { WalletBalance = 5_000 };
        var conversation = store.AddConversation(Owner, "Tax question");
        store.NextRagResponse = new(
            "Vui lòng cho biết kỳ tính thuế áp dụng?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            []
        );

        var initial = await SendHandler(store, EnabledBillingSettings, clock)
            .HandleAsync(
                new(
                    conversation.Id,
                    Owner,
                    "Chi phí tài trợ có được trừ thuế TNDN không?",
                    null,
                    null
                ),
                default
            );
        Assert.Equal(1, initial.AiMessageDto.ClarificationRound);

        // Round 1 reply -> AI still needs clarification -> Round 2 (deadline refreshed to +24h)
        clock.Advance(TimeSpan.FromHours(2));
        store.NextRagResponse = new(
            "Vui lòng bổ sung loại hình tổ chức nhận tài trợ và năm phát sinh?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            []
        );
        var round2 = await ClarifyHandler(store, EnabledBillingSettings, clock)
            .HandleAsync(
                new(initial.AiMessageDto.Id, Owner, "Chi cho hội thảo địa phương", null, null),
                default
            );

        Assert.Equal(ChatMessageAnswerStatus.NeedClarification, round2.AiMessageDto.AnswerStatus);
        Assert.Equal(2, round2.AiMessageDto.ClarificationRound);
        Assert.Equal(clock.Current.AddHours(24), round2.AiMessageDto.ClarificationDeadline);
        Assert.Equal("Chi phí tài trợ có được trừ thuế TNDN không?", store.LastRagRequest?.Query);

        // Round 1 prompt is resolved and cannot be clarified again
        var replayEx = await Assert.ThrowsAsync<AppException>(() =>
            ClarifyHandler(store, EnabledBillingSettings, clock)
                .HandleAsync(new(initial.AiMessageDto.Id, Owner, "Duplicate", null, null), default)
        );
        Assert.Equal("WORKFLOW_INVALID_CLARIFICATION_TARGET", replayEx.Code);

        // Round 2 reply -> AI STILL needs clarification -> closed as INSUFFICIENT_INFORMATION
        clock.Advance(TimeSpan.FromHours(1));
        store.NextRagResponse = new(
            "Vẫn thiếu kỳ tính thuế và hồ sơ chứng từ tài trợ.",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            []
        );
        var closed = await ClarifyHandler(store, EnabledBillingSettings, clock)
            .HandleAsync(
                new(round2.AiMessageDto.Id, Owner, "Không rõ tổ chức nhận", null, null),
                default
            );

        Assert.Equal("Chi phí tài trợ có được trừ thuế TNDN không?", store.LastRagRequest?.Query);
        Assert.Contains("Chi cho hội thảo địa phương", store.LastRagRequest?.Clarification);
        Assert.Contains("Không rõ tổ chức nhận", store.LastRagRequest?.Clarification);
        Assert.Equal(
            ChatMessageAnswerStatus.InsufficientInformation,
            closed.AiMessageDto.AnswerStatus
        );
        Assert.Equal(
            ChatMessageClosureReason.ClarificationLimitReached,
            closed.AiMessageDto.ClosureReason
        );
        Assert.Equal(2, closed.AiMessageDto.ClarificationRound);
        Assert.Null(closed.AiMessageDto.ClarificationDeadline);
        Assert.False(string.IsNullOrWhiteSpace(closed.AiMessageDto.MissingInformationSummary));
        Assert.Contains("Vẫn thiếu kỳ tính thuế", closed.AiMessageDto.MissingInformationSummary);
        Assert.Contains("không đưa ra kết luận chắc chắn", closed.AiMessageDto.Content);

        // Credit was never captured: all holds were released and wallet balance stays intact
        Assert.Equal(5_000, store.WalletBalance);
        Assert.Empty(store.CaptureCalls);
        Assert.Equal(3, store.ReleaseCalls.Count);
        Assert.All(store.Usages, u => Assert.Equal(AiUsageState.Refunded, u.State));
    }

    [Fact]
    public async Task Clarify_succeeds_on_round_two_and_captures_credit_when_answered()
    {
        var clock = new MutableClock(Now);
        var store = new Store { WalletBalance = 5_000 };
        var conversation = store.AddConversation(Owner, "Tax question");
        store.NextRagResponse = new(
            "Kỳ tính thuế nào?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            []
        );
        var round1 = await SendHandler(store, EnabledBillingSettings, clock)
            .HandleAsync(new(conversation.Id, Owner, "Thuế suất TNDN?", null, null), default);

        clock.Advance(TimeSpan.FromHours(1));
        var round2 = await ClarifyHandler(store, EnabledBillingSettings, clock)
            .HandleAsync(
                new(round1.AiMessageDto.Id, Owner, "Doanh nghiệp nhỏ", null, null),
                default
            );
        Assert.Equal(2, round2.AiMessageDto.ClarificationRound);

        clock.Advance(TimeSpan.FromHours(1));
        store.NextRagResponse = new(
            "Thuế suất TNDN phổ thông năm 2026 là 20%.",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.Answered,
            Jan1,
            Dec31,
            []
        );
        var answered = await ClarifyHandler(store, EnabledBillingSettings, clock)
            .HandleAsync(new(round2.AiMessageDto.Id, Owner, "Năm 2026", Jan1, Dec31), default);

        Assert.Equal(ChatMessageAnswerStatus.Answered, answered.AiMessageDto.AnswerStatus);
        Assert.Equal(4_000, store.WalletBalance);
        Assert.Single(store.CaptureCalls);
    }

    [Fact]
    public async Task Clarify_after_24h_closes_question_as_user_did_not_clarify_without_calling_rag()
    {
        var clock = new MutableClock(Now);
        var store = new Store { WalletBalance = 4_000 };
        var conversation = store.AddConversation(Owner, "Tax question");
        var rootQuestion = ChatMessage.CreateUserMessage(
            conversation.Id,
            "Chi phí lãi vay có bị khống chế?",
            null,
            null,
            Now
        );
        var prompt = ChatMessage.CreateAiMessage(
            conversation.Id,
            "Vui lòng cho biết kỳ tính thuế và doanh nghiệp có giao dịch liên kết không?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            null,
            Now,
            clarificationRound: 1,
            clarificationDeadline: Now.AddHours(24),
            rootQuestionId: rootQuestion.Id
        );
        store.Messages.AddRange([rootQuestion, prompt]);

        // Pre-existing reserved credit hold linked to the question must be released on expiry
        var reservedUsage = AiUsage.Create(
            Owner,
            conversation.Id,
            rootQuestion.Id,
            AiUsagePaidWith.Credit,
            1_000,
            AiUsageState.Reserved,
            Now
        );
        store.WalletHeld = 1_000;
        store.Usages.Add(reservedUsage);

        clock.Advance(TimeSpan.FromHours(24));

        var ex = await Assert.ThrowsAsync<AppException>(() =>
            ClarifyHandler(store, EnabledBillingSettings, clock)
                .HandleAsync(new(prompt.Id, Owner, "Năm 2026", Jan1, Dec31), default)
        );

        Assert.Equal("WORKFLOW_CLARIFICATION_EXPIRED", ex.Code);
        Assert.Null(store.LastRagRequest);
        Assert.NotNull(prompt.ClarificationResolvedAt);
        var closed = store.Messages.Last();
        Assert.Equal(ChatMessageAnswerStatus.InsufficientInformation, closed.AnswerStatus);
        Assert.Equal(ChatMessageClosureReason.UserDidNotClarify, closed.ClosureReason);
        Assert.False(string.IsNullOrWhiteSpace(closed.MissingInformationSummary));
        Assert.Contains("không đưa ra kết luận chắc chắn", closed.Content);
        Assert.Equal(AiUsageState.Refunded, reservedUsage.State);
        Assert.Equal(5_000, store.WalletBalance);
        Assert.Single(store.ReleaseCalls, reservedUsage.Id);
    }

    [Fact]
    public async Task Expire_clarification_closes_overdue_prompt_and_releases_reserved_credit()
    {
        var clock = new MutableClock(Now);
        var store = new Store { WalletBalance = 4_000, WalletHeld = 1_000 };
        var conversation = store.AddConversation(Owner, "Tax question");
        var rootQuestion = ChatMessage.CreateUserMessage(
            conversation.Id,
            "Chi phí quảng cáo có được trừ?",
            null,
            null,
            Now
        );
        var prompt = ChatMessage.CreateAiMessage(
            conversation.Id,
            "Vui lòng cho biết năm phát sinh giao dịch?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            null,
            Now,
            clarificationRound: 1,
            clarificationDeadline: Now.AddHours(24),
            rootQuestionId: rootQuestion.Id
        );
        store.Messages.AddRange([rootQuestion, prompt]);
        var reservedUsage = AiUsage.Create(
            Owner,
            conversation.Id,
            rootQuestion.Id,
            AiUsagePaidWith.Credit,
            1_000,
            AiUsageState.Reserved,
            Now
        );
        store.Usages.Add(reservedUsage);

        // Before 24 hours: expiry job must leave prompt open
        clock.Advance(TimeSpan.FromHours(23).Add(TimeSpan.FromMinutes(59)));
        await ExpireHandler(store, EnabledBillingSettings, clock)
            .HandleAsync(new(prompt.Id), default);
        Assert.Equal(2, store.Messages.Count);
        Assert.Null(prompt.ClarificationResolvedAt);
        Assert.Empty(store.ReleaseCalls);

        // At 24 hours: closes with INSUFFICIENT_INFORMATION / USER_DID_NOT_CLARIFY and releases hold
        clock.Advance(TimeSpan.FromMinutes(1));
        await ExpireHandler(store, EnabledBillingSettings, clock)
            .HandleAsync(new(prompt.Id), default);

        Assert.Equal(3, store.Messages.Count);
        Assert.NotNull(prompt.ClarificationResolvedAt);
        var closed = store.Messages.Last();
        Assert.Equal(ChatMessageAnswerStatus.InsufficientInformation, closed.AnswerStatus);
        Assert.Equal(ChatMessageClosureReason.UserDidNotClarify, closed.ClosureReason);
        Assert.Contains(
            "Vui lòng cho biết năm phát sinh giao dịch?",
            closed.MissingInformationSummary
        );
        Assert.Contains("không đưa ra kết luận chắc chắn", closed.Content);
        Assert.Equal(AiUsageState.Refunded, reservedUsage.State);
        Assert.Equal(5_000, store.WalletBalance);
        Assert.Single(store.ReleaseCalls, reservedUsage.Id);

        // Running again is idempotent
        await ExpireHandler(store, EnabledBillingSettings, clock)
            .HandleAsync(new(prompt.Id), default);
        Assert.Equal(3, store.Messages.Count);
        Assert.Single(store.ReleaseCalls);
    }

    [Fact]
    public async Task Expire_clarification_keeps_captured_credit_intact_and_skips_billing_when_disabled()
    {
        var clock = new MutableClock(Now.AddHours(25));
        var store = new Store { WalletBalance = 4_000 };
        var conversation = store.AddConversation(Owner, "Tax question");
        var rootQuestion = ChatMessage.CreateUserMessage(
            conversation.Id,
            "Khấu hao TSCĐ?",
            null,
            null,
            Now
        );
        var prompt = ChatMessage.CreateAiMessage(
            conversation.Id,
            "Vui lòng nêu loại tài sản và kỳ tính thuế?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            null,
            Now,
            clarificationRound: 2,
            clarificationDeadline: Now.AddHours(24),
            rootQuestionId: rootQuestion.Id
        );
        store.Messages.AddRange([rootQuestion, prompt]);
        var capturedUsage = AiUsage.Create(
            Owner,
            conversation.Id,
            rootQuestion.Id,
            AiUsagePaidWith.Credit,
            1_000,
            AiUsageState.Captured,
            Now
        );
        store.Usages.Add(capturedUsage);

        await ExpireHandler(store, EnabledBillingSettings, clock)
            .HandleAsync(new(prompt.Id), default);

        Assert.Equal(AiUsageState.Captured, capturedUsage.State);
        Assert.Empty(store.ReleaseCalls);
        Assert.Equal(4_000, store.WalletBalance);
        var closed = store.Messages.Last();
        Assert.Equal(ChatMessageAnswerStatus.InsufficientInformation, closed.AnswerStatus);
        Assert.Equal(ChatMessageClosureReason.UserDidNotClarify, closed.ClosureReason);
        Assert.Equal(2, closed.ClarificationRound);
    }

    [Fact]
    public async Task Send_forwards_four_recent_pairs_in_chronological_order_with_user_before_ai_tiebreak()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Tax question");
        var period2025Start = new DateOnly(2025, 1, 1);
        var period2025End = new DateOnly(2025, 12, 31);

        var u1 = ChatMessage.CreateUserMessage(
            conversation.Id,
            "Q1",
            period2025Start,
            period2025End,
            Now.AddMinutes(-40)
        );
        var a1 = ChatMessage.CreateAiMessage(
            conversation.Id,
            "A1",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.Answered,
            period2025Start,
            period2025End,
            null,
            Now.AddMinutes(-39),
            rootQuestionId: u1.Id
        );
        var u2 = ChatMessage.CreateUserMessage(
            conversation.Id,
            "Q2",
            period2025Start,
            period2025End,
            Now.AddMinutes(-30)
        );
        var a2 = ChatMessage.CreateAiMessage(
            conversation.Id,
            "A2",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.Answered,
            period2025Start,
            period2025End,
            null,
            Now.AddMinutes(-29),
            rootQuestionId: u2.Id
        );
        var u3 = ChatMessage.CreateUserMessage(
            conversation.Id,
            "Q3",
            null,
            null,
            Now.AddMinutes(-20)
        );
        var a3 = ChatMessage.CreateAiMessage(
            conversation.Id,
            "A3",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.Answered,
            Jan1,
            Dec31,
            null,
            Now.AddMinutes(-19),
            rootQuestionId: u3.Id
        );
        var sameTimestamp = Now.AddMinutes(-10);
        var u4 = ChatMessage.CreateUserMessage(conversation.Id, "Q4", Jan1, Dec31, sameTimestamp);
        var a4 = ChatMessage.CreateAiMessage(
            conversation.Id,
            "A4",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.Answered,
            Jan1,
            Dec31,
            null,
            sameTimestamp,
            rootQuestionId: u4.Id
        );

        // Add A4 before U4 at equal timestamps to verify deterministic User-before-AI ordering.
        store.Messages.AddRange([u1, a1, u2, a2, u3, a3, a4, u4]);

        await SendHandler(store)
            .HandleAsync(new(conversation.Id, Owner, "Q5 follow-up?", null, null), default);

        var history = store.LastRagRequest?.History;
        Assert.NotNull(history);
        Assert.Equal(8, history.Count);
        Assert.Equal(
            [
                new RagHistoryTurn("user", "Q1", period2025Start, period2025End),
                new RagHistoryTurn("assistant", "A1", period2025Start, period2025End),
                new RagHistoryTurn("user", "Q2", period2025Start, period2025End),
                new RagHistoryTurn("assistant", "A2", period2025Start, period2025End),
                new RagHistoryTurn("user", "Q3"),
                new RagHistoryTurn("assistant", "A3", Jan1, Dec31),
                new RagHistoryTurn("user", "Q4", Jan1, Dec31),
                new RagHistoryTurn("assistant", "A4", Jan1, Dec31),
            ],
            history
        );
    }

    [Fact]
    public async Task Send_excludes_rejected_and_insufficient_information_turns_and_handles_missing_root_safely()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Tax question");

        // Index 0 stray rejected AI message with RootQuestionId == null must not throw or drop valid turns.
        var orphanRejectedAtStart = ChatMessage.CreateAiMessage(
            conversation.Id,
            "Orphan rejected",
            ChatMessageScopeResult.OutOfScope,
            ChatMessageAnswerStatus.Rejected,
            null,
            null,
            null,
            Now.AddMinutes(-60),
            rootQuestionId: null
        );
        var u1 = ChatMessage.CreateUserMessage(
            conversation.Id,
            "Q1 valid",
            Jan1,
            Dec31,
            Now.AddMinutes(-50)
        );
        var a1 = ChatMessage.CreateAiMessage(
            conversation.Id,
            "A1 valid",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.Answered,
            Jan1,
            Dec31,
            null,
            Now.AddMinutes(-49),
            rootQuestionId: u1.Id
        );
        // Rejected AI message whose predecessor is AI (not User) must not exclude A1.
        var strayRejectedAfterAi = ChatMessage.CreateAiMessage(
            conversation.Id,
            "Stray rejected after AI",
            ChatMessageScopeResult.OutOfScope,
            ChatMessageAnswerStatus.Rejected,
            null,
            null,
            null,
            Now.AddMinutes(-48),
            rootQuestionId: null
        );
        // Legacy rejected pair with RootQuestionId == null: both user and AI turns must be excluded.
        var u2LegacyRejected = ChatMessage.CreateUserMessage(
            conversation.Id,
            "Q2 legacy rejected",
            null,
            null,
            Now.AddMinutes(-40)
        );
        var a2LegacyRejected = ChatMessage.CreateAiMessage(
            conversation.Id,
            "A2 legacy rejected",
            ChatMessageScopeResult.OutOfScope,
            ChatMessageAnswerStatus.Rejected,
            null,
            null,
            null,
            Now.AddMinutes(-39),
            rootQuestionId: null
        );
        // Clarification thread ending in INSUFFICIENT_INFORMATION: entire thread excluded via RootQuestionId.
        var u3Insufficient = ChatMessage.CreateUserMessage(
            conversation.Id,
            "Q3 insufficient",
            null,
            null,
            Now.AddMinutes(-30)
        );
        var a3Clarify = ChatMessage.CreateAiMessage(
            conversation.Id,
            "Which year?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            null,
            Now.AddMinutes(-29),
            clarificationRound: 1,
            rootQuestionId: u3Insufficient.Id
        );
        var u3ClarificationReply = ChatMessage.CreateUserMessage(
            conversation.Id,
            "Not sure",
            null,
            null,
            Now.AddMinutes(-28),
            rootQuestionId: u3Insufficient.Id
        );
        var a3Insufficient = ChatMessage.CreateInsufficientInformationMessage(
            conversation.Id,
            u3Insufficient.Id,
            2,
            ChatMessageClosureReason.ClarificationLimitReached,
            "Missing tax period",
            null,
            null,
            Now.AddMinutes(-27)
        );
        var u4 = ChatMessage.CreateUserMessage(
            conversation.Id,
            "Q4 valid",
            Jan1,
            Dec31,
            Now.AddMinutes(-10)
        );
        var a4 = ChatMessage.CreateAiMessage(
            conversation.Id,
            "A4 valid",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.Answered,
            Jan1,
            Dec31,
            null,
            Now.AddMinutes(-9),
            rootQuestionId: u4.Id
        );

        store.Messages.AddRange([
            orphanRejectedAtStart,
            u1,
            a1,
            strayRejectedAfterAi,
            u2LegacyRejected,
            a2LegacyRejected,
            u3Insufficient,
            a3Clarify,
            u3ClarificationReply,
            a3Insufficient,
            u4,
            a4,
        ]);

        await SendHandler(store)
            .HandleAsync(new(conversation.Id, Owner, "Next question?", Jan1, Dec31), default);

        var history = store.LastRagRequest?.History;
        Assert.NotNull(history);
        Assert.Equal(
            [
                new RagHistoryTurn("user", "Q1 valid", Jan1, Dec31),
                new RagHistoryTurn("assistant", "A1 valid", Jan1, Dec31),
                new RagHistoryTurn("user", "Q4 valid", Jan1, Dec31),
                new RagHistoryTurn("assistant", "A4 valid", Jan1, Dec31),
            ],
            history
        );
    }

    [Fact]
    public async Task Send_trims_and_truncates_history_content_and_discards_whitespace_messages()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Tax question");
        var blankMessage = ChatMessage.CreateUserMessage(
            conversation.Id,
            "   \t\r\n  ",
            null,
            null,
            Now.AddMinutes(-30)
        );
        var longUserQuestion = $"  {new string('u', 6_100)}  ";
        var longUserMessage = ChatMessage.CreateUserMessage(
            conversation.Id,
            longUserQuestion,
            Jan1,
            Dec31,
            Now.AddMinutes(-20)
        );
        var longAiAnswer = $"  {new string('a', 700)}  ";
        var longAiMessage = ChatMessage.CreateAiMessage(
            conversation.Id,
            longAiAnswer,
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.Answered,
            Jan1,
            Dec31,
            null,
            Now.AddMinutes(-19),
            rootQuestionId: longUserMessage.Id
        );
        store.Messages.AddRange([blankMessage, longUserMessage, longAiMessage]);

        await SendHandler(store)
            .HandleAsync(new(conversation.Id, Owner, "Follow-up?", Jan1, Dec31), default);

        var history = store.LastRagRequest?.History;
        Assert.NotNull(history);
        Assert.Equal(2, history.Count);
        Assert.Equal("user", history[0].Role);
        Assert.Equal(6_000, history[0].Content.Length);
        Assert.EndsWith("...", history[0].Content);
        Assert.Equal("assistant", history[1].Role);
        Assert.Equal(600, history[1].Content.Length);
        Assert.EndsWith("...", history[1].Content);
    }

    [Fact]
    public async Task Clarify_keeps_history_null_even_when_prior_messages_exist()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Tax question");
        var priorUser = ChatMessage.CreateUserMessage(
            conversation.Id,
            "Prior question",
            Jan1,
            Dec31,
            Now.AddMinutes(-10)
        );
        var priorAi = ChatMessage.CreateAiMessage(
            conversation.Id,
            "Prior answer",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.Answered,
            Jan1,
            Dec31,
            null,
            Now.AddMinutes(-9),
            rootQuestionId: priorUser.Id
        );
        var targetQuestion = ChatMessage.CreateUserMessage(
            conversation.Id,
            "Current unclear question",
            null,
            null,
            Now.AddMinutes(-2)
        );
        var clarifyPrompt = ChatMessage.CreateAiMessage(
            conversation.Id,
            "Which year?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            null,
            Now.AddMinutes(-1),
            clarificationRound: 1,
            clarificationDeadline: Now.AddHours(24),
            rootQuestionId: targetQuestion.Id
        );
        store.Messages.AddRange([priorUser, priorAi, targetQuestion, clarifyPrompt]);

        await ClarifyHandler(store)
            .HandleAsync(new(clarifyPrompt.Id, Owner, "Year 2026", Jan1, Dec31), default);

        Assert.Equal("Current unclear question", store.LastRagRequest?.Query);
        Assert.Equal("Year 2026", store.LastRagRequest?.Clarification);
        Assert.Null(store.LastRagRequest?.History);
    }

    [Fact]
    public async Task RagQueryClient_serializes_history_turns_when_present_and_null_when_absent()
    {
        var handler = new CapturingHttpMessageHandler();
        using var httpClient = new HttpClient(handler)
        {
            BaseAddress = new Uri("http://localhost:5200"),
        };
        var client = new RagQueryClient(httpClient, NullLogger<RagQueryClient>.Instance);

        var withHistoryRequest = new RagQueryRequest(
            Guid.NewGuid(),
            "Follow-up?",
            Clarification: null,
            Jan1,
            Dec31,
            History:
            [
                new RagHistoryTurn("user", "First question", Jan1, Dec31),
                new RagHistoryTurn("assistant", "First answer"),
            ]
        );
        await client.QueryAsync(withHistoryRequest, default);

        Assert.NotNull(handler.LastRequestBody);
        using (var doc = JsonDocument.Parse(handler.LastRequestBody))
        {
            var history = doc.RootElement.GetProperty("history");
            Assert.Equal(JsonValueKind.Array, history.ValueKind);
            Assert.Equal(2, history.GetArrayLength());

            var first = history[0];
            Assert.Equal("user", first.GetProperty("role").GetString());
            Assert.Equal("First question", first.GetProperty("content").GetString());
            Assert.Equal("2026-01-01", first.GetProperty("periodStart").GetString());
            Assert.Equal("2026-12-31", first.GetProperty("periodEnd").GetString());

            var second = history[1];
            Assert.Equal("assistant", second.GetProperty("role").GetString());
            Assert.Equal("First answer", second.GetProperty("content").GetString());
            Assert.Equal(JsonValueKind.Null, second.GetProperty("periodStart").ValueKind);
            Assert.Equal(JsonValueKind.Null, second.GetProperty("periodEnd").ValueKind);
        }

        var withoutHistoryRequest = new RagQueryRequest(
            Guid.NewGuid(),
            "Standalone question",
            Clarification: null,
            Jan1,
            Dec31
        );
        await client.QueryAsync(withoutHistoryRequest, default);

        Assert.NotNull(handler.LastRequestBody);
        using (var doc = JsonDocument.Parse(handler.LastRequestBody))
        {
            Assert.Equal(JsonValueKind.Null, doc.RootElement.GetProperty("history").ValueKind);
        }
    }

    [Fact]
    public async Task Send_attaches_user_tax_profile_business_context_without_overwriting_null_request_period()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Tax question");
        var profileStart = new DateOnly(2025, 1, 1);
        var profileEnd = new DateOnly(2025, 12, 31);
        store.TaxProfiles[Owner] = UserTaxProfile.Create(
            Owner,
            profileStart,
            profileEnd,
            UserTaxProfileRevenueTiers.Under3B,
            "Software services",
            Now
        );

        await SendHandler(store)
            .HandleAsync(new(conversation.Id, Owner, "What is the CIT rate?", null, null), default);

        var sent = store.LastRagRequest;
        Assert.NotNull(sent);
        Assert.Null(sent.PeriodStart);
        Assert.Null(sent.PeriodEnd);
        Assert.NotNull(sent.BusinessContext);
        Assert.Equal(profileStart, sent.BusinessContext.DefaultPeriodStart);
        Assert.Equal(profileEnd, sent.BusinessContext.DefaultPeriodEnd);
        Assert.Equal(UserTaxProfileRevenueTiers.Under3B, sent.BusinessContext.RevenueTier);
        Assert.Equal("Software services", sent.BusinessContext.BusinessSector);
    }

    [Fact]
    public async Task Send_explicit_request_period_overrides_profile_default_period_while_keeping_tier_and_sector()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Tax question");
        var profileStart = new DateOnly(2025, 1, 1);
        var profileEnd = new DateOnly(2025, 12, 31);
        store.TaxProfiles[Owner] = UserTaxProfile.Create(
            Owner,
            profileStart,
            profileEnd,
            UserTaxProfileRevenueTiers.From3BTo50B,
            "Logistics",
            Now
        );

        await SendHandler(store)
            .HandleAsync(
                new(conversation.Id, Owner, "What is the CIT rate?", Jan1, Dec31),
                default
            );

        var sent = store.LastRagRequest;
        Assert.NotNull(sent);
        Assert.Equal(Jan1, sent.PeriodStart);
        Assert.Equal(Dec31, sent.PeriodEnd);
        Assert.NotNull(sent.BusinessContext);
        Assert.Null(sent.BusinessContext.DefaultPeriodStart);
        Assert.Null(sent.BusinessContext.DefaultPeriodEnd);
        Assert.Equal(UserTaxProfileRevenueTiers.From3BTo50B, sent.BusinessContext.RevenueTier);
        Assert.Equal("Logistics", sent.BusinessContext.BusinessSector);
    }

    [Fact]
    public async Task Send_leaves_business_context_null_when_no_profile_or_empty_profile_exists()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Tax question");

        await SendHandler(store)
            .HandleAsync(
                new(conversation.Id, Owner, "Question without profile", null, null),
                default
            );

        Assert.NotNull(store.LastRagRequest);
        Assert.Null(store.LastRagRequest!.BusinessContext);

        store.TaxProfiles[Owner] = UserTaxProfile.Create(Owner, null, null, null, null, Now);

        await SendHandler(store)
            .HandleAsync(
                new(conversation.Id, Owner, "Question with blank profile", null, null),
                default
            );

        Assert.NotNull(store.LastRagRequest);
        Assert.Null(store.LastRagRequest!.BusinessContext);
    }

    [Fact]
    public async Task Clarify_preserves_business_context_and_respects_effective_period_precedence()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Tax question");
        var profileStart = new DateOnly(2025, 1, 1);
        var profileEnd = new DateOnly(2025, 12, 31);
        store.TaxProfiles[Owner] = UserTaxProfile.Create(
            Owner,
            profileStart,
            profileEnd,
            UserTaxProfileRevenueTiers.Under3B,
            "Retail",
            Now
        );

        var rootQuestion = ChatMessage.CreateUserMessage(
            conversation.Id,
            "Chi phi nay co duoc tru khong?",
            null,
            null,
            Now.AddMinutes(-2)
        );
        var openPrompt = ChatMessage.CreateAiMessage(
            conversation.Id,
            "Vui long bo sung chung tu?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            null,
            Now.AddMinutes(-1),
            clarificationRound: 1,
            clarificationDeadline: Now.AddHours(24),
            rootQuestionId: rootQuestion.Id
        );
        store.Messages.AddRange([rootQuestion, openPrompt]);

        await ClarifyHandler(store)
            .HandleAsync(new(openPrompt.Id, Owner, "Co hoa don day du", null, null), default);

        var withoutPeriod = store.LastRagRequest;
        Assert.NotNull(withoutPeriod);
        Assert.Null(withoutPeriod!.PeriodStart);
        Assert.Null(withoutPeriod.PeriodEnd);
        Assert.NotNull(withoutPeriod.BusinessContext);
        Assert.Equal(profileStart, withoutPeriod.BusinessContext!.DefaultPeriodStart);
        Assert.Equal(profileEnd, withoutPeriod.BusinessContext.DefaultPeriodEnd);
        Assert.Equal(UserTaxProfileRevenueTiers.Under3B, withoutPeriod.BusinessContext.RevenueTier);
        Assert.Equal("Retail", withoutPeriod.BusinessContext.BusinessSector);

        var promptWithPeriod = ChatMessage.CreateAiMessage(
            conversation.Id,
            "Vui long bo sung chung tu?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            Jan1,
            Dec31,
            null,
            Now.AddMinutes(-1),
            clarificationRound: 1,
            clarificationDeadline: Now.AddHours(24),
            rootQuestionId: rootQuestion.Id
        );
        store.Messages.Add(promptWithPeriod);

        await ClarifyHandler(store)
            .HandleAsync(new(promptWithPeriod.Id, Owner, "Nam 2026", Jan1, Dec31), default);

        var withPeriod = store.LastRagRequest;
        Assert.NotNull(withPeriod);
        Assert.Equal(Jan1, withPeriod!.PeriodStart);
        Assert.Equal(Dec31, withPeriod.PeriodEnd);
        Assert.NotNull(withPeriod.BusinessContext);
        Assert.Null(withPeriod.BusinessContext!.DefaultPeriodStart);
        Assert.Null(withPeriod.BusinessContext.DefaultPeriodEnd);
        Assert.Equal(UserTaxProfileRevenueTiers.Under3B, withPeriod.BusinessContext.RevenueTier);
        Assert.Equal("Retail", withPeriod.BusinessContext.BusinessSector);
    }

    [Fact]
    public async Task RagQueryClient_serializes_business_context_when_present_and_null_when_absent()
    {
        var handler = new CapturingHttpMessageHandler();
        using var httpClient = new HttpClient(handler)
        {
            BaseAddress = new Uri("http://localhost:5200"),
        };
        var client = new RagQueryClient(httpClient, NullLogger<RagQueryClient>.Instance);

        var withContextRequest = new RagQueryRequest(
            Guid.NewGuid(),
            "CIT rate?",
            Clarification: null,
            PeriodStart: null,
            PeriodEnd: null,
            History: null,
            BusinessContext: new RagBusinessContext(
                new DateOnly(2025, 1, 1),
                new DateOnly(2025, 12, 31),
                UserTaxProfileRevenueTiers.Under3B,
                "Software"
            )
        );
        await client.QueryAsync(withContextRequest, default);

        Assert.NotNull(handler.LastRequestBody);
        using (var doc = JsonDocument.Parse(handler.LastRequestBody))
        {
            var ctx = doc.RootElement.GetProperty("businessContext");
            Assert.Equal("2025-01-01", ctx.GetProperty("defaultPeriodStart").GetString());
            Assert.Equal("2025-12-31", ctx.GetProperty("defaultPeriodEnd").GetString());
            Assert.Equal(
                UserTaxProfileRevenueTiers.Under3B,
                ctx.GetProperty("revenueTier").GetString()
            );
            Assert.Equal("Software", ctx.GetProperty("businessSector").GetString());
        }

        var withoutContextRequest = new RagQueryRequest(
            Guid.NewGuid(),
            "CIT rate?",
            Clarification: null,
            Jan1,
            Dec31
        );
        await client.QueryAsync(withoutContextRequest, default);

        Assert.NotNull(handler.LastRequestBody);
        using (var doc = JsonDocument.Parse(handler.LastRequestBody))
        {
            Assert.Equal(
                JsonValueKind.Null,
                doc.RootElement.GetProperty("businessContext").ValueKind
            );
        }
    }

    private sealed class CapturingHttpMessageHandler : HttpMessageHandler
    {
        public string? LastRequestBody { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken
        )
        {
            LastRequestBody = request.Content is null
                ? null
                : await request.Content.ReadAsStringAsync(cancellationToken);

            const string jsonResponse = """
                {
                  "content": "Answer",
                  "scopeResult": "IN_SCOPE",
                  "answerStatus": "ANSWERED",
                  "periodStart": "2026-01-01",
                  "periodEnd": "2026-12-31",
                  "citations": []
                }
                """;
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(jsonResponse, Encoding.UTF8, "application/json"),
            };
        }
    }

    private static readonly AiBillingSettings FreeBillingSettings = new() { Enabled = false };

    private static readonly AiBillingSettings EnabledBillingSettings = new()
    {
        Enabled = true,
        ChatCreditCost = 1_000,
        DraftCreditCost = 2_000,
    };

    private static SendChatMessage.SendChatMessageHandler SendHandler(
        Store store,
        AiBillingSettings? settings = null,
        TimeProvider? clock = null
    )
    {
        var billing = settings ?? FreeBillingSettings;
        var time = clock ?? new FixedClock();
        var chargeService = new AiCreditChargeService(store, store, store, store, billing, time);
        return new(store, store, store, chargeService, store, time, store);
    }

    private static ClarifyChatMessage.ClarifyChatMessageHandler ClarifyHandler(
        Store store,
        AiBillingSettings? settings = null,
        TimeProvider? clock = null
    )
    {
        var billing = settings ?? FreeBillingSettings;
        var time = clock ?? new FixedClock();
        var chargeService = new AiCreditChargeService(store, store, store, store, billing, time);
        return new(store, store, store, chargeService, store, time, store);
    }

    private static ExpireChatClarificationHandler ExpireHandler(
        Store store,
        AiBillingSettings? settings = null,
        TimeProvider? clock = null
    )
    {
        var billing = settings ?? FreeBillingSettings;
        var time = clock ?? new FixedClock();
        var chargeService = new AiCreditChargeService(store, store, store, store, billing, time);
        return new(store, store, chargeService, store, time);
    }

    private sealed class FixedClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class MutableClock(DateTimeOffset start) : TimeProvider
    {
        public DateTimeOffset Current { get; private set; } = start;

        public void Advance(TimeSpan delta) => Current = Current.Add(delta);

        public override DateTimeOffset GetUtcNow() => Current;
    }

    private sealed class Store
        : IConversationRepository,
            IChatMessageRepository,
            IAiQuotaRepository,
            IAiUsageRepository,
            IAiCredits,
            IAiBillingSwitchRepository,
            IRagQueryClient,
            IUserTaxProfileRepository,
            IUnitOfWork,
            ITransaction
    {
        public List<Conversation> Conversations { get; } = [];
        public List<ChatMessage> Messages { get; } = [];
        public Dictionary<Guid, AiQuota> Quotas { get; } = [];
        public List<AiUsage> Usages { get; } = [];
        public Dictionary<Guid, UserTaxProfile> TaxProfiles { get; } = [];
        public AiBillingSwitch? BillingSwitch { get; set; }

        public Task<AiBillingSwitch?> FindAsync(CancellationToken ct) =>
            Task.FromResult(BillingSwitch);

        public void Add(AiBillingSwitch aiBillingSwitch) => BillingSwitch = aiBillingSwitch;

        public List<Guid> HoldCalls { get; } = [];
        public List<Guid> CaptureCalls { get; } = [];
        public List<Guid> ReleaseCalls { get; } = [];
        public long WalletBalance { get; set; }
        public long WalletHeld { get; set; }
        public bool FailRag { get; set; }
        public RagQueryRequest? LastRagRequest { get; private set; }
        public RagQueryResponse NextRagResponse { get; set; } =
            new(
                "Default",
                ChatMessageScopeResult.InScope,
                ChatMessageAnswerStatus.Answered,
                Jan1,
                Dec31,
                []
            );
        public bool Saved { get; private set; }

        public Conversation AddConversation(Guid owner, string title)
        {
            var conversation = Conversation.Create(owner, title, Now);
            Conversations.Add(conversation);
            return conversation;
        }

        Task<Conversation?> IConversationRepository.GetByIdAsync(Guid id, CancellationToken ct) =>
            Task.FromResult(Conversations.SingleOrDefault(c => c.Id == id));

        public Task<IReadOnlyList<Conversation>> GetByUserIdAsync(
            Guid userId,
            CancellationToken ct = default
        ) =>
            Task.FromResult<IReadOnlyList<Conversation>>(
                Conversations.Where(c => c.UserId == userId).ToList()
            );

        public Task AddAsync(Conversation conversation, CancellationToken ct = default)
        {
            Conversations.Add(conversation);
            return Task.CompletedTask;
        }

        public Task<IReadOnlyList<Conversation>> FindAllByUserForUpdateAsync(
            Guid userId,
            CancellationToken ct = default
        ) =>
            Task.FromResult<IReadOnlyList<Conversation>>(
                Conversations.Where(c => c.UserId == userId).ToList()
            );

        // Mirrors the database cascade from conversation to its messages.
        public void Remove(Conversation conversation)
        {
            Conversations.Remove(conversation);
            Messages.RemoveAll(m => m.ConversationId == conversation.Id);
        }

        Task<ChatMessage?> IChatMessageRepository.GetByIdAsync(Guid id, CancellationToken ct) =>
            Task.FromResult(Messages.SingleOrDefault(m => m.Id == id));

        Task<ChatMessage?> IChatMessageRepository.FindForUpdateAsync(
            Guid id,
            CancellationToken ct
        ) => Task.FromResult(Messages.SingleOrDefault(m => m.Id == id));

        public Task<IReadOnlyList<ChatMessage>> GetByConversationIdAsync(
            Guid conversationId,
            CancellationToken ct = default
        ) =>
            Task.FromResult<IReadOnlyList<ChatMessage>>(
                Messages
                    .Where(m => m.ConversationId == conversationId)
                    .OrderBy(m => m.CreatedAt)
                    .ToList()
            );

        public Task<ChatMessage?> GetLatestAnsweredMessageAsync(
            Guid conversationId,
            CancellationToken ct = default
        ) =>
            Task.FromResult(
                Messages
                    .Where(m =>
                        m.ConversationId == conversationId
                        && m.Sender == ChatMessageSender.AI
                        && m.AnswerStatus == ChatMessageAnswerStatus.Answered
                    )
                    .OrderByDescending(m => m.CreatedAt)
                    .FirstOrDefault()
            );

        public Task AddAsync(ChatMessage chatMessage, CancellationToken ct = default)
        {
            Messages.Add(chatMessage);
            return Task.CompletedTask;
        }

        public Task AddAsync(AiUsage usage, CancellationToken ct = default)
        {
            Usages.Add(usage);
            return Task.CompletedTask;
        }

        public Task<IReadOnlyList<AiUsage>> FindByQuestionIdsAsync(
            IReadOnlyCollection<Guid> questionIds,
            CancellationToken ct = default
        ) =>
            Task.FromResult<IReadOnlyList<AiUsage>>(
                Usages
                    .Where(u => u.QuestionId.HasValue && questionIds.Contains(u.QuestionId.Value))
                    .ToList()
            );

        public Task<IReadOnlyList<AiUsage>> FindByConversationsAsync(
            IReadOnlyCollection<Guid> conversationIds,
            CancellationToken ct = default
        ) =>
            Task.FromResult<IReadOnlyList<AiUsage>>(
                Usages
                    .Where(u =>
                        (
                            u.ConversationId.HasValue
                            && conversationIds.Contains(u.ConversationId.Value)
                        )
                        || Messages.Any(m =>
                            m.Id == u.QuestionId && conversationIds.Contains(m.ConversationId)
                        )
                    )
                    .ToList()
            );

        Task<AiQuota?> IAiQuotaRepository.GetByUserIdAsync(Guid userId, CancellationToken ct) =>
            Task.FromResult(Quotas.GetValueOrDefault(userId));

        Task IAiQuotaRepository.AddAsync(AiQuota aiQuota, CancellationToken ct)
        {
            Quotas[aiQuota.UserId] = aiQuota;
            return Task.CompletedTask;
        }

        public Task<bool> TryReserveOneAsync(
            Guid userId,
            int initialBalance,
            DateTimeOffset now,
            CancellationToken ct = default
        )
        {
            if (!Quotas.TryGetValue(userId, out var quota))
            {
                quota = AiQuota.Create(userId, initialBalance, now);
                Quotas[userId] = quota;
            }
            if (!quota.HasAvailableQuota())
                return Task.FromResult(false);
            quota.Deduct(1, now);
            return Task.FromResult(true);
        }

        public Task RefundOneAsync(Guid userId, DateTimeOffset now, CancellationToken ct = default)
        {
            if (Quotas.TryGetValue(userId, out var quota))
                quota.Refund(1, now);
            return Task.CompletedTask;
        }

        public Task<RagQueryResponse> QueryAsync(
            RagQueryRequest request,
            CancellationToken ct = default
        )
        {
            LastRagRequest = request;
            if (FailRag)
            {
                throw WorkflowErrors.RagQueryFailed();
            }

            return Task.FromResult(NextRagResponse);
        }

        public Task HoldAsync(
            Guid userId,
            Guid aiUsageId,
            long amount,
            string? note,
            CancellationToken ct
        )
        {
            if (WalletBalance < amount)
            {
                throw new AppException(
                    ErrorType.Conflict,
                    "INSUFFICIENT_CREDITS",
                    "The wallet balance is not enough."
                );
            }

            WalletBalance -= amount;
            WalletHeld += amount;
            HoldCalls.Add(aiUsageId);
            return Task.CompletedTask;
        }

        public Task CaptureAsync(
            Guid aiUsageId,
            Guid? documentVersionId,
            string? note,
            CancellationToken ct
        )
        {
            WalletHeld = 0;
            CaptureCalls.Add(aiUsageId);
            return Task.CompletedTask;
        }

        public Task ReleaseAsync(Guid aiUsageId, string? note, CancellationToken ct)
        {
            WalletBalance += WalletHeld;
            WalletHeld = 0;
            ReleaseCalls.Add(aiUsageId);
            return Task.CompletedTask;
        }

        Task<UserTaxProfile?> IUserTaxProfileRepository.GetByUserIdAsync(
            Guid userId,
            CancellationToken ct
        ) => Task.FromResult(TaxProfiles.GetValueOrDefault(userId));

        Task IUserTaxProfileRepository.AddAsync(UserTaxProfile profile, CancellationToken ct)
        {
            TaxProfiles[profile.UserId] = profile;
            return Task.CompletedTask;
        }

        Task IUserTaxProfileRepository.UpdateAsync(UserTaxProfile profile, CancellationToken ct) =>
            ((IUserTaxProfileRepository)this).AddAsync(profile, ct);

        public Task<ITransaction> BeginTransactionAsync(CancellationToken ct) =>
            Task.FromResult<ITransaction>(this);

        public Task SaveChangesAsync(CancellationToken ct)
        {
            Saved = true;
            return Task.CompletedTask;
        }

        public Task CommitAsync(CancellationToken ct) => Task.CompletedTask;

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }
}
