using System.ComponentModel.DataAnnotations;
using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Application.Features.Fields;
using Caps.Expert.Domain.Applications;
using Caps.Expert.Domain.Profiles;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Expert.Api.Controllers;

/// <summary>The signed-in expert's fields: removed at once, added or replaced after a short review.</summary>
[ApiController, Authorize(Policy = "AuthSession"), Route("api/v1/experts/me/fields")]
public sealed class MyFieldsController(ICurrentUser currentUser) : ControllerBase
{
    private Applicant Applicant => Applicant.From(currentUser);

    // All files at their largest plus the form fields
    private const long UploadLimit =
        (FieldChangeRules.MaxFiles * ApplicationRules.MaxFileBytes) + (64 * 1024);

    /// <summary>Gets the fields, the locked ones and every request to change them, newest first.</summary>
    /// <response code="200">The fields and requests.</response>
    /// <response code="404">EXPERT_NOT_FOUND: no draft has been saved yet.</response>
    [HttpGet]
    public async Task<IActionResult> Get(
        [FromServices] IQueryHandler<GetMyFieldsQuery, MyFieldsResponse> handler,
        CancellationToken ct
    )
    {
        var fields = await handler.HandleAsync(new(Applicant.UserId), ct);
        return Ok(ApiResponse<MyFieldsResponse>.Ok(fields));
    }

    /// <summary>Takes one field off the profile at once, without a review.</summary>
    /// <remarks>Getting the field back needs a new request.</remarks>
    /// <response code="200">The fields after the removal.</response>
    /// <response code="400">INVALID_FIELD: the field is not on the profile.</response>
    /// <response code="403">EMAIL_NOT_VERIFIED.</response>
    /// <response code="404">EXPERT_NOT_FOUND.</response>
    /// <response code="409">FIELD_CHANGE_NOT_ALLOWED, FIELD_LAST, FIELD_IN_USE or FIELD_CHANGE_PENDING.</response>
    [HttpDelete("{field}")]
    public async Task<IActionResult> Remove(
        string field,
        [FromServices] ICommandHandler<RemoveFieldCommand> remove,
        [FromServices] IQueryHandler<GetMyFieldsQuery, MyFieldsResponse> get,
        CancellationToken ct
    )
    {
        await remove.HandleAsync(new(Applicant, field), ct);
        var fields = await get.HandleAsync(new(Applicant.UserId), ct);
        return Ok(ApiResponse<MyFieldsResponse>.Ok(fields));
    }

    /// <summary>Asks to add a field, or to swap one field for another.</summary>
    /// <remarks>
    /// multipart/form-data: field and explanation (required), replaces (the field given up, empty when adding)
    /// and 1 to 5 files (PDF, JPEG or PNG, 10 MB each). The profile changes only when a reviewer approves.
    /// </remarks>
    /// <response code="200">The fields and requests after the new request.</response>
    /// <response code="400">INVALID_FIELD, FIELD_CHANGE_EXPLANATION_REQUIRED, EVIDENCE_REQUIRED, FIELD_CHANGE_FILE_LIMIT, EVIDENCE_TOO_LARGE or EVIDENCE_INVALID_TYPE.</response>
    /// <response code="403">EMAIL_NOT_VERIFIED.</response>
    /// <response code="404">EXPERT_NOT_FOUND.</response>
    /// <response code="409">FIELD_CHANGE_NOT_ALLOWED, FIELD_ALREADY_HELD, FIELD_CHANGE_PENDING, FIELD_LIMIT, FIELD_IN_USE, REAPPLY_TOO_EARLY or NEW_EVIDENCE_REQUIRED.</response>
    [HttpPost("requests")]
    [RequestSizeLimit(UploadLimit), RequestFormLimits(MultipartBodyLengthLimit = UploadLimit)]
    public async Task<IActionResult> RequestChange(
        [FromForm] string? field,
        [FromForm] string? replaces,
        [FromForm, MaxLength(4000)] string? explanation,
        [FromForm] List<IFormFile>? files,
        [FromServices] ICommandHandler<RequestFieldChangeCommand> request,
        [FromServices] IQueryHandler<GetMyFieldsQuery, MyFieldsResponse> get,
        CancellationToken ct
    )
    {
        var uploads = await ReadAsync(files, ct);
        await request.HandleAsync(new(Applicant, field, replaces, explanation, uploads), ct);
        var fields = await get.HandleAsync(new(Applicant.UserId), ct);
        return Ok(ApiResponse<MyFieldsResponse>.Ok(fields));
    }

