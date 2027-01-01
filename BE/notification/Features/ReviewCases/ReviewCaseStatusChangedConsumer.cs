using System.Text.Json;
using Caps.Contracts;
using Caps.Notification.Data;
using Caps.Notification.Email;
using Caps.Notification.Entities;
using Caps.Notification.Features.ExpertDecisions;
using Caps.Notification.Features.Realtime;
using MassTransit;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Caps.Notification.Features.ReviewCases;

/// <summary>
/// A review case moved on: keeps an in-app notification for each party who should hear about it, emails the
/// client when money moves or they must act, emails the expert about a fix request, a dispute (one working day
/// to answer) or a compensation claim, and alerts the operations inbox about a new dispute. Contact details never
/// cross between the parties.
/// </summary>
public sealed class ReviewCaseStatusChangedConsumer(
    NotificationDbContext db,
    IEmailSender sender,
    IOptions<AppLinkOptions> links,
    IConfiguration config,
    TimeProvider clock,
    NotificationPush push
) : IConsumer<ReviewCaseStatusChangedEvent>
{
    public const string Type = "REVIEW_CASE_STATUS_CHANGED";

    private static (bool Client, bool EmailClient, bool Expert) Audience(
        string? from,
        string to,
        string? note
    ) =>
        to switch
        {
            // An unpaid booking the expert can no longer take (account locked, field taken back); one that simply
            // expired stays silent, the client saw the payment clock run out
            "CANCELLED_UNPAID" when note is "EXPERT_LOCKED" or "EXPERT_FIELD_REVOKED" => (
                true,
                true,
                false
            ),
            "IN_REVIEW" when from == "AWAITING_USER_INFORMATION" => (false, false, true),
            "IN_REVIEW" => (true, false, false),
            "EXPERT_DECLINED" or "EXPERT_TIMEOUT" or "AWAITING_ACCEPTANCE" => (true, true, false),
            // The expert left the fix request unanswered, so the system opened the dispute: both hear it
            "DISPUTED" when from == "AWAITING_FIX" => (true, true, true),
            "COMPLETED" or "DISPUTED" or "AWAITING_FIX" => (false, false, true),
            "AUTO_CONFIRMED" => (true, true, true),
            "DELIVERY_OVERDUE" or "RESOLVED" or "TERMINATED" => (true, true, true),
            // A paid request the client withdrew: the refund is confirmed to them by email (01 Flow 5 Step 8)
            "WITHDRAWN" => (true, true, true),
            // A compensation claim moved on; the case's own status did not change
            "CLAIM_REJECTED" => (true, true, false),
            "CLAIM_ACCEPTED" => (true, false, true),
            "CLAIM_REPLIED" => (true, false, false),
            "CLAIM_NEGOTIATING" or "CLAIM_CLOSED" => (true, true, true),
            // An admin took back the field the case needs: the client may stop it with a full refund
            "EXPERT_FIELD_REVOKED" => (true, true, false),
            _ => (false, false, false),
        };

    public async Task Consume(ConsumeContext<ReviewCaseStatusChangedEvent> context)
    {
        var m = context.Message;
        var ct = context.CancellationToken;
        var (client, emailClient, expert) = Audience(m.FromStatus, m.ToStatus, m.Note);
        if (expert)
        {
            var path = $"/expert/cases/{m.ReviewCaseId}";
            var notification = await NotifyAsync(m, m.ExpertUserId, path, ct);
            // The steps the expert must answer, a case lost for no delivery, and each step of a compensation claim
            if (
                m.ToStatus
                is "AWAITING_FIX"
                    or "DISPUTED"
                    or "DELIVERY_OVERDUE"
                    or "CLAIM_ACCEPTED"
                    or "CLAIM_NEGOTIATING"
                    or "CLAIM_CLOSED"
            )
            {
                await EmailOnceAsync(
                    notification,
                    m.ExpertEmail,
                    email =>
                        ExpertDecisionEmailTemplate.BuildForExpert(
                            m,
                            email,
                            links.Value.Link(path)
                        ),
                    ct
                );
            }
        }
        if (client)
        {
            var path = $"/cases/{m.ReviewCaseId}";
            var notification = await NotifyAsync(m, m.RequesterUserId, path, ct);
            if (emailClient)
            {
                await EmailOnceAsync(
                    notification,
                    m.RequesterEmail,
                    email => ExpertDecisionEmailTemplate.Build(m, email, links.Value.Link(path)),
                    ct
                );
            }
        }
        if (
            m.ToStatus == "DISPUTED"
            && config["Notifications:DisputeEmail"] is { Length: > 0 } inbox
        )
        {
            // no sent marker for this copy, so a redelivered event mails the inbox twice
            var content = ExpertDecisionEmailTemplate.BuildDisputeAlert(
                m,
                inbox,
                links.Value.Link($"/admin/disputes/{m.ReviewCaseId}")
            );
            await SendAsync(inbox, content, ct);
        }
        // The papers wait for an admin, were not checked in time, or the 30 days to agree ended
        if (
            m.ToStatus is "CLAIM_SUBMITTED" or "CLAIM_CHECK_DUE" or "CLAIM_NEGOTIATION_ENDED"
            && config["Notifications:DisputeEmail"] is { Length: > 0 } claimInbox
        )
        {
            var content = ExpertDecisionEmailTemplate.BuildClaimAlert(
                m,
                claimInbox,
                links.Value.Link($"/admin/claims/{m.ReviewCaseId}")
            );
            await SendAsync(claimInbox, content, ct);
        }
    }

    // One row per recipient. The row id is derived from the event and the user, so a redelivery finds it
    private async Task<UserNotification> NotifyAsync(
        ReviewCaseStatusChangedEvent m,
        Guid userId,
        string path,
        CancellationToken ct
    )
    {
        var sourceId = SourceId(m.Id, userId);
        var stored = await db.Notifications.FirstOrDefaultAsync(
            x => x.SourceEventId == sourceId,
            ct
        );
        if (stored != null)
        {
            return stored;
        }
        var data = JsonSerializer.Serialize(
            new
            {
                reviewCaseId = m.ReviewCaseId,
                fromStatus = m.FromStatus,
                toStatus = m.ToStatus,
                note = m.Note,
                link = path,
            }
        );
        var notification = UserNotification.Create(userId, sourceId, Type, data, m.OccurredAt);
        db.Notifications.Add(notification);
        await db.SaveChangesAsync(ct);
        await push.CreatedAsync(notification, ct);
        return notification;
    }

    // Cases booked before the email was kept have none: in-app only
    private async Task EmailOnceAsync(
        UserNotification notification,
        string? email,
        Func<string, ExpertDecisionEmailTemplate.Content> build,
        CancellationToken ct
    )
    {
        if (email is null || notification.EmailSentAt != null)
        {
            return;
        }
        await SendAsync(email, build(email), ct);
        notification.MarkEmailSent(clock.GetUtcNow());
        await db.SaveChangesAsync(ct);
    }

    internal static Guid SourceId(Guid eventId, Guid userId)
    {
        var bytes = eventId.ToByteArray();
        var user = userId.ToByteArray();
        for (var i = 0; i < bytes.Length; i++)
        {
            bytes[i] ^= user[i];
        }
        return new Guid(bytes);
    }

    private Task SendAsync(
        string to,
        ExpertDecisionEmailTemplate.Content content,
        CancellationToken ct
    ) =>
        sender.SendAsync(
            new EmailMessage(to, content.Subject, content.Text, content.Html, [EmailAssets.Logo]),
            ct
        );
}
