using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain.Reviews;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace Caps.Expert.Api.Controllers;

/// <summary>Records sensitive review responses without logging their contents.</summary>
[AttributeUsage(AttributeTargets.Method)]
internal sealed class ReviewAccessAuditAttribute : TypeFilterAttribute
{
    public ReviewAccessAuditAttribute(string stage, string disclosure)
        : base(typeof(ReviewAccessAuditFilter))
    {
        Arguments = [stage, disclosure];
    }
}

internal sealed class ReviewAccessAuditFilter(
    string stage,
    string disclosure,
    ICurrentUser currentUser,
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<ReviewAccessAuditFilter> logger
) : IAsyncActionFilter, IAsyncResultFilter
{
    private Guid actor;
    private Guid recordId;
    private Guid? fileId;
    private Guid requestId;
    private bool filePrepared;
    private string? serviceCode;
    private DateTimeOffset? claimedAt;
    private bool? autoAssigned;

    public async Task OnActionExecutionAsync(
        ActionExecutingContext context,
        ActionExecutionDelegate next
    )
    {
        if (!context.ActionArguments.TryGetValue("id", out var value) || value is not Guid id)
        {
            await next();
            return;
        }

        actor = currentUser.RequireUserId();
        recordId = id;
        context.ActionArguments.TryGetValue("evidenceId", out var evidence);
        fileId = evidence as Guid?;
        requestId = Guid.NewGuid();
        var executed = await next();
        if (executed.Exception is { } error)
        {
            var outcome = error switch
            {
                OperationCanceledException => "CANCELLED",
                AppException { Type: not ErrorType.Unavailable } => "DENIED",
                _ => "PREPARATION_FAILED",
            };
            await TryRecordAsync(outcome, (error as AppException)?.Code);
            return;
        }

        if (
            executed.Result is OkObjectResult { Value: ApiResponse<ReviewPreviewResponse> preview }
            && preview.Data?.Groups is null
        )
        {
            return;
        }

        try
        {
            (serviceCode, claimedAt) = executed.Result switch
            {
                ReviewEvidenceResult evidenceResult => (
                    evidenceResult.ServiceCode,
                    evidenceResult.ClaimedAt
                ),
                OkObjectResult
                {
                    Value: ApiResponse<ReviewPreviewResponse> { Data: { } summary }
                } => (summary.AuditServiceCode, null),
                OkObjectResult
                {
                    Value: ApiResponse<ReviewQualificationResponse> { Data: { } qualification }
                } => (qualification.ServiceCode, qualification.Claim.Current?.ClaimedAt),
                OkObjectResult
                {
                    Value: ApiResponse<ReviewApplicationResponse> { Data: { } application }
                } => (null, application.Claim.Current?.ClaimedAt),
                _ => (null, null),
            };
            await RecordAsync("PREPARED", null, context.HttpContext.RequestAborted);
            filePrepared = executed.Result is FileStreamResult;
        }
        catch (Exception exception)
        {
            if (executed.Result is FileStreamResult file)
            {
                await file.FileStream.DisposeAsync();
            }
            if (exception is OperationCanceledException)
            {
                throw;
            }
            logger.LogError(
                "Review access audit write failed for {RequestId} ({FailureType}).",
                requestId,
                exception.GetType().Name
            );
            throw CommonErrors.SessionCheckUnavailable("Sensitive access could not be recorded.");
        }
    }

    public async Task OnResultExecutionAsync(
        ResultExecutingContext context,
        ResultExecutionDelegate next
    )
    {
        var result = await next();
        if (!filePrepared)
        {
            return;
        }

        var outcome =
            context.HttpContext.RequestAborted.IsCancellationRequested || result.Canceled
                ? "SEND_INTERRUPTED"
            : result.Exception is null ? "SERVER_WRITE_COMPLETED"
            : "SEND_FAILED";
        await TryRecordAsync(outcome, null);
    }

    private async Task TryRecordAsync(string outcome, string? reason)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        try
        {
            await RecordAsync(outcome, reason, timeout.Token);
        }
        catch (Exception exception)
        {
            logger.LogError(
                "Review access audit write failed for {RequestId} ({FailureType}).",
                requestId,
                exception.GetType().Name
            );
        }
    }

    private async Task RecordAsync(string outcome, string? reason, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var audit = scope.ServiceProvider.GetRequiredService<IAuditTrail>();
        var unitOfWork = scope.ServiceProvider.GetRequiredService<IUnitOfWork>();
        if (outcome == "PREPARED" && stage == "GATE_2" && claimedAt is { } claimTime)
        {
            var claims = scope.ServiceProvider.GetRequiredService<IReviewClaimEventRepository>();
            var history = await claims.ListAsync(stage, recordId, ct);
            var claim = history.LastOrDefault(entry =>
                entry.CreatedAt == claimTime && entry.HolderUserId == actor
            );
            if (claim is not null)
            {
                autoAssigned = claim.Action == ReviewClaimAction.Assign;
            }
        }
        audit.Record(
            stage == "GATE_1" ? "EXPERT_APPLICATION" : "EXPERT_QUALIFICATION",
            recordId,
            "SENSITIVE_REVIEW_ACCESS",
            actor,
            clock.GetUtcNow(),
            new
            {
                requestId,
                stage,
                disclosure,
                fileId,
                serviceCode,
                claimedAt,
                autoAssigned,
                outcome,
                reason,
            }
        );
        await unitOfWork.SaveChangesAsync(ct);
    }
}

internal sealed class ReviewEvidenceResult(ExpertEvidenceFile file)
    : FileStreamResult(file.Content, file.ContentType)
{
    public string? ServiceCode => file.ReviewServiceCode;
    public DateTimeOffset? ClaimedAt => file.ReviewClaimedAt;
}