    /// <summary>Sends what the reviewer asked for and puts the request back in the queue.</summary>
    /// <remarks>multipart/form-data: note, files (up to 5) or both.</remarks>
    /// <response code="200">The fields and requests after the supplement.</response>
    /// <response code="400">SUPPLEMENT_EMPTY, FIELD_CHANGE_FILE_LIMIT, EVIDENCE_TOO_LARGE or EVIDENCE_INVALID_TYPE.</response>
    /// <response code="404">FIELD_CHANGE_NOT_FOUND.</response>
    /// <response code="409">FIELD_CHANGE_LOCKED: nothing was asked for; NEW_EVIDENCE_REQUIRED: only files already sent.</response>
    [HttpPost("requests/{id:guid}/supplement")]
    [RequestSizeLimit(UploadLimit), RequestFormLimits(MultipartBodyLengthLimit = UploadLimit)]
    public async Task<IActionResult> Supplement(
        Guid id,
        [FromForm, MaxLength(4000)] string? note,
        [FromForm] List<IFormFile>? files,
        [FromServices] ICommandHandler<SupplementFieldChangeCommand> supplement,
        [FromServices] IQueryHandler<GetMyFieldsQuery, MyFieldsResponse> get,
        CancellationToken ct
    )
    {
        var uploads = await ReadAsync(files, ct);
        await supplement.HandleAsync(new(Applicant, id, note, uploads), ct);
        var fields = await get.HandleAsync(new(Applicant.UserId), ct);
        return Ok(ApiResponse<MyFieldsResponse>.Ok(fields));
    }

    /// <summary>Drops an open request; the expert may ask again at any time, with the information rounds already used.</summary>
    /// <response code="200">The fields and requests after the cancellation.</response>
    /// <response code="404">FIELD_CHANGE_NOT_FOUND.</response>
    /// <response code="409">FIELD_CHANGE_LOCKED: the request is already closed.</response>
    [HttpPost("requests/{id:guid}/cancel")]
    public async Task<IActionResult> Cancel(
        Guid id,
        [FromServices] ICommandHandler<CancelFieldChangeCommand> cancel,
        [FromServices] IQueryHandler<GetMyFieldsQuery, MyFieldsResponse> get,
        CancellationToken ct
    )
    {
        await cancel.HandleAsync(new(Applicant, id), ct);
        var fields = await get.HandleAsync(new(Applicant.UserId), ct);
        return Ok(ApiResponse<MyFieldsResponse>.Ok(fields));
    }

    /// <summary>Downloads one evidence file the expert sent with a field request.</summary>
    /// <response code="200">The file.</response>
    /// <response code="404">FIELD_CHANGE_NOT_FOUND or FIELD_CHANGE_FILE_NOT_FOUND.</response>
    [HttpGet("requests/{id:guid}/files/{fileId:guid}")]
    public async Task<IActionResult> OpenFile(
        Guid id,
        Guid fileId,
        [FromServices] IQueryHandler<OpenFieldChangeFileQuery, ExpertEvidenceFile> handler,
        CancellationToken ct
    )
    {
        var file = await handler.HandleAsync(new(Applicant.UserId, id, fileId), ct);
        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = "private, no-store";
        return File(file.Content, file.ContentType, file.FileName);
    }

    private static async Task<List<(string FileName, byte[] Content)>> ReadAsync(
        List<IFormFile>? files,
        CancellationToken ct
    )
    {
        var uploads = new List<(string FileName, byte[] Content)>();
        foreach (var file in files ?? [])
        {
            await using var buffer = new MemoryStream();
            await file.CopyToAsync(buffer, ct);
            uploads.Add((file.FileName, buffer.ToArray()));
        }
        return uploads;
    }
}
