using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Expert.Api.DTOs.Requests;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Application.Features.Fields;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Expert.Api.Controllers;

/// <summary>Field requests from approved experts, for the reviewers' queue page.</summary>
[ApiController, RequirePermission(Permission.ExpertReview)]
[Route("api/v1/admin/experts/field-changes")]
public sealed class FieldChangeReviewsController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Lists the field requests waiting for a decision, oldest first.</summary>
    /// <response code="200">The requests (may be empty).</response>
    /// <response code="401">Missing, invalid or revoked access token.</response>
    /// <response code="403">Missing the ExpertReview permission.</response>
    [HttpGet]
    public async Task<IActionResult> List(
        [FromServices]
            IQueryHandler<
            ListPendingFieldChangesQuery,
            IReadOnlyList<PendingFieldChangeResponse>
        > handler,
        CancellationToken ct
    )
    {
        var requests = await handler.HandleAsync(new(), ct);
        return Ok(ApiResponse<IReadOnlyList<PendingFieldChangeResponse>>.Ok(requests));
    }

    /// <summary>Records the results for C1 and C4 and decides the request.</summary>
    /// <remarks>
    /// Any FAIL rejects and starts the waiting time; otherwise any NEED_MORE_INFORMATION goes back to the expert;
    /// all PASS puts the field on the profile at once. There is no final approval step.
    /// </remarks>
    /// <response code="204">The decision was recorded.</response>
    /// <response code="400">FIELD_CHANGE_CRITERIA_INVALID, INVALID_COMPETENCY_RESULT or COMPETENCY_NOTE_REQUIRED.</response>
    /// <response code="403">Missing the ExpertReview permission, or SELF_REVIEW_NOT_ALLOWED.</response>
    /// <response code="404">FIELD_CHANGE_NOT_FOUND.</response>
    /// <response code="409">FIELD_CHANGE_LOCKED (already decided), FIELD_CHANGE_UPDATED (a newer supplement), FIELD_CHANGE_ON_HOLD (expert suspended) or INFORMATION_REQUEST_LIMIT.</response>
    [HttpPost("{id:guid}/decision"), RequireSessionCheck]
    public async Task<IActionResult> Decide(
        Guid id,
        FieldChangeDecisionRequest r,
        [FromServices] ICommandHandler<DecideFieldChangeCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(r.ToCommand(UserId, id), ct);
        return NoContent();
    }

    /// <summary>Downloads one evidence file of a field request.</summary>
    /// <response code="200">The file.</response>
    /// <response code="404">FIELD_CHANGE_NOT_FOUND or FIELD_CHANGE_FILE_NOT_FOUND.</response>
    [HttpGet("{id:guid}/files/{fileId:guid}")]
    public async Task<IActionResult> OpenFile(
        Guid id,
        Guid fileId,
        [FromServices] IQueryHandler<OpenFieldChangeFileQuery, ExpertEvidenceFile> handler,
        CancellationToken ct
    )
    {
        var file = await handler.HandleAsync(new(null, id, fileId), ct);
        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = "private, no-store";
        return File(file.Content, file.ContentType, file.FileName);
    }
}
