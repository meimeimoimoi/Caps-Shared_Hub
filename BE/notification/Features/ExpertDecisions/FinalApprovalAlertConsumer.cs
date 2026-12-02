using Caps.Contracts;
using Caps.Notification.Email;
using MassTransit;
using Microsoft.Extensions.Options;

namespace Caps.Notification.Features.ExpertDecisions;

/// <summary>
/// Gate 2 passed: emails the operations inbox (Notifications:DisputeEmail) so a System Admin gives the final
/// approval in time. The admin bell already counts the queue; this reaches them outside the app. No inbox
/// configured, no email.
/// </summary>
// ponytail: no sent marker, so a redelivered event mails the inbox twice; store one if that becomes noise
public sealed class FinalApprovalAlertConsumer(
    IEmailSender sender,
    IOptions<AppLinkOptions> links,
    IConfiguration config
) : IConsumer<ExpertCompetencyDecidedEvent>
{
    public async Task Consume(ConsumeContext<ExpertCompetencyDecidedEvent> context)
    {
        var m = context.Message;
        if (
            m.Outcome != "PENDING_FINAL_APPROVAL"
            || config["Notifications:DisputeEmail"] is not { Length: > 0 } inbox
        )
        {
            return;
        }
        var content = ExpertDecisionEmailTemplate.BuildFinalApprovalAlert(
            m,
            inbox,
            links.Value.Link($"/admin/experts/approvals/{m.QualificationId}")
        );
        await sender.SendAsync(
            new EmailMessage(
                inbox,
                content.Subject,
                content.Text,
                content.Html,
                [EmailAssets.Logo]
            ),
            context.CancellationToken
        );
    }
}
