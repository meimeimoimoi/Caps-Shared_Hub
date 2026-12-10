using Caps.Workflow.Application.Common;
using Caps.Workflow.Application.Features.CaseChat;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace Caps.Workflow.Api.Realtime;

/// <summary>
/// Messages use REST; presence and typing are transient and restricted to authorized case participants.
/// </summary>
[Authorize]
public sealed class CaseChatHub(GetCaseChatAccessHandler access, CaseChatActivity activity) : Hub
{
    private static string Group(Guid caseId) => $"case-chat:{caseId}";

    /// <summary>Joins an authorized case conversation and returns the other participant's activity.</summary>
    public async Task<CaseChatActivity.Snapshot> JoinCase(Guid caseId)
    {
        if (!Guid.TryParse(Context.UserIdentifier, out var userId))
            throw new HubException("Authentication required.");
        var peerId = await access.HandleAsync(new(userId, caseId), Context.ConnectionAborted);
        await LeaveCase();
        await Groups.AddToGroupAsync(Context.ConnectionId, Group(caseId));
        activity.Join(Context.ConnectionId, caseId, userId, peerId);
        await Publish(caseId, userId);
        return activity.Read(caseId, peerId);
    }

    /// <summary>Leaves without closing the connection used for incoming message notifications.</summary>
    public async Task LeaveCase()
    {
        var entry = activity.Leave(Context.ConnectionId);
        if (entry is null)
            return;
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, Group(entry.CaseId));
        await Publish(entry.CaseId, entry.UserId);
    }

    /// <summary>Relays short-lived typing activity after checking the case remains open.</summary>
    public async Task SetTyping(Guid caseId, bool typing)
    {
        var entry = activity.Find(Context.ConnectionId);
        if (entry is null || entry.CaseId != caseId)
            throw new HubException("Join the conversation first.");
        await access.HandleAsync(new(entry.UserId, caseId), Context.ConnectionAborted);
        activity.SetTyping(Context.ConnectionId, typing);
        await Publish(caseId, entry.UserId);
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        var entry = activity.Leave(Context.ConnectionId);
        if (entry is not null)
            await Publish(entry.CaseId, entry.UserId);
        await base.OnDisconnectedAsync(exception);
    }

    private Task Publish(Guid caseId, Guid userId) =>
        Clients.Group(Group(caseId)).SendAsync("CaseChatActivity", activity.Read(caseId, userId));
}
