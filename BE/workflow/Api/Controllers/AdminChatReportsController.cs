using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Api.DTOs.Requests;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.ChatReports;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>
/// System admins check users' reports about wrong AI chat answers: the queue filtered by reason, one report with
/// its conversation snapshot, and the decision with an optional reply.
/// </summary>
// shortcut: reuses DisputeResolve (system admins already hold it); add a dedicated permission if roles split
[ApiController, RequirePermission(Permission.DisputeResolve)]
[Route("api/v1/admin/chat-reports")]
public sealed class AdminChatReportsController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Returns the open reports newest first, or the resolved ones.</summary>
    /// <remarks>reason narrows the list to one reason, e.g. OTHER for the reports with the user's own text.</remarks>
    /// <param name="resolved">True for the resolved reports; false (default) for the open queue.</param>
    /// <param name="reason">Optional reason code to filter by.</param>
    /// <param name="handler">Query handler listing the reports.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <response code="200">The reports (may be empty, at most 200).</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    [HttpGet]
    public async Task<IActionResult> List(
        [FromQuery] bool resolved,
        [FromQuery] string? reason,
        [FromServices] IQueryHandler<ListChatAnswerReportsQuery, ChatAnswerReportSummary[]> handler,
        CancellationToken ct
    )
    {
        var reports = await handler.HandleAsync(new(resolved, reason), ct);
        return Ok(ApiResponse<ChatAnswerReportSummary[]>.Ok(reports));
    }

    /// <summary>Returns one report with the conversation as it was when reported.</summary>
    /// <param name="id">The report id.</param>
    /// <param name="handler">Query handler loading the report.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <response code="200">The report and its snapshot.</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    /// <response code="404">WORKFLOW_CHAT_REPORT_NOT_FOUND.</response>
    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Get(
        Guid id,
        [FromServices] IQueryHandler<GetChatAnswerReportQuery, ChatAnswerReportDetail> handler,
        CancellationToken ct
    )
    {
        var report = await handler.HandleAsync(new(id), ct);
        return Ok(ApiResponse<ChatAnswerReportDetail>.Ok(report));
    }

    /// <summary>Resolves a report as CONFIRMED or NOT_AN_ERROR, with an optional reply to the user.</summary>
    /// <param name="id">The report id.</param>
    /// <param name="r">The decision and optional reply.</param>
    /// <param name="handler">Command handler resolving the report.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <response code="200">The resolved report.</response>
    /// <response code="400">WORKFLOW_CHAT_REPORT_STATUS_INVALID or WORKFLOW_CHAT_REPORT_TEXT_TOO_LONG.</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    /// <response code="404">WORKFLOW_CHAT_REPORT_NOT_FOUND.</response>
    /// <response code="409">WORKFLOW_CHAT_REPORT_ALREADY_RESOLVED.</response>
    [HttpPost("{id:guid}/resolve")]
    public async Task<IActionResult> Resolve(
        Guid id,
        ResolveChatAnswerReportRequest r,
        [FromServices]
            ICommandHandler<ResolveChatAnswerReportCommand, ChatAnswerReportDetail> handler,
        CancellationToken ct
    )
    {
        var report = await handler.HandleAsync(new(UserId, id, r.Status, r.Reply), ct);
        return Ok(ApiResponse<ChatAnswerReportDetail>.Ok(report));
    }
}
