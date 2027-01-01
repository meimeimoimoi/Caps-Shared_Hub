using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.ReviewCases;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>Review cases of one account, for the staff who lock accounts.</summary>
[ApiController, Route("api/v1/admin/review-cases"), RequirePermission(Permission.UserManage)]
public sealed class AdminUserCasesController(
    ICurrentUser currentUser,
    ILogger<AdminUserCasesController> logger
) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Counts the user's open review cases, shown before the account is locked.</summary>
    /// <remarks>Open = from booking until the case ends, disputes included. Lock an expert only at 0:
    /// suspend their services first so no new request comes in.</remarks>
    /// <param name="userId">The account about to be locked.</param>
    /// <param name="handler">Query handler counting the cases.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <response code="200">Open cases as the client and as the expert.</response>
    /// <response code="403">Missing the UserManage permission.</response>
    [HttpGet("open-count")]
    public async Task<IActionResult> OpenCount(
        [FromQuery] Guid userId,
        [FromServices] IQueryHandler<CountOpenCasesQuery, OpenCaseCountResponse> handler,
        CancellationToken ct
    )
    {
        var count = await handler.HandleAsync(new(userId), ct);
        return Ok(ApiResponse<OpenCaseCountResponse>.Ok(count));
    }

    /// <summary>Downloads the contract data of an expert whose account is locked, to send it to them.</summary>
    /// <remarks>
    /// Decree 248 art. 18(2)(đ): a suspended seller gets their contract data "by account access or another
    /// method" for 3 years; a locked expert cannot sign in, so support exports it on request. Same file as the
    /// expert's own download, without client identity. Every export is logged with the staff id.
    /// </remarks>
    /// <param name="userId">The expert's account.</param>
    /// <param name="handler">Query handler building the file.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <response code="200">The CSV file (UTF-8 with BOM).</response>
    /// <response code="403">Missing the UserManage permission or staff verification.</response>
    [HttpGet("contract-data"), RequireStaffAction, RequireSessionCheck]
    public async Task<IActionResult> ContractData(
        [FromQuery] Guid userId,
        [FromServices] IQueryHandler<ExportContractDataQuery, ContractDataFile> handler,
        CancellationToken ct
    )
    {
        var file = await handler.HandleAsync(new(userId), ct);
        logger.LogInformation(
            "Staff {StaffId} exported contract data of {ExpertUserId}: {Rows} rows",
            UserId,
            userId,
            file.RecordCount
        );
        Response.Headers.CacheControl = "private, no-store";
        return File(file.Content, "text/csv; charset=utf-8", file.FileName);
    }
}
