using System.Net;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Application.Features.AiChat;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Clients;
using Microsoft.Extensions.Logging.Abstractions;
using static Caps.Workflow.Application.AiChat.DTOs.ChatDtos;

namespace Caps.Workflow.UnitTests;

public sealed class Phase4AiChatTests
{
    private static readonly Guid Owner = Guid.NewGuid();
    private static readonly DateTimeOffset Now = new(2026, 11, 15, 10, 0, 0, TimeSpan.Zero);
    private static readonly DateOnly Jan1 = new(2026, 1, 1);
    private static readonly DateOnly Dec31 = new(2026, 12, 31);

    [Fact]
    public async Task Send_and_stream_forward_suggested_actions_on_ai_message_and_result()
    {
        var actions = new List<SuggestedActionDto>
        {
            new(
                "TRANSFER_TO_DRAFT",
                "Chuyển sang soạn thảo",
                new Dictionary<string, JsonElement>
                {
                    ["period_start"] = JsonSerializer.SerializeToElement("2026-01-01"),
                    ["period_end"] = JsonSerializer.SerializeToElement("2026-12-31"),
                }
            ),
        };
        var store = new Store
        {
            NextRagResponse = new(
                "Thuế suất TNDN là 20% [1].",
                ChatMessageScopeResult.InScope,
                ChatMessageAnswerStatus.Answered,
                Jan1,
                Dec31,
                [],
                actions
            ),
        };
        var conversation = store.AddConversation(Owner, "CIT 2026");

        var nonStream = await SendHandler(store)
            .HandleAsync(new(conversation.Id, Owner, "Thuế suất 2026?", Jan1, Dec31), default);

        Assert.Single(nonStream.AiMessageDto.SuggestedActions!);
        Assert.Single(nonStream.SuggestedActions!);
        Assert.Equal("TRANSFER_TO_DRAFT", nonStream.AiMessageDto.SuggestedActions![0].Type);
        Assert.Equal("TRANSFER_TO_DRAFT", nonStream.SuggestedActions![0].Type);

        var stages = new List<string>();
        store.NextStreamEvents =
        [
            new RagStreamEvent("stage", Stage: "retrieval"),
            new RagStreamEvent("result", Result: store.NextRagResponse),
        ];

        var streamed = await SendHandler(store)
            .HandleAsync(
                new(
                    conversation.Id,
                    Owner,
                    "Thuế suất 2026?",
                    Jan1,
                    Dec31,
                    OnStage: (stage, _) =>
                    {
                        stages.Add(stage);
                        return Task.CompletedTask;
                    }
                ),
                default
            );

        Assert.Equal(["retrieval"], stages);
        Assert.Single(streamed.AiMessageDto.SuggestedActions!);
        Assert.Single(streamed.SuggestedActions!);
        Assert.Equal("TRANSFER_TO_DRAFT", streamed.SuggestedActions![0].Type);
    }

    [Fact]
    public async Task Clarification_limit_sets_contact_expert_suggested_action_instead_of_period_actions()
    {
        var clock = new MutableClock(Now);
        var store = new Store { WalletBalance = 5_000 };
        var conversation = store.AddConversation(Owner, "Tax question");
        var rootQuestion = ChatMessage.CreateUserMessage(
            conversation.Id,
            "Chi phí tài trợ có được trừ không?",
            null,
            null,
            Now.AddMinutes(-5)
        );
        var round2Prompt = ChatMessage.CreateAiMessage(
            conversation.Id,
            "Vui lòng bổ sung chứng từ tài trợ?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            null,
            Now.AddMinutes(-2),
            clarificationRound: 2,
            clarificationDeadline: Now.AddHours(24),
            rootQuestionId: rootQuestion.Id
        );
        store.Messages.AddRange([rootQuestion, round2Prompt]);

        store.NextRagResponse = new(
            "Vẫn thiếu kỳ tính thuế và chứng từ.",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            null,
            null,
            [],
            [
                new SuggestedActionDto("PROVIDE_TAX_PERIOD", "Chọn kỳ tính thuế"),
                new SuggestedActionDto("CONFIGURE_TAX_PROFILE", "Cài đặt hồ sơ thuế mặc định"),
            ]
        );

        var closed = await ClarifyHandler(store, EnabledBillingSettings, clock)
            .HandleAsync(
                new(round2Prompt.Id, Owner, "Không có thêm tài liệu", null, null),
                default
            );

        Assert.Equal(
            ChatMessageAnswerStatus.InsufficientInformation,
            closed.AiMessageDto.AnswerStatus
        );
        var aiAction = Assert.Single(closed.AiMessageDto.SuggestedActions!);
        var resultAction = Assert.Single(closed.SuggestedActions!);
        Assert.Equal("CONTACT_EXPERT", aiAction.Type);
        Assert.Equal("Liên hệ Chuyên gia tư vấn", aiAction.Label);
        Assert.NotNull(aiAction.Metadata);
        Assert.Equal("insufficient_information", aiAction.Metadata["reason"].GetString());
        Assert.Equal("CONTACT_EXPERT", resultAction.Type);

        // Historical messages loaded from DB keep SuggestedActions == null (no DB column added).
        var history = await new GetConversationMessages.GetConversationMessageHandler(
            store,
            store
        ).HandleAsync(new(conversation.Id, Owner), default);
        Assert.All(history, m => Assert.Null(m.SuggestedActions));
    }

