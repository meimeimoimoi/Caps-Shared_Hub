using System.Text.Json;
using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Domain.Workspace;
using Microsoft.AspNetCore.DataProtection;
using static Caps.Workflow.Application.AiChat.DTOs.ChatDtos;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>The protection keys, chat turns and attachments live only inside this process.</summary>
public sealed class TemporaryChatStore : ITemporaryChatStore, IDisposable
{
    private sealed record Snapshot(
        Guid Id,
        string Sender,
        string Content,
        DateTimeOffset At,
        string? Status,
        DateOnly? Start,
        DateOnly? End,
        string? Citations,
        Guid? Root,
        int Round,
        DateTimeOffset? Deadline,
        DateTimeOffset? Resolved
    )
    {
        internal static Snapshot From(ChatMessageDto dto, Guid root) =>
            new(
                dto.Id,
                dto.Sender,
                dto.Content,
                dto.CreatedAt,
                dto.AnswerStatus,
                dto.PeriodStart,
                dto.PeriodEnd,
                dto.Citations is null ? null : JsonSerializer.Serialize(dto.Citations),
                root,
                dto.ClarificationRound,
                dto.ClarificationDeadline,
                null
            );

        internal ChatMessage Restore(Guid chat)
        {
            var message = ChatMessage.CreateUserMessage(chat, Content, Start, End, At);
            message.Id = Id;
            message.Sender = Sender;
            message.AnswerStatus = Status;
            message.Citations = Citations;
            message.RootQuestionId = Root;
            message.ClarificationRound = Round;
            message.ClarificationDeadline = Deadline;
            message.ClarificationResolvedAt = Resolved;
            return message;
        }
    }

    private sealed record FileEntry(
        Guid Id,
        byte[] Protected,
        int SizeBytes,
        DateTimeOffset Created,
        DateTimeOffset Used
    );

    private sealed class Session(DateTimeOffset now)
    {
        public DateTimeOffset Last = now;
        public Guid? Operation;
        public List<FileEntry> Files { get; } = [];
        public byte[]? Messages;
    }

    private readonly Dictionary<ChatScope, Session> sessions = [];
    private readonly IDataProtector protector =
        new EphemeralDataProtectionProvider().CreateProtector("Caps.Fix06.Chat");
    private readonly TimeProvider clock;
    private readonly ILocalPrivacyJournal policy;
    private readonly ITimer timer;

    public TemporaryChatStore(TimeProvider clock, ILocalPrivacyJournal policy)
    {
        this.clock = clock;
        this.policy = policy;
        var delay = TimeSpan.FromMinutes(policy.ReadSetting("fileSweep", null));
        timer = clock.CreateTimer(_ => Tick(), null, delay, delay);
    }

    private void Tick()
    {
        lock (sessions)
        {
            try
            {
                Clean();
            }
            catch (Exception e)
                when (e
                        is IOException
                            or InvalidDataException
                            or System.Text.Json.JsonException
                            or UnauthorizedAccessException
                )
            {
                // Reads also call Clean. Keep encrypted context inaccessible until the policy is readable again.
            }
        }
    }

    private DateTimeOffset Expiry(FileEntry file)
    {
        var idle = file.Used.AddMinutes(policy.ReadSetting("idle", file.Created));
        var end = file.Created.AddHours(policy.ReadSetting("absolute", file.Created));
        return end < idle ? end : idle;
    }

    private void Clean()
    {
        var now = clock.GetUtcNow();
        var idle = TimeSpan.FromMinutes(policy.ReadSetting("temporary", null));
        foreach (var (scope, session) in sessions.ToArray())
        {
            session.Files.RemoveAll(f => Expiry(f) <= now);
            if (
                (scope.Temporary && now - session.Last >= idle)
                || (!scope.Temporary && session.Files.Count == 0 && session.Operation is null)
            )
            {
                sessions.Remove(scope);
            }
        }
    }

    private IDataProtector Bind(ChatScope scope) =>
        protector.CreateProtector(
            $"{scope.Owner:N}/{scope.Session:N}/{scope.Conversation:N}/{scope.Temporary}"
        );

    public ChatScope Start(Guid owner, Guid session)
    {
        lock (sessions)
        {
            Clean();
            if (
                owner == Guid.Empty
                || session == Guid.Empty
                || policy.ReadSetting("tempEnabled", null) == 0
                || sessions.Count >= 64
                || sessions.Keys.Count(s => s.Owner == owner && s.Temporary) >= 3
            )
            {
                throw CommonErrors.Forbidden();
            }
            var scope = new ChatScope(owner, session, Guid.NewGuid(), true);
            sessions.Add(scope, new(clock.GetUtcNow()));
            return scope;
        }
    }

