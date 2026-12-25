using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Api.DTOs.Requests;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Disputes;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>
/// System admins decide clients' disputes about deliveries: the open queue, a decision with the client's refund
/// share, and one extension of the decision window by 2 working days.
/// </summary>
[ApiController, RequirePermission(Permission.DisputeResolve), RequireSessionCheck]
[Route("api/v1/admin/review-cases")]
public sealed class AdminDisputesController(ICurrentUser currentUser, DisputeFiles disputeFiles)
    : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Returns the caller's open dispute case IDs for sensitive audit checks.</summary>
    /// <remarks>The scope is evaluated from current assignments on every request.</remarks>
    /// <response code="200">The IDs of open disputes currently assigned to the caller.</response>
    /// <response code="403">The caller lacks a required permission.</response>
    [HttpGet("disputes/audit-scope")]
    [RequirePermission(Permission.SensitiveAuditRead), RequireSessionCheck]
    public async Task<IActionResult> AuditScope(
        [FromServices] IQueryHandler<GetDisputeAuditScopeQuery, Guid[]> handler,
        CancellationToken ct
    )
    {
        var caseIds = await handler.HandleAsync(new(UserId), ct);
        Response.Headers.CacheControl = "private, no-store";
        return Ok(ApiResponse<Guid[]>.Ok(caseIds));
    }

    /// <summary>Returns the open disputes, earliest decision deadline first, or the closed ones.</summary>
    /// <remarks>
    /// closed=true lists the resolved and withdrawn disputes instead, most recently closed first (at most 200),
    /// with their outcome, refund and decision note.
    /// </remarks>
    /// <param name="closed">True for the decided and withdrawn disputes; false (default) for the open queue.</param>
    /// <param name="handler">Query handler listing the disputes.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <response code="200">The disputes (may be empty); open overdue ones are flagged.</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    [RequireSessionCheck]
    [HttpGet("disputes")]
    public async Task<IActionResult> ListOpen(
        [FromQuery] bool closed,
        [FromServices] IQueryHandler<ListOpenDisputesQuery, AdminDisputeResponse[]> handler,
        CancellationToken ct
    )
    {
        var queue = await handler.HandleAsync(new(closed, UserId), ct);
        Response.Headers.CacheControl = "private, no-store";
        return Ok(ApiResponse<AdminDisputeResponse[]>.Ok(queue));
    }

    /// <summary>Returns the clients' and the system's reports about experts: open ones newest first, or the closed ones.</summary>
    /// <param name="closed">True for the closed reports; false (default) for the open queue.</param>
    /// <param name="handler">Query handler listing the reports.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <response code="200">The reports (may be empty, at most 200).</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    [RequireSessionCheck]
    [HttpGet("reports")]
    public async Task<IActionResult> ListReports(
        [FromQuery] bool closed,
        [FromServices] IQueryHandler<ListExpertReportsQuery, ExpertReportResponse[]> handler,
        CancellationToken ct
    )
    {
        var reports = await handler.HandleAsync(new(closed), ct);
        return Ok(ApiResponse<ExpertReportResponse[]>.Ok(reports));
    }

    /// <summary>Closes one report of the case with what staff did.</summary>
    /// <remarks>Holding the payout and locking the account are done on their own pages; this records the outcome.</remarks>
    /// <response code="200">The closed report.</response>
    /// <response code="400">REPORT_REASON_INVALID.</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    /// <response code="404">EXPERT_REPORT_NOT_FOUND.</response>
    /// <response code="409">EXPERT_REPORT_CLOSED.</response>
    [HttpPost("{caseId:guid}/report/close")]
    public async Task<IActionResult> CloseReport(
        Guid caseId,
        CloseExpertReportRequest r,
        [FromServices] ICommandHandler<CloseExpertReportCommand, ExpertReportResponse> handler,
        CancellationToken ct
    )
    {
        var report = await handler.HandleAsync(new(UserId, caseId, r.ReportId, r.Outcome), ct);
        return Ok(ApiResponse<ExpertReportResponse>.Ok(report));
    }

    /// <summary>Closes the running case of a locked expert with a full refund, and its report.</summary>
    /// <remarks>
    /// Only from the report filed when the expert was locked, while nothing is delivered (canRefundCase). The expert
    /// gets no violation points; the refund is still sent by staff.
    /// </remarks>
    /// <response code="200">The closed report.</response>
    /// <response code="400">REPORT_REASON_INVALID.</response>
    /// <response code="403">Missing the DisputeResolve permission, or ADMIN_IS_PARTY.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND or EXPERT_REPORT_NOT_FOUND.</response>
    /// <response code="409">CASE_STATUS_INVALID: the case moved on, or another kind of report.</response>
    /// <response code="503">SERVICE_LINK_UNAVAILABLE or SESSION_CHECK_UNAVAILABLE.</response>
    [HttpPost("{caseId:guid}/report/refund"), RequireSessionCheck]
    public async Task<IActionResult> RefundCaseOfLockedExpert(
        Guid caseId,
        CloseExpertReportRequest r,
        [FromServices]
            ICommandHandler<RefundCaseOfLockedExpertCommand, ExpertReportResponse> handler,
        CancellationToken ct
    )
    {
        var report = await handler.HandleAsync(new(UserId, caseId, r.ReportId, r.Outcome), ct);
        return Ok(ApiResponse<ExpertReportResponse>.Ok(report));
    }

    /// <summary>Decides the dispute and settles the case.</summary>
    /// <remarks>The client gets refundPct of the fee; the rest splits by the platform fee frozen at booking.</remarks>
    /// <response code="200">The dispute, RESOLVED; the case is RESOLVED.</response>
    /// <response code="400">DISPUTE_REFUND_INVALID or TEXT_REQUIRED.</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND or DISPUTE_NOT_FOUND.</response>
    /// <response code="409">CASE_STATUS_INVALID: the dispute is already closed.</response>
    /// <response code="503">SERVICE_LINK_UNAVAILABLE or SESSION_CHECK_UNAVAILABLE.</response>
    [RequireStaffAction(RequireEnabledPolicy = true)]
    [HttpPost("{caseId:guid}/dispute/decision"), RequireSessionCheck]
    public async Task<IActionResult> Resolve(
        Guid caseId,
        ResolveDisputeRequest r,
        [FromServices] ICommandHandler<ResolveDisputeCommand, DisputeResponse> handler,
        CancellationToken ct
    )
    {
        var dispute = await handler.HandleAsync(new(UserId, caseId, r.RefundPct, r.Note), ct);
        return Ok(ApiResponse<DisputeResponse>.Ok(dispute));
    }

    /// <summary>Gives the admin one more decision window of 2 working days, once, with a reason.</summary>
    /// <remarks>
    /// Also allowed after the deadline passed. Who, when and why are stored; the client and the expert are told
    /// in-app with the new deadline. The expert's statement window does not reopen.
    /// </remarks>
    /// <response code="200">The dispute with the later deadline.</response>
    /// <response code="400">DISPUTE_EXTENSION_REASON_REQUIRED (missing or under 10 characters).</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND or DISPUTE_NOT_FOUND.</response>
    /// <response code="409">DISPUTE_ALREADY_EXTENDED or CASE_STATUS_INVALID (closed).</response>
    [HttpPost("{caseId:guid}/dispute/extend")]
    public async Task<IActionResult> Extend(
        Guid caseId,
        [FromBody] ExtendDisputeRequest r,
        [FromServices] ICommandHandler<ExtendDisputeCommand, DisputeResponse> handler,
        CancellationToken ct
    )
    {
        var dispute = await handler.HandleAsync(new(UserId, caseId, r.Reason), ct);
        return Ok(ApiResponse<DisputeResponse>.Ok(dispute));
    }

    /// <summary>Returns the case's evidence: its locked versions, the fix request, every step and who opened which file.</summary>
    /// <response code="200">The evidence; hashMatches is false when stored content no longer matches its hash.</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE: the session could not be checked.</response>
    [HttpGet("{caseId:guid}/evidence"), RequireSessionCheck]
    public async Task<IActionResult> Evidence(
        Guid caseId,
        [FromServices] IQueryHandler<GetCaseEvidenceQuery, CaseEvidenceResponse> handler,
        CancellationToken ct
    )
    {
        var evidence = await handler.HandleAsync(new(null, caseId), ct);
        return Ok(ApiResponse<CaseEvidenceResponse>.Ok(evidence));
    }

    /// <summary>Returns the case's files, to weigh a dispute.</summary>
    /// <response code="200">The files (may be empty).</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    [RequireSessionCheck]
    [HttpGet("{caseId:guid}/attachments")]
    public async Task<IActionResult> ListAttachments(Guid caseId, CancellationToken ct)
    {
        var view = await disputeFiles.ListAsync(caseId, UserId, StaffVerification.Scope(User), ct);
        if (!view.AssignedToMe)
        {
            throw Caps.Workflow.Domain.WorkflowErrors.DisputeFileAccessDenied();
        }
        var files = view
            .Files.Where(x => !x.Source)
            .Select(x => new AttachmentResponse(
                x.FileId.ToString(),
                x.FileId.ToString(),
                "application/octet-stream",
                0,
                "",
                DateTimeOffset.UnixEpoch
            ))
            .ToArray();
        Response.Headers.CacheControl = "private, no-store";
        return Ok(ApiResponse<AttachmentResponse[]>.Ok(files));
    }

    /// <summary>Downloads one of the case's files.</summary>
    /// <response code="200">The file bytes.</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND or ATTACHMENT_NOT_FOUND.</response>
    [RequireSessionCheck]
    [HttpGet("{caseId:guid}/attachments/{attachmentId:guid}/file")]
    public async Task<IActionResult> OpenAttachment(
        Guid caseId,
        Guid attachmentId,
        CancellationToken ct
    )
    {
        var file = await disputeFiles.OpenAsync(
            caseId,
            attachmentId,
            UserId,
            StaffVerification.Scope(User),
            ct
        );
        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = "private, no-store";
        return new DisputeDownloadResult(file) { FileDownloadName = file.FileName };
    }

    /// <summary>Downloads the uploaded file the case reviews.</summary>
    /// <remarks>Client always; expert once the case is paid. Versions built in the app have no file.</remarks>
    /// <response code="200">The file bytes.</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND or ATTACHMENT_NOT_FOUND.</response>
    [RequireSessionCheck]
    [HttpGet("{caseId:guid}/source-file")]
    public async Task<IActionResult> OpenSourceFile(Guid caseId, CancellationToken ct)
    {
        var file = await disputeFiles.OpenAsync(
            caseId,
            null,
            UserId,
            StaffVerification.Scope(User),
            ct
        );
        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = "private, no-store";
        return new DisputeDownloadResult(file) { FileDownloadName = file.FileName };
    }
}
