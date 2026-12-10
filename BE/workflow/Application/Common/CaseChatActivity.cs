namespace Caps.Workflow.Application.Common;

/// <summary>Ephemeral activity for the existing single-instance chat hub. Multiple tabs count as one participant.</summary>
public sealed class CaseChatActivity(TimeProvider clock)
{
    private readonly object gate = new();
    private readonly Dictionary<string, Entry> connections = [];
    public static readonly TimeSpan TypingLifetime = TimeSpan.FromSeconds(5);

    /// <summary>One authorized connection and its transient typing deadline.</summary>
    public sealed record Entry(Guid CaseId, Guid UserId, Guid PeerId, DateTimeOffset? TypingUntil);

    /// <summary>Aggregated presence and typing activity for one participant in a case.</summary>
    public sealed record Snapshot(
        Guid ReviewCaseId,
        Guid UserId,
        bool Online,
        DateTimeOffset? TypingUntil
    );

    public void Join(string connectionId, Guid caseId, Guid userId, Guid peerId)
    {
        lock (gate)
            connections[connectionId] = new(caseId, userId, peerId, null);
    }

    public Entry? Find(string connectionId)
    {
        lock (gate)
            return connections.GetValueOrDefault(connectionId);
    }

    public Entry? Leave(string connectionId)
    {
        lock (gate)
            return connections.Remove(connectionId, out var entry) ? entry : null;
    }

    public void SetTyping(string connectionId, bool typing)
    {
        lock (gate)
        {
            if (connections.TryGetValue(connectionId, out var entry))
            {
                connections[connectionId] = entry with
                {
                    TypingUntil = typing ? clock.GetUtcNow() + TypingLifetime : null,
                };
            }
        }
    }

    public Snapshot Read(Guid caseId, Guid userId)
    {
        lock (gate)
        {
            var entries = connections
                .Values.Where(x => x.CaseId == caseId && x.UserId == userId)
                .ToArray();
            var until = entries.Max(x => x.TypingUntil);
            return new(
                caseId,
                userId,
                entries.Length > 0,
                until > clock.GetUtcNow() ? until : null
            );
        }
    }
}