    public ChatContinuation Begin(ChatScope scope, IReadOnlyList<Guid> selected)
    {
        lock (sessions)
        {
            Clean();
            if (!sessions.TryGetValue(scope, out var state))
            {
                if (scope.Temporary || selected.Count > 0 || sessions.Count >= 64)
                    throw CommonErrors.NotFound();
                sessions[scope] = state = new(clock.GetUtcNow());
            }
            if (
                state.Operation.HasValue
                || selected.Count > 3
                || selected.Distinct().Count() != selected.Count
            )
            {
                throw CommonErrors.Forbidden();
            }
            var protection = Bind(scope);
            var files = selected
                .Select(id =>
                {
                    var entry =
                        state.Files.SingleOrDefault(f => f.Id == id)
                        ?? throw CommonErrors.NotFound();
                    return JsonSerializer.Deserialize<ChatAttachmentInputDto>(
                            protection.Unprotect(entry.Protected)
                        ) ?? throw CommonErrors.NotFound();
                })
                .ToArray();
            ChatMessage[] history = state.Messages is null
                ? []
                : (
                    JsonSerializer.Deserialize<Snapshot[]>(protection.Unprotect(state.Messages))
                    ?? []
                )
                    .Select(x => x.Restore(scope.Conversation))
                    .ToArray();
            var operation = Guid.NewGuid();
            state.Operation = operation;
            return new(scope, operation, history, files, selected);
        }
    }

    public void Finish(
        ChatContinuation turn,
        SendChatMessageResultDto? result,
        IReadOnlyList<ChatAttachmentInputDto>? uploaded
    )
    {
        lock (sessions)
        {
            if (
                !sessions.TryGetValue(turn.Scope, out var state)
                || state.Operation != turn.Operation
            )
            {
                throw CommonErrors.NotFound();
            }
            try
            {
                Clean();
            }
            finally
            {
                // A policy read failure must not leave the conversation locked after recovery.
                state.Operation = null;
            }
            if (!sessions.ContainsKey(turn.Scope))
                throw CommonErrors.NotFound();
            if (
                result == null
                || result.AiMessageDto.AnswerStatus == ChatMessageAnswerStatus.Rejected
            )
            {
                state.Files.RemoveAll(f => turn.Selected.Contains(f.Id));
                return;
            }
            var now = clock.GetUtcNow();
            var protection = Bind(turn.Scope);
            state.Last = now;
            if (turn.Scope.Temporary)
            {
                var previous = turn.History.Count == 0 ? null : turn.History[^1];
                var root =
                    previous?.ClarificationResolvedAt != null
                        ? previous.RootQuestionId ?? result.UserMessageDto.Id
                        : result.UserMessageDto.Id;
                var messages = turn
                    .History.Select(m => new Snapshot(
                        m.Id,
                        m.Sender,
                        m.Content,
                        m.CreatedAt,
                        m.AnswerStatus,
                        m.PeriodStart,
                        m.PeriodEnd,
                        m.Citations,
                        m.RootQuestionId,
                        m.ClarificationRound,
                        m.ClarificationDeadline,
                        m.ClarificationResolvedAt
                    ))
                    .Append(Snapshot.From(result.UserMessageDto, root))
                    .Append(Snapshot.From(result.AiMessageDto, root))
                    .TakeLast(80)
                    .ToArray();
                state.Messages = protection.Protect(JsonSerializer.SerializeToUtf8Bytes(messages));
            }
            if (result.AiMessageDto.AnswerStatus != ChatMessageAnswerStatus.Answered)
                return;
            foreach (var id in turn.Selected)
            {
                var index = state.Files.FindIndex(f => f.Id == id);
                if (index >= 0)
                    state.Files[index] = state.Files[index] with { Used = now };
            }
            foreach (var file in uploaded ?? [])
            {
                var bytes = protection.Protect(JsonSerializer.SerializeToUtf8Bytes(file));
                var reclaimable = state.Files.Count >= 6 ? state.Files[0].Protected.Length : 0;
                if (
                    sessions.Values.Sum(s => s.Files.Sum(f => (long)f.Protected.Length))
                        + bytes.Length
                        - reclaimable
                    <= 96L * 1024 * 1024
                )
                {
                    // The turn handler has already validated the payload. Count decoded bytes without retaining a plaintext copy.
                    var length =
                        file.ContentBase64.Count(c => !char.IsWhiteSpace(c) && c != '=') * 6 / 8;
                    if (state.Files.Count >= 6)
                        state.Files.RemoveAt(0);
                    state.Files.Add(new(Guid.NewGuid(), bytes, length, now, now));
                }
            }
        }
    }

    public ChatFileRef[] Files(ChatScope scope)
    {
        lock (sessions)
        {
            Clean();
            if (!sessions.TryGetValue(scope, out var state))
            {
                if (scope.Temporary)
                {
                    throw CommonErrors.NotFound();
                }
                return [];
            }
            var protection = Bind(scope);
            return state
                .Files.Select(f => new ChatFileRef(
                    f.Id,
                    JsonSerializer
                        .Deserialize<ChatAttachmentInputDto>(protection.Unprotect(f.Protected))!
                        .FileName,
                    Expiry(f),
                    f.SizeBytes
                ))
                .ToArray();
        }
    }

    public void Forget(ChatScope scope, Guid? file)
    {
        lock (sessions)
        {
            if (file is null)
                sessions.Remove(scope);
            else if (sessions.TryGetValue(scope, out var state))
                state.Files.RemoveAll(f => f.Id == file);
        }
    }

    public void Clear(Guid owner, Guid? chat, Guid? session)
    {
        lock (sessions)
        {
            foreach (
                var scope in sessions
                    .Keys.Where(s =>
                        s.Owner == owner
                        && (chat == null || s.Conversation == chat)
                        && (session == null || s.Session == session)
                    )
                    .ToArray()
            )
            {
                sessions.Remove(scope);
            }
        }
    }

    public void Dispose() => timer.Dispose();
}