    [Fact]
    public async Task Send_and_clarify_forward_valid_attachments_to_rag_client()
    {
        var store = new Store();
        var conversation = store.AddConversation(Owner, "Attachment chat");
        var validBase64 = Convert.ToBase64String("%PDF-1.4\nsample invoice"u8.ToArray());
        var attachment = new ChatAttachmentInputDto("invoice.pdf", "application/pdf", validBase64);

        await SendHandler(store)
            .HandleAsync(
                new(
                    conversation.Id,
                    Owner,
                    "Hóa đơn này có được trừ không?",
                    Jan1,
                    Dec31,
                    Attachments: [attachment]
                ),
                default
            );

        Assert.NotNull(store.LastRagRequest);
        var sentAttachment = Assert.Single(store.LastRagRequest!.Attachments!);
        Assert.Equal("invoice.pdf", sentAttachment.FileName);
        Assert.Equal("application/pdf", sentAttachment.ContentType);
        Assert.Equal(validBase64, sentAttachment.ContentBase64);

        var aiPrompt = ChatMessage.CreateAiMessage(
            conversation.Id,
            "Vui lòng bổ sung chứng từ?",
            ChatMessageScopeResult.InScope,
            ChatMessageAnswerStatus.NeedClarification,
            Jan1,
            Dec31,
            null,
            Now.AddMinutes(1),
            clarificationRound: 1,
            clarificationDeadline: Now.AddHours(24),
            rootQuestionId: store.Messages.First(m => m.Sender == ChatMessageSender.User).Id
        );
        store.Messages.Add(aiPrompt);

        await ClarifyHandler(store)
            .HandleAsync(
                new(
                    aiPrompt.Id,
                    Owner,
                    "Đính kèm bổ sung hợp đồng",
                    Jan1,
                    Dec31,
                    Attachments: [attachment]
                ),
                default
            );

        var clarifyAttachment = Assert.Single(store.LastRagRequest!.Attachments!);
        Assert.Equal("invoice.pdf", clarifyAttachment.FileName);
    }

