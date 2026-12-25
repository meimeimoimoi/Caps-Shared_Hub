using Caps.Contracts;
using Caps.Notification.Email;
using Caps.Notification.Features.ExpertDecisions;
using MassTransit;
using Microsoft.Extensions.Options;

namespace Caps.Notification.Features.Notifications;

/// <summary>
/// A template version waits for approval: emails the operations inbox (Notifications:DisputeEmail),
/// which the single System Admin reads. No inbox configured, no email.
/// </summary>
// ponytail: no sent marker, so a redelivered event mails the inbox twice; same as the account appeal
public sealed class TemplateSubmittedConsumer(
    IEmailSender sender,
    IOptions<AppLinkOptions> links,
    IConfiguration config
) : IConsumer<TemplateSubmittedEvent>
{
    public async Task Consume(ConsumeContext<TemplateSubmittedEvent> context)
    {
        var m = context.Message;
        if (config["Notifications:DisputeEmail"] is not { Length: > 0 } inbox)
        {
            return;
        }
        var content = ExpertDecisionEmailTemplate.BuildTemplateSubmitted(
            m,
            inbox,
            links.Value.Link("/admin/review-checklists")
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
