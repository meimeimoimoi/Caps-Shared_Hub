using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

internal sealed class DocumentDownloadResult(AttachmentFile file)
    : FileStreamResult(file.Content, file.ContentType)
{
    public override async Task ExecuteResultAsync(ActionContext context)
    {
        var outcome = "SEND_FAILED";
        try
        {
            await base.ExecuteResultAsync(context);
            outcome = "SERVER_WRITE_COMPLETED";
        }
        finally
        {
            if (file.VersionDelivery is { } receipt)
            {
                var http = context.HttpContext;
                var audit = http.RequestServices.GetRequiredService<IFileActivity>();
                await audit.DeliveryAsync(
                    receipt,
                    http.RequestAborted.IsCancellationRequested ? "SEND_INTERRUPTED" : outcome
                );
            }
        }
    }
}
