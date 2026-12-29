using Caps.Common.Domain;
using Caps.Contracts;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>File processing receipts for the workflow outbox.</summary>
public sealed class FileActivity(
    WorkflowDbContext db,
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<FileActivity> logger
) : IFileActivity
{
    public void Stored(Guid actor, Guid entityId, Guid versionId, bool isCase, bool scanned) =>
        ActivityAudit.Queue(
            db,
            [
                ActivityAudit.Event(
                    UuidV7.NewGuid(),
                    isCase ? "REVIEW_CASE" : "DOCUMENT",
                    entityId,
                    "FILE_STORAGE_CHECK",
                    actor,
                    clock.GetUtcNow(),
                    new
                    {
                        versionId,
                        scanResult = scanned ? "PASSED" : "NOT_SCANNED",
                        result = "STORED",
                    }
                ),
            ]
        );

    public Task RefusedAsync(
        Guid actor,
        Guid entityId,
        Guid versionId,
        bool isCase,
        string errorCode
    )
    {
        var reason = errorCode switch
        {
            "FILE_SCAN_REJECTED"
            or "FILE_SCAN_UNAVAILABLE"
            or "FILE_SCAN_NOT_READY"
            or "FILE_SCAN_LIMIT" => errorCode,
            _ => "UPLOAD_REFUSED",
        };
        return IndependentAsync(
            ActivityAudit.Event(
                UuidV7.NewGuid(),
                isCase ? "REVIEW_CASE" : "DOCUMENT",
                entityId,
                "FILE_STORAGE_REFUSED",
                actor,
                clock.GetUtcNow(),
                new
                {
                    versionId,
                    reasonCode = reason,
                    result = "REFUSED",
                }
            )
        );
    }

    public Task DeliveryAsync(VersionDelivery delivery, string outcome) =>
        IndependentAsync(
            ActivityAudit.Event(
                UuidV7.NewGuid(),
                delivery.CaseId.HasValue ? "REVIEW_CASE" : "DOCUMENT",
                delivery.CaseId ?? delivery.DocumentId,
                "DOCUMENT_VERSION_TRANSFER",
                delivery.Actor,
                clock.GetUtcNow(),
                new
                {
                    versionId = delivery.VersionId,
                    version = delivery.Version,
                    result = outcome is "SERVER_WRITE_COMPLETED" or "SEND_INTERRUPTED" or "DENIED"
                        ? outcome
                        : "SEND_FAILED",
                }
            )
        );

    private async Task IndependentAsync(AuditRecordedEvent message)
    {
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var isolated = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            ActivityAudit.Queue(isolated, [message]);
            await isolated.SaveChangesAsync(timeout.Token);
        }
        catch (Exception error)
        {
            logger.LogError("File activity receipt failed ({Type}).", error.GetType().Name);
        }
    }
}