    [Fact]
    public async Task Send_and_clarify_reject_invalid_attachments_before_credit_reservation()
    {
        var validSmall = Convert.ToBase64String(new byte[128]);
        var over5Mb = Convert.ToBase64String(new byte[(5 * 1024 * 1024) + 1]);
        var fourMb = Convert.ToBase64String(new byte[4 * 1024 * 1024]);

        var invalidBatches = new List<IReadOnlyList<ChatAttachmentInputDto>>
        {
            // > 3 files
            new ChatAttachmentInputDto[]
            {
                new("1.pdf", "application/pdf", validSmall),
                new("2.pdf", "application/pdf", validSmall),
                new("3.pdf", "application/pdf", validSmall),
                new("4.pdf", "application/pdf", validSmall),
            },
            // Blank file name
            new ChatAttachmentInputDto[] { new("   ", "application/pdf", validSmall) },
            // File name > 255 chars
            new ChatAttachmentInputDto[]
            {
                new(new string('x', 256) + ".pdf", "application/pdf", validSmall),
            },
            // Invalid base64
            new ChatAttachmentInputDto[] { new("bad.pdf", "application/pdf", "not!valid!base64") },
            // Empty decoded payload
            new ChatAttachmentInputDto[] { new("empty.pdf", "application/pdf", "") },
            // Single file > 5 MB
            new ChatAttachmentInputDto[] { new("huge.pdf", "application/pdf", over5Mb) },
            // Total > 10 MB (3 x 4 MB = 12 MB)
            new ChatAttachmentInputDto[]
            {
                new("a.pdf", "application/pdf", fourMb),
                new("b.pdf", "application/pdf", fourMb),
                new("c.pdf", "application/pdf", fourMb),
            },
        };

        foreach (var batch in invalidBatches)
        {
            var sendStore = new Store { WalletBalance = 5_000 };
            var conv = sendStore.AddConversation(Owner, "Invalid attachment");

            var sendEx = await Assert.ThrowsAsync<AppException>(() =>
                SendHandler(sendStore, EnabledBillingSettings)
                    .HandleAsync(
                        new(conv.Id, Owner, "Kiểm tra hóa đơn", Jan1, Dec31, Attachments: batch),
                        default
                    )
            );

            Assert.Equal(ErrorType.Validation, sendEx.Type);
            Assert.Equal("WORKFLOW_INVALID_CHAT_ATTACHMENT", sendEx.Code);
            Assert.Empty(sendStore.HoldCalls);
            Assert.Null(sendStore.LastRagRequest);
            Assert.False(sendStore.Saved);

            var clarifyStore = new Store { WalletBalance = 5_000 };
            var clarifyConv = clarifyStore.AddConversation(Owner, "Clarify invalid attachment");
            var userMsg = ChatMessage.CreateUserMessage(
                clarifyConv.Id,
                "Hỏi",
                Jan1,
                Dec31,
                Now.AddMinutes(-2)
            );
            var promptMsg = ChatMessage.CreateAiMessage(
                clarifyConv.Id,
                "Thiếu chứng từ",
                ChatMessageScopeResult.InScope,
                ChatMessageAnswerStatus.NeedClarification,
                Jan1,
                Dec31,
                null,
                Now.AddMinutes(-1),
                clarificationRound: 1,
                clarificationDeadline: Now.AddHours(24),
                rootQuestionId: userMsg.Id
            );
            clarifyStore.Messages.AddRange([userMsg, promptMsg]);

            var clarifyEx = await Assert.ThrowsAsync<AppException>(() =>
                ClarifyHandler(clarifyStore, EnabledBillingSettings)
                    .HandleAsync(
                        new(promptMsg.Id, Owner, "Bổ sung", Jan1, Dec31, Attachments: batch),
                        default
                    )
            );

            Assert.Equal("WORKFLOW_INVALID_CHAT_ATTACHMENT", clarifyEx.Code);
            Assert.Empty(clarifyStore.HoldCalls);
            Assert.Null(clarifyStore.LastRagRequest);
        }
    }

    [Fact]
    public async Task RagQueryClient_serializes_attachments_and_maps_suggested_actions_for_query_and_stream()
    {
        var jsonResponse = """
            {
              "content": "20% [1]",
              "scopeResult": "IN_SCOPE",
              "answerStatus": "ANSWERED",
              "periodStart": "2026-01-01",
              "periodEnd": "2026-12-31",
              "citations": [],
              "suggestedActions": [
                {
                  "type": "TRANSFER_TO_DRAFT",
                  "label": "Chuyển sang soạn thảo",
                  "metadata": { "period_start": "2026-01-01" }
                }
              ]
            }
            """;
        var handler = new CapturingHttpMessageHandler(HttpStatusCode.OK, jsonResponse);
        using var httpClient = new HttpClient(handler)
        {
            BaseAddress = new Uri("http://localhost:5200"),
        };
        var client = new RagQueryClient(httpClient, NullLogger<RagQueryClient>.Instance);

        var request = new RagQueryRequest(
            Guid.NewGuid(),
            "Kiểm tra hóa đơn",
            Clarification: null,
            Jan1,
            Dec31,
            Attachments: [new RagChatAttachment("hoa_don.pdf", "application/pdf", "JVBERi0xLjQ=")]
        );
        var response = await client.QueryAsync(request, default);

        using (var doc = JsonDocument.Parse(handler.LastRequestBody!))
        {
            var attachmentsEl = doc.RootElement.GetProperty("attachments");
            Assert.Equal(JsonValueKind.Array, attachmentsEl.ValueKind);
            Assert.Equal("hoa_don.pdf", attachmentsEl[0].GetProperty("fileName").GetString());
            Assert.Equal(
                "application/pdf",
                attachmentsEl[0].GetProperty("contentType").GetString()
            );
            Assert.Equal("JVBERi0xLjQ=", attachmentsEl[0].GetProperty("contentBase64").GetString());
        }
        Assert.Equal("TRANSFER_TO_DRAFT", Assert.Single(response.SuggestedActions!).Type);

        var sseBody =
            "event: error\n"
            + "data: {\"status\":422,\"message\":\"Synthetic private detail from upstream\"}\n\n"
            + "event: result\n"
            + $"data: {jsonResponse.Replace("\r", "").Replace("\n", "")}\n\n";
        var sseHandler = new CapturingHttpMessageHandler(
            HttpStatusCode.OK,
            sseBody,
            "text/event-stream"
        );
        using var sseHttp = new HttpClient(sseHandler)
        {
            BaseAddress = new Uri("http://localhost:5200"),
        };
        var sseClient = new RagQueryClient(sseHttp, NullLogger<RagQueryClient>.Instance);

        var events = new List<RagStreamEvent>();
        await foreach (var ev in sseClient.QueryStreamAsync(request, default))
        {
            events.Add(ev);
        }

        Assert.Equal(2, events.Count);
        Assert.Equal("error", events[0].EventType);
        Assert.Equal(422, events[0].ErrorStatus);
        Assert.Equal("Tệp đính kèm không hợp lệ.", events[0].ErrorMessage);
        Assert.Equal("TRANSFER_TO_DRAFT", Assert.Single(events[1].Result!.SuggestedActions!).Type);
    }

