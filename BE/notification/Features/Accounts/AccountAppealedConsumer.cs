using Caps.Contracts;
using Caps.Notification.Email;
using Caps.Notification.Features.ExpertDecisions;
using MassTransit;
using Microsoft.Extensions.Options;

namespace Caps.Notification.Features.Accounts;

/// <summary>
/// A suspended account's owner sent an explanation: emails the operations inbox (Notifications:DisputeEmail)
/// so a System Admin decides. No inbox configured, no email.
/// </summary>
// ponytail: no sent marker, so a redelivered event mails the inbox twice; same as the dispute alert
public sealed class AccountAppealedConsumer(
    IEmailSender sender,
    IOptions<AppLinkOptions> links,
    IConfiguration config
) : IConsumer<AccountAppealedEvent>
{
    public async Task Consume(ConsumeContext<AccountAppealedEvent> context)
    {
        var m = context.Message;
        if (config["Notifications:DisputeEmail"] is not { Length: > 0 } inbox)
        {
            return;
        }
        var content = ExpertDecisionEmailTemplate.BuildAccountAppealed(
            m,
            inbox,
            links.Value.Link("/admin/users")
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
