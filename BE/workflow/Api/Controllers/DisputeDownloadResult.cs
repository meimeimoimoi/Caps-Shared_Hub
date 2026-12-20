using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

internal sealed class DisputeDownloadResult(AttachmentFile file)
    : FileStreamResult(file.Content, file.ContentType)
{
    public override async Task ExecuteResultAsync(ActionContext context)
    {
        var outcome = "SERVER_WRITE_COMPLETED";
        try
        {
            await base.ExecuteResultAsync(context);
        }
        catch
        {
            outcome = "SEND_FAILED";
            throw;
        }
        finally
        {
            if (context.HttpContext.RequestAborted.IsCancellationRequested)
            {
                outcome = "SEND_INTERRUPTED";
            }
            if (file.DisputeDelivery is { } delivery)
            {
                await RecordAsync(context.HttpContext.RequestServices, delivery, outcome);
            }
        }
    }

    private static async Task RecordAsync(
        IServiceProvider services,
        DisputeFileDelivery delivery,
        string outcome
    )
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        try
        {
            await using var scope = services.CreateAsyncScope();
            var repository = scope.ServiceProvider.GetRequiredService<IDisputeFileRepository>();
            var clock = scope.ServiceProvider.GetRequiredService<TimeProvider>();
            var unitOfWork = scope.ServiceProvider.GetRequiredService<IUnitOfWork>();
            repository.RecordAccess(
                delivery.CaseId,
                new(
                    Guid.NewGuid(),
                    delivery.DisputeId,
                    delivery.FileId,
                    delivery.ActorId,
                    delivery.GrantId,
                    outcome,
                    null,
                    clock.GetUtcNow()
                ),
                delivery.PreviewRevision,
                delivery.AccessId
            );
            await unitOfWork.SaveChangesAsync(timeout.Token);
        }
        catch (Exception exception)
        {
            services
                .GetRequiredService<ILogger<DisputeDownloadResult>>()
                .LogError(
                    "Dispute access audit write failed for {AccessId} ({FailureType}).",
                    delivery.AccessId,
                    exception.GetType().Name
                );
        }
    }
}
