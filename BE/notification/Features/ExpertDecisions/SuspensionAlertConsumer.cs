using Caps.Contracts;
using Caps.Notification.Email;
using MassTransit;
using Microsoft.Extensions.Options;

namespace Caps.Notification.Features.ExpertDecisions;

/// <summary>
/// A service was suspended (9 violation points, or by an admin): emails the operations inbox
/// (Notifications:DisputeEmail) so a System Admin knows and later decides whether to reinstate. No inbox
/// configured, no email.
/// </summary>
// ponytail: no sent marker, so a redelivered event mails the inbox twice; store one if that becomes noise
public sealed class SuspensionAlertConsumer(
    IEmailSender sender,
    IOptions<AppLinkOptions> links,
    IConfiguration config
) : IConsumer<ExpertServiceAccessChangedEvent>
{
    public async Task Consume(ConsumeContext<ExpertServiceAccessChangedEvent> context)
    {
        var m = context.Message;
        if (
            m.Change != "SUSPENDED"
            || config["Notifications:DisputeEmail"] is not { Length: > 0 } inbox
        )
        {
            return;
        }
        var content = ExpertDecisionEmailTemplate.BuildSuspensionAlert(
            m,
            inbox,
            links.Value.Link("/admin/experts")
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
