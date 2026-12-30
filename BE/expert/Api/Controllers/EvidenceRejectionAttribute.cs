using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Expert.Application.Abstractions;
using Microsoft.AspNetCore.Mvc.Filters;

namespace Caps.Expert.Api.Controllers;

/// <summary>Records rejected submissions outside the rolled-back upload scope.</summary>
[AttributeUsage(AttributeTargets.Method)]
internal sealed class EvidenceRejectionAttribute(string gate) : Attribute, IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(
        ActionExecutingContext context,
        ActionExecutionDelegate next
    )
    {
        var result = await next();
        if (result.Exception is not AppException failure)
            return;
        var services = context.HttpContext.RequestServices;
        try
        {
            var actor = services.GetRequiredService<ICurrentUser>().RequireUserId();
            await using var scope = services.CreateAsyncScope();
            var audit = scope.ServiceProvider.GetRequiredService<IAuditTrail>();
            var reason = failure.Code switch
            {
                "FILE_SCAN_REJECTED"
                or "FILE_SCAN_UNAVAILABLE"
                or "FILE_SCAN_NOT_READY"
                or "FILE_SCAN_LIMIT"
                or "IDENTITY_STORAGE_UNAVAILABLE"
                or "EVIDENCE_LOCKED"
                or "IDENTITY_STORE_ONLY" => failure.Code,
                _ => "UPLOAD_REFUSED",
            };
            audit.Record(
                "EXPERT_UPLOAD",
                UuidV7.NewGuid(),
                "EVIDENCE_UPLOAD_REFUSED",
                actor,
                services.GetRequiredService<TimeProvider>().GetUtcNow(),
                new
                {
                    gate,
                    reasonCode = reason,
                    result = "REFUSED",
                }
            );
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            await scope
                .ServiceProvider.GetRequiredService<IUnitOfWork>()
                .SaveChangesAsync(timeout.Token);
        }
        catch (Exception error)
        {
            services
                .GetRequiredService<ILogger<EvidenceRejectionAttribute>>()
                .LogError("Could not record upload rejection ({Type}).", error.GetType().Name);
        }
    }
}
