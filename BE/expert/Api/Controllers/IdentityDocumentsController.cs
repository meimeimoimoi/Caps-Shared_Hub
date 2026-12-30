using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Application.Features.Identity;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Applications;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Expert.Api.Controllers;

/// <summary>
/// EV-01 identity images of the signed-in user's application: CCCD front and back or the passport information
/// page, and a residence paper only when the reviewer asked for EV-01. Stored in the separate identity store,
/// never as ordinary evidence, never read by AI.
/// </summary>
[ApiController, Authorize(Policy = "AuthSession"), RequireSessionCheck]
[Route("api/v1/experts/me/application/identity-documents/{kind}")]
public sealed class IdentityDocumentsController(ICurrentUser currentUser) : ControllerBase
{
    private const long UploadLimit = IdentityDocument.MaxBytes + (64 * 1024);

    private static string DocumentKind(string kind) =>
        kind switch
        {
            "id-card-front" => IdentityDocument.Front,
            "id-card-back" => IdentityDocument.Back,
            "passport" => IdentityDocument.Passport,
            "residence" => IdentityDocument.Residence,
            _ => throw ExpertErrors.IdentityKindInvalid(),
        };

    private Applicant Applicant => Applicant.From(currentUser);
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Uploads one image (multipart field <c>file</c>); a newer image of the same kind replaces the older.</summary>
    /// <remarks>
    /// Kinds: id-card-front, id-card-back, passport, or residence while EV-01 is asked for. PNG or JPG up to 5 MB.
    /// The original file name is not kept. An image not submitted within 24 hours of upload is erased.
    /// </remarks>
    /// <response code="200">The application with its identity images.</response>
    /// <response code="400">EVIDENCE_REQUIRED, IDENTITY_KIND_INVALID, IDENTITY_INVALID_TYPE, IDENTITY_TOO_LARGE, RESIDENCE_NOT_REQUESTED or EVIDENCE_GROUP_NOT_REQUESTED.</response>
    /// <response code="403">EMAIL_NOT_VERIFIED.</response>
    /// <response code="409">APPLICATION_LOCKED.</response>
    /// <response code="503">IDENTITY_STORAGE_UNAVAILABLE: no file scanner, so nothing is stored.</response>
    [HttpPost]
    [EvidenceRejection("GATE_1")]
    [RequestSizeLimit(UploadLimit), RequestFormLimits(MultipartBodyLengthLimit = UploadLimit)]
    public async Task<IActionResult> Upload(
        string kind,
        IFormFile? file,
        [FromServices]
            ICommandHandler<UploadIdentityDocumentCommand, ExpertApplicationResponse> handler,
        CancellationToken ct
    )
    {
        await using var buffer = new MemoryStream();
        if (file != null)
            await file.CopyToAsync(buffer, ct);
        var application = await handler.HandleAsync(
            new(Applicant, DocumentKind(kind), buffer.ToArray()),
            ct
        );
        return Ok(ApiResponse<ExpertApplicationResponse>.Ok(application));
    }

    /// <summary>Erases the unsent image of this kind and keeps the deletion receipt.</summary>
    /// <response code="200">The application without the image.</response>
    /// <response code="404">EVIDENCE_NOT_FOUND or APPLICATION_NOT_FOUND.</response>
    /// <response code="409">EVIDENCE_LOCKED: a submitted image leaves only with the review.</response>
    [HttpDelete]
    public async Task<IActionResult> Remove(
        string kind,
        [FromServices]
            ICommandHandler<RemoveIdentityDocumentCommand, ExpertApplicationResponse> handler,
        CancellationToken ct
    )
    {
        var application = await handler.HandleAsync(new(Applicant, DocumentKind(kind)), ct);
        return Ok(ApiResponse<ExpertApplicationResponse>.Ok(application));
    }

    /// <summary>Shows the applicant their own unsent image, for display only.</summary>
    /// <response code="200">The image, inline and not cached.</response>
    /// <response code="404">EVIDENCE_NOT_FOUND, also once the image was submitted.</response>
    [HttpGet]
    public async Task<IActionResult> Open(
        string kind,
        [FromServices] IQueryHandler<OpenMyIdentityDocumentQuery, ExpertEvidenceFile> handler,
        CancellationToken ct
    )
    {
        var file = await handler.HandleAsync(new(UserId, DocumentKind(kind)), ct);
        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = "private, no-store";
        Response.Headers.ContentDisposition = "inline";
        return File(file.Content, file.ContentType);
    }
}