    [Theory]
    [InlineData(HttpStatusCode.BadRequest)]
    [InlineData(HttpStatusCode.RequestEntityTooLarge)]
    [InlineData(HttpStatusCode.UnprocessableEntity)]
    public async Task RagQueryClient_and_ChatTurnRunner_map_400_413_422_to_InvalidChatAttachment_and_release_credit(
        HttpStatusCode statusCode
    )
    {
        var errorPayload = """{"detail":"Synthetic private detail from upstream"}""";
        var handler = new CapturingHttpMessageHandler(statusCode, errorPayload);
        using var httpClient = new HttpClient(handler)
        {
            BaseAddress = new Uri("http://localhost:5200"),
        };
        var client = new RagQueryClient(httpClient, NullLogger<RagQueryClient>.Instance);
        var req = new RagQueryRequest(Guid.NewGuid(), "Question", null, Jan1, Dec31);

        var queryEx = await Assert.ThrowsAsync<AppException>(() => client.QueryAsync(req, default));
        Assert.Equal("WORKFLOW_INVALID_CHAT_ATTACHMENT", queryEx.Code);
        Assert.Equal("Tệp đính kèm không hợp lệ.", queryEx.Message);

        var streamEx = await Assert.ThrowsAsync<AppException>(async () =>
        {
            await foreach (var _ in client.QueryStreamAsync(req, default)) { }
        });
        Assert.Equal("WORKFLOW_INVALID_CHAT_ATTACHMENT", streamEx.Code);
        Assert.Equal("Tệp đính kèm không hợp lệ.", streamEx.Message);

        // Mid-stream SSE error event with status 400/413/422 must also throw InvalidChatAttachment and release credit.
        var store = new Store
        {
            WalletBalance = 5_000,
            NextStreamEvents =
            [
                new RagStreamEvent("stage", Stage: "query_rewrite"),
                new RagStreamEvent(
                    "error",
                    ErrorMessage: "File vượt quá giới hạn dung lượng.",
                    ErrorStatus: (int)statusCode
                ),
            ],
        };
        var conv = store.AddConversation(Owner, "Stream error");

        var runnerEx = await Assert.ThrowsAsync<AppException>(() =>
            SendHandler(store, EnabledBillingSettings)
                .HandleAsync(
                    new(
                        conv.Id,
                        Owner,
                        "Question",
                        Jan1,
                        Dec31,
                        OnStage: (_, _) => Task.CompletedTask
                    ),
                    default
                )
        );
        Assert.Equal("WORKFLOW_INVALID_CHAT_ATTACHMENT", runnerEx.Code);
        Assert.Equal("File vượt quá giới hạn dung lượng.", runnerEx.Message);
        Assert.Equal(5_000, store.WalletBalance);
        Assert.Single(store.HoldCalls);
        Assert.Single(store.ReleaseCalls);
        Assert.False(store.Saved);
    }

