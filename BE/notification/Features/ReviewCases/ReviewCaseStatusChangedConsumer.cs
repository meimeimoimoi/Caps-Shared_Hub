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
/// client when money moves or they must act, emails the expert about a fix request or a dispute (one working day
/// to answer), and alerts the operations inbox about a new dispute. Contact details never cross between the parties.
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

    private static (bool Client, bool EmailClient, bool Expert) Audience(string? from, string to) =>
        to switch
        {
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
            // One party contests how the system ended the case: the other hears it, then both the decision
            "OUTCOME_REVIEW_REQUESTED" => from == "DELIVERY_OVERDUE"
                ? (true, true, false)
                : (false, false, true),
            "OUTCOME_REVIEW_DECIDED" => (true, true, true),
            "CLAIM_NEGOTIATING" or "CLAIM_CLOSED" => (true, true, true),
            _ => (false, false, false),
        };

    public async Task Consume(ConsumeContext<ReviewCaseStatusChangedEvent> context)
    {
        var m = context.Message;
        var ct = context.CancellationToken;
        var (client, emailClient, expert) = Audience(m.FromStatus, m.ToStatus);
        if (expert)
        {
            var path = $"/expert/cases/{m.ReviewCaseId}";
            var notification = await NotifyAsync(m, m.ExpertUserId, path, ct);
            // The steps the expert must answer or may contest within one working day, and what a review decided
            if (
                m.ToStatus
                is "AWAITING_FIX"
                    or "DISPUTED"
                    or "DELIVERY_OVERDUE"
                    or "OUTCOME_REVIEW_DECIDED"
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
        // The papers wait for an admin
        if (
            m.ToStatus == "CLAIM_SUBMITTED"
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
        if (
            m.ToStatus == "OUTCOME_REVIEW_REQUESTED"
            && config["Notifications:DisputeEmail"] is { Length: > 0 } reviewInbox
        )
        {
            var content = ExpertDecisionEmailTemplate.BuildOutcomeReviewAlert(
                m,
                reviewInbox,
                links.Value.Link($"/admin/outcome-reviews/{m.ReviewCaseId}")
            );
            await SendAsync(reviewInbox, content, ct);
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
