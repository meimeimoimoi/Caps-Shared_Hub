using Caps.Auth.Api.DTOs.Requests;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Features.Passwords;
using Caps.Common.Application;
using Caps.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Auth.Api.Controllers;

/// <summary>Disposable account lifecycle rehearsal with an authenticated intake and private tracking.</summary>
[
    ApiController,
    Route("api/v1/auth/local-closure"),
    ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)
]
public sealed class LocalClosureController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Confirms a synthetic account closure and revokes its sessions.</summary>
    [HttpPost, Authorize(Policy = "AuthSession"), RequireSessionCheck]
    public async Task<IActionResult> RequestClosure(
        LocalClosureRequest request,
        [FromServices] ICommandHandler<RequestLocalClosureCommand, ClosureProgress> handler,
        CancellationToken ct
    )
    {
        var progress = await handler.HandleAsync(
            new(UserId, request.CurrentPassword, request.TrackingKey, request.Confirm),
            ct
        );
        return Accepted(new { Data = progress });
    }

    /// <summary>Checks a private tracking code supplied in the body after sign-out.</summary>
    [HttpPost("track"), AllowAnonymous]
    public async Task<IActionResult> Track(
        TrackLocalClosureQuery query,
        [FromServices] IQueryHandler<TrackLocalClosureQuery, ClosureProgress> handler,
        CancellationToken ct
    )
    {
        var progress = await handler.HandleAsync(query, ct);
        return Ok(new { Data = progress });
    }

    /// <summary>Lists pending work for a delegated operator or reviewer of the isolated fixture.</summary>
    /// <remarks>The journal limits it to the configured operators and reviewers.</remarks>
    [HttpGet("work"), Authorize, RequireSessionCheck]
    public async Task<IActionResult> Work(
        [FromServices] ICommandHandler<ReviewLocalClosureCommand, ClosureWork?> handler,
        CancellationToken ct
    )
    {
        var work = await handler.HandleAsync(new(UserId), ct);
        return Ok(new { Data = work });
    }

    /// <summary>A System Admin proposes a documented extension or an external verification.</summary>
    [
        HttpPost("work"),
        RequirePermission(Permission.UserManage),
        RequireSessionCheck,
        RequireStaffAction
    ]
    public Task<IActionResult> Decide(
        ClosureDecisionRequest input,
        [FromServices] ICommandHandler<ReviewLocalClosureCommand, ClosureWork?> handler,
        CancellationToken ct
    ) => Submit(input with { Approve = null }, handler, ct);

    /// <summary>An assigned Author/Reviewer approves or rejects a proposal with a fresh passkey.</summary>
    /// <response code="400">The decision is missing.</response>
    /// <response code="503">Passkey verification is off or unavailable.</response>
    [
        HttpPost("work/review"),
        RequirePermission(Permission.AccountClosureApprove),
        RequireSessionCheck,
        RequireStaffAction(RequireEnabledPolicy = true)
    ]
    public async Task<IActionResult> Review(
        ClosureDecisionRequest input,
        [FromServices] ICommandHandler<ReviewLocalClosureCommand, ClosureWork?> handler,
        CancellationToken ct
    )
    {
        if (input.Approve is null)
            return BadRequest();
        var result = await Submit(input, handler, ct);
        return result;
    }

    private async Task<IActionResult> Submit(
        ClosureDecisionRequest input,
        ICommandHandler<ReviewLocalClosureCommand, ClosureWork?> handler,
        CancellationToken ct
    )
    {
        var action = new ClosureReview(
            input.Id,
            input.Service,
            input.Evidence,
            input.Reason,
            input.Days,
            UserId,
            default
        );
        var work = await handler.HandleAsync(new(UserId, input.Ticket, action, input.Approve), ct);
        return Ok(new { Data = work });
    }
}