    private sealed class CapturingHttpMessageHandler(
        HttpStatusCode statusCode,
        string responseBody,
        string contentType = "application/json"
    ) : HttpMessageHandler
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

            return new HttpResponseMessage(statusCode)
            {
                Content = new StringContent(responseBody, Encoding.UTF8, contentType),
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

    private sealed class Receipts : IChatActivity
    {
        public int Failures { get; private set; }
        public int CompletedTurns { get; private set; }

        public void Completed(
            Guid userId,
            ChatMessage question,
            ChatMessage answer,
            int attachments
        ) => CompletedTurns++;

        public Task FailedAsync(Guid userId, ChatMessage question, int attachments, bool cancelled)
        {
            Failures++;
            return Task.CompletedTask;
        }

        public Task DraftPreparedAsync(
            Guid userId,
            Guid conversationId,
            Guid messageId,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Failed_stream_has_one_receipt_only_for_an_ordinary_chat(bool temporary)
    {
        var receipts = new Receipts();
        var store = new Store
        {
            NextStreamEvents =
            [
                new RagStreamEvent("stage", Stage: "one"),
                new RagStreamEvent("stage", Stage: "two"),
                new RagStreamEvent("error", ErrorStatus: 503),
            ],
        };
        var chat = store.AddConversation(Owner, "fixture");
        var continuation = temporary
            ? new ChatContinuation(
                new(Owner, Guid.NewGuid(), chat.Id, true),
                Guid.NewGuid(),
                [],
                [],
                []
            )
            : null;
        await Assert.ThrowsAsync<AppException>(() =>
            SendHandler(store, activity: receipts)
                .HandleAsync(
                    new(
                        chat.Id,
                        Owner,
                        "fixture",
                        Jan1,
                        Dec31,
                        OnStage: (_, _) => Task.CompletedTask,
                        Continuation: continuation
                    ),
                    default
                )
        );
        Assert.Equal(temporary ? 0 : 1, receipts.Failures);
        Assert.Equal(0, receipts.CompletedTurns);
        Assert.False(store.Saved);
    }

    private static SendChatMessage.SendChatMessageHandler SendHandler(
        Store store,
        AiBillingSettings? settings = null,
        TimeProvider? clock = null,
        IChatActivity? activity = null
    )
    {
        var billing = settings ?? FreeBillingSettings;
        var time = clock ?? new FixedClock();
        var chargeService = new AiCreditChargeService(store, store, store, store, billing, time);
        return new(store, store, store, chargeService, store, time, store, activity: activity);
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

    private sealed class FixedClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class MutableClock(DateTimeOffset start) : TimeProvider
    {
        public DateTimeOffset Current { get; } = start;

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
        public List<Guid> HoldCalls { get; } = [];
        public List<Guid> CaptureCalls { get; } = [];
        public List<Guid> ReleaseCalls { get; } = [];
        public long WalletBalance { get; set; }
        public long WalletHeld { get; set; }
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
        public IReadOnlyList<RagStreamEvent>? NextStreamEvents { get; set; }
        public bool Saved { get; private set; }

        public Conversation AddConversation(Guid owner, string title)
        {
            var conversation = Conversation.Create(owner, title, Now);
            Conversations.Add(conversation);
            return conversation;
        }

        Task<AiBillingSwitch?> IAiBillingSwitchRepository.FindAsync(CancellationToken ct) =>
            Task.FromResult(BillingSwitch);

        void IAiBillingSwitchRepository.Add(AiBillingSwitch aiBillingSwitch) =>
            BillingSwitch = aiBillingSwitch;

        Task<Conversation?> IConversationRepository.GetByIdAsync(Guid id, CancellationToken ct) =>
            Task.FromResult(Conversations.SingleOrDefault(c => c.Id == id));

        Task<IReadOnlyList<Conversation>> IConversationRepository.GetByUserIdAsync(
            Guid userId,
            CancellationToken ct
        ) =>
            Task.FromResult<IReadOnlyList<Conversation>>(
                Conversations.Where(c => c.UserId == userId).ToList()
            );

        Task IConversationRepository.AddAsync(Conversation conversation, CancellationToken ct)
        {
            Conversations.Add(conversation);
            return Task.CompletedTask;
        }

        Task<IReadOnlyList<Conversation>> IConversationRepository.FindAllByUserForUpdateAsync(
            Guid userId,
            CancellationToken ct
        ) =>
            Task.FromResult<IReadOnlyList<Conversation>>(
                Conversations.Where(c => c.UserId == userId).ToList()
            );

        void IConversationRepository.Remove(Conversation conversation) =>
            Conversations.Remove(conversation);

        Task<ChatMessage?> IChatMessageRepository.GetByIdAsync(Guid id, CancellationToken ct) =>
            Task.FromResult(Messages.SingleOrDefault(m => m.Id == id));

        Task<ChatMessage?> IChatMessageRepository.FindForUpdateAsync(
            Guid id,
            CancellationToken ct
        ) => Task.FromResult(Messages.SingleOrDefault(m => m.Id == id));

        Task<IReadOnlyList<ChatMessage>> IChatMessageRepository.GetByConversationIdAsync(
            Guid conversationId,
            CancellationToken ct
        ) =>
            Task.FromResult<IReadOnlyList<ChatMessage>>(
                Messages
                    .Where(m => m.ConversationId == conversationId)
                    .OrderBy(m => m.CreatedAt)
                    .ToList()
            );

        Task<ChatMessage?> IChatMessageRepository.GetLatestAnsweredMessageAsync(
            Guid conversationId,
            CancellationToken ct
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

        Task IChatMessageRepository.AddAsync(ChatMessage chatMessage, CancellationToken ct)
        {
            Messages.Add(chatMessage);
            return Task.CompletedTask;
        }

        Task IAiUsageRepository.AddAsync(AiUsage usage, CancellationToken ct)
        {
            Usages.Add(usage);
            return Task.CompletedTask;
        }

        Task<IReadOnlyList<AiUsage>> IAiUsageRepository.FindByQuestionIdsAsync(
            IReadOnlyCollection<Guid> questionIds,
            CancellationToken ct
        ) =>
            Task.FromResult<IReadOnlyList<AiUsage>>(
                Usages
                    .Where(u => u.QuestionId.HasValue && questionIds.Contains(u.QuestionId.Value))
                    .ToList()
            );

        Task<IReadOnlyList<AiUsage>> IAiUsageRepository.FindByConversationsAsync(
            IReadOnlyCollection<Guid> conversationIds,
            CancellationToken ct
        ) =>
            Task.FromResult<IReadOnlyList<AiUsage>>(
                Usages
                    .Where(u =>
                        u.ConversationId.HasValue
                        && conversationIds.Contains(u.ConversationId.Value)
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

        Task<bool> IAiQuotaRepository.TryReserveOneAsync(
            Guid userId,
            int initialBalance,
            DateTimeOffset now,
            CancellationToken ct
        )
        {
            if (!Quotas.TryGetValue(userId, out var quota))
            {
                quota = AiQuota.Create(userId, initialBalance, now);
                Quotas[userId] = quota;
            }
            if (!quota.HasAvailableQuota())
            {
                return Task.FromResult(false);
            }
            quota.Deduct(1, now);
            return Task.FromResult(true);
        }

        Task IAiQuotaRepository.RefundOneAsync(
            Guid userId,
            DateTimeOffset now,
            CancellationToken ct
        )
        {
            if (Quotas.TryGetValue(userId, out var quota))
            {
                quota.Refund(1, now);
            }
            return Task.CompletedTask;
        }

        public Task<RagQueryResponse> QueryAsync(
            RagQueryRequest request,
            CancellationToken ct = default
        )
        {
            LastRagRequest = request;
            return Task.FromResult(NextRagResponse);
        }

        public async IAsyncEnumerable<RagStreamEvent> QueryStreamAsync(
            RagQueryRequest request,
            [EnumeratorCancellation] CancellationToken ct = default
        )
        {
            LastRagRequest = request;
            await Task.CompletedTask;
            if (NextStreamEvents is not null)
            {
                foreach (var ev in NextStreamEvents)
                {
                    yield return ev;
                }
                yield break;
            }

            yield return new RagStreamEvent("result", Result: NextRagResponse);
        }

        Task IAiCredits.HoldAsync(
            Guid userId,
            Guid aiUsageId,
            long amount,
            string? note,
            CancellationToken ct
        )
        {
            WalletBalance -= amount;
            WalletHeld += amount;
            HoldCalls.Add(aiUsageId);
            return Task.CompletedTask;
        }

        Task IAiCredits.CaptureAsync(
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

        Task IAiCredits.ReleaseAsync(Guid aiUsageId, string? note, CancellationToken ct)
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
