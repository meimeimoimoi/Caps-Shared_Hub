using Caps.Contracts;
using Caps.Notification.Email;
using Caps.Notification.Features.ExpertDecisions;
using MassTransit;
using Microsoft.Extensions.Options;

namespace Caps.Notification.Features.ReviewCases;

/// <summary>
/// A client reported an expert: emails the operations inbox (Notifications:DisputeEmail) so staff review it.
/// No inbox configured, no email; the expert is never told.
/// </summary>
// ponytail: no sent marker, so a redelivered event mails the inbox twice; same as the dispute alert
public sealed class ExpertReportedConsumer(
    IEmailSender sender,
    IOptions<AppLinkOptions> links,
    IConfiguration config
) : IConsumer<ExpertReportedEvent>
{
    public async Task Consume(ConsumeContext<ExpertReportedEvent> context)
    {
        var m = context.Message;
        if (config["Notifications:DisputeEmail"] is not { Length: > 0 } inbox)
        {
            return;
        }
        var content = ExpertDecisionEmailTemplate.BuildExpertReported(
            m,
            inbox,
            links.Value.Link("/admin/disputes?tab=reports")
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
