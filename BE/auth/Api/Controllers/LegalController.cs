using Caps.Auth.Api.DTOs.Requests;
using Caps.Auth.Application.Features.Users;
using Caps.Auth.Domain.Users;
using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Permission = Caps.Common.Application.Permission;

namespace Caps.Auth.Api.Controllers;

[
    ApiController,
    Route("api/v1/users/legal/{kind}"),
    ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)
]
public sealed class LegalController(
    ICurrentUser currentUser,
    IWebHostEnvironment env,
    LegalPublicationUpdates updates
) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();
    private bool IsStaff =>
        User.FindAll("permission")
            .Any(claim =>
                Enum.TryParse<Permission>(claim.Value, out var permission)
                && StaffVerification.IsStaffPermission(permission)
            );

    /// <summary>Lists the latest administrative documents.</summary>
    /// <remarks>Only metadata is returned, without document bodies or original files.</remarks>
    /// <response code="200">Document catalog.</response>
    [
        HttpGet("~/api/v1/users/legal/library/items"),
        RequirePermission(Permission.UserManage),
        RequireSessionCheck
    ]
    public async Task<IActionResult> Library(
        [FromServices] IQueryHandler<LegalLibraryQuery, LegalItem[]> handler,
        CancellationToken ct
    )
    {
        if (!env.IsDevelopment())
            return NotFound();
        var data = await handler.HandleAsync(new(), ct);
        return Ok(ApiResponse<LegalItem[]>.Ok(data));
    }

    /// <summary>Lists active reminders and upcoming publications.</summary>
    /// <remarks>Personal to the current session.</remarks>
    /// <response code="200">Outstanding notices.</response>
    [
        HttpGet("~/api/v1/users/me/legal-notices"),
        Authorize(Policy = "ActiveAccount"),
        RequireSessionCheck
    ]
    public async Task<IActionResult> Notices(
        [FromServices] IQueryHandler<LegalEventsQuery, LegalEventPage> handler,
        CancellationToken ct
    )
    {
        if (!env.IsDevelopment())
            return NotFound();
        var data = await handler.HandleAsync(new(UserId, 1), ct);
        var items = IsStaff ? data.Items.Where(item => item.Kind != "terms").ToArray() : data.Items;
        return Ok(ApiResponse<LegalEvent[]>.Ok(items));
    }

    /// <summary>Lists explicit acceptance receipts for administrators.</summary>
    /// <remarks>Excludes signed contracts and OTP data.</remarks>
    /// <response code="200">One page of receipts.</response>
    [
        HttpGet("~/api/v1/admin/users/legal-receipts"),
        RequirePermission(Permission.UserManage),
        RequireSessionCheck
    ]
    public async Task<IActionResult> Receipts(
        [FromServices] IQueryHandler<LegalEventsQuery, LegalEventPage> handler,
        CancellationToken ct,
        [FromQuery, System.ComponentModel.DataAnnotations.Range(1, 1000000)] int page = 1,
        [FromQuery] string? kind = null,
        [FromQuery, System.ComponentModel.DataAnnotations.Range(1, 50)] int? pageSize = null,
        [FromQuery, System.ComponentModel.DataAnnotations.MaxLength(150)] string? search = null,
        [FromQuery] DateTimeOffset? from = null,
        [FromQuery] DateTimeOffset? until = null,
        [FromQuery, System.ComponentModel.DataAnnotations.Range(1, int.MaxValue)]
            int? version = null
    )
    {
        if (!env.IsDevelopment())
            return NotFound();
        var data = await handler.HandleAsync(
            new(null, page, kind, pageSize ?? 30, search?.Trim(), from, until, version),
            ct
        );
        if (pageSize.HasValue)
            return Ok(ApiResponse<LegalEventPage>.Ok(data));
        return Ok(ApiResponse<LegalEvent[]>.Ok(data.Items));
    }

    /// <summary>Reads a previously effective public contract by its original number.</summary>
    /// <remarks>Excludes drafts and future publications.</remarks>
    /// <response code="200">Pinned copy.</response>
    /// <response code="404">Version unavailable.</response>
    [AllowAnonymous, HttpGet("archive/{version:int:min(1)}")]
    public async Task<IActionResult> Archive(
        string kind,
        int version,
        [FromServices] IQueryHandler<ReadLegalQuery, LegalResult> handler,
        CancellationToken ct
    )
    {
        if (!env.IsDevelopment())
            return NotFound();
        var result = await handler.HandleAsync(new(kind, false, null, version), ct);
        if (result.Versions.Length == 0)
            return NotFound();
        return Ok(ApiResponse<LegalResult>.Ok(result));
    }

    /// <summary>Reads publicly announced versions.</summary>
    /// <remarks>Development only. Excludes drafts and author identifiers.</remarks>
    /// <response code="200">Published versions.</response>
    [AllowAnonymous, HttpGet]
    public async Task<IActionResult> Read(
        string kind,
        [FromServices] IQueryHandler<ReadLegalQuery, LegalResult> handler,
        CancellationToken ct
    )
    {
        if (!env.IsDevelopment())
            return NotFound();
        var result = await handler.HandleAsync(new(kind, false, null), ct);
        return Ok(ApiResponse<LegalResult>.Ok(result));
    }

    /// <summary>Reads the current user's acceptance status.</summary>
    /// <remarks>Requires an active account.</remarks>
    /// <response code="200">Current version and receipt.</response>
    [HttpGet("mine"), Authorize(Policy = "ActiveAccount"), RequireSessionCheck]
    public async Task<IActionResult> Mine(
        string kind,
        [FromServices] IQueryHandler<ReadLegalQuery, LegalResult> handler,
        CancellationToken ct
    )
    {
        if (!env.IsDevelopment())
            return NotFound();
        var result = await handler.HandleAsync(new(kind, false, UserId), ct);
        if (kind == "terms" && IsStaff)
        {
            result = result with
            {
                Versions = result
                    .Versions.Select(v => v with { RequireAcceptance = false })
                    .ToArray(),
            };
        }
        return Ok(ApiResponse<LegalResult>.Ok(result));
    }

    /// <summary>Records explicit acceptance of an effective version.</summary>
    /// <remarks>Repeated confirmation preserves the original receipt.</remarks>
    /// <response code="204">Recorded.</response>
    /// <response code="403">Staff accounts do not accept customer terms.</response>
    /// <response code="409">Version changed.</response>
    [HttpPost("accept"), Authorize(Policy = "ActiveAccount"), RequireSessionCheck]
    public async Task<IActionResult> Accept(
        string kind,
        AcceptLegalRequest request,
        [FromServices] ICommandHandler<AcceptLegalCommand> handler,
        CancellationToken ct
    )
    {
        if (!env.IsDevelopment())
            return NotFound();
        if (kind == "terms" && IsStaff)
            return Forbid();
        await handler.HandleAsync(new(UserId, kind, request.RevisionId, request.Language), ct);
        return NoContent();
    }

    /// <summary>Lists all revisions including drafts.</summary>
    /// <remarks>System administrators only.</remarks>
    /// <response code="200">Revision history.</response>
    [HttpGet("history"), RequirePermission(Permission.UserManage), RequireSessionCheck]
    public async Task<IActionResult> History(
        string kind,
        [FromServices] IQueryHandler<ReadLegalQuery, LegalResult> handler,
        CancellationToken ct
    )
    {
        if (!env.IsDevelopment())
            return NotFound();
        var result = await handler.HandleAsync(new(kind, true, null), ct);
        return Ok(ApiResponse<LegalResult>.Ok(result));
    }

    /// <summary>Scans a Word file before the browser imports it.</summary>
    /// <remarks>Temporary upload only. Saving the revision still requires a passkey.</remarks>
    /// <response code="200">Short-lived import reference.</response>
    [
        HttpPost("word/{language}"),
        RequirePermission(Permission.UserManage),
        RequireSessionCheck,
        RequestSizeLimit(10600000)
    ]
    public async Task<IActionResult> Word(
        string kind,
        string language,
        IFormFile file,
        [FromServices] ICommandHandler<InspectWordCommand, WordToken> handler,
        CancellationToken ct
    )
    {
        if (!env.IsDevelopment())
            return NotFound();
        if (file.Length is <= 0 or > 10485760)
            throw LegalSource.Invalid();
        await using var buffer = new MemoryStream();
        await file.CopyToAsync(buffer, ct);
        var result = await handler.HandleAsync(
            new(UserId, kind, language, file.FileName, buffer.ToArray()),
            ct
        );
        return Ok(ApiResponse<WordToken>.Ok(result));
    }

    /// <summary>Downloads the original for a saved version.</summary>
    /// <remarks>Only available in development to an authorized administrator.</remarks>
    /// <response code="200">Scanned DOCX attachment.</response>
    [
        HttpGet("word/{revision:guid}/{language}"),
        RequirePermission(Permission.UserManage),
        RequireSessionCheck
    ]
    public async Task<IActionResult> Source(
        string kind,
        Guid revision,
        string language,
        [FromServices] IQueryHandler<ReadWordQuery, LegalSource> handler,
        CancellationToken ct
    )
    {
        if (!env.IsDevelopment())
            return NotFound();
        var result = await handler.HandleAsync(new(kind, revision, language), ct);
        return File(
            result.Bytes,
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            result.Name
        );
    }

    /// <summary>Prepares long bilingual text without publishing or writing a revision.</summary>
    /// <remarks>The following passkey request binds the unique immutable reference.</remarks>
    /// <response code="200">Reference valid for five minutes.</response>
    [
        HttpPost("prepare"),
        RequirePermission(Permission.UserManage),
        RequireSessionCheck,
        RequestSizeLimit(1048576)
    ]
    public async Task<IActionResult> Prepare(
        string kind,
        LegalCopy copy,
        [FromServices] ICommandHandler<PrepareLegalCommand, Guid> handler,
        CancellationToken ct
    )
    {
        if (!env.IsDevelopment())
            return NotFound();
        var result = await handler.HandleAsync(new(UserId, kind, copy), ct);
        return Ok(ApiResponse<Guid>.Ok(result));
    }

    /// <summary>Saves a draft or publishes the latest saved draft.</summary>
    /// <remarks>Requires fresh staff verification.</remarks>
    /// <response code="204">Saved.</response>
    /// <response code="409">Concurrent edit.</response>
    [
        HttpPost("history"),
        RequirePermission(Permission.UserManage),
        RequireSessionCheck,
        RequireStaffAction(RequireEnabledPolicy = true)
    ]
    public async Task<IActionResult> Save(
        string kind,
        SaveLegalRequest request,
        [FromServices] ICommandHandler<SaveLegalCommand> handler,
        CancellationToken ct
    )
    {
        if (!env.IsDevelopment())
            return NotFound();
        await handler.HandleAsync(
            new(
                UserId,
                kind,
                request.Head,
                request.Copy,
                request.EffectiveAt,
                request.FeeChange,
                request.Reason,
                request.Appendix,
                request.RequireAcceptance,
                request.Prepared,
                request.SourceViId,
                request.SourceEnId,
                request.Destination,
                request.DestinationHead
            ),
            ct
        );
        if (request.EffectiveAt != null)
            await updates.NotifyAsync(request.Destination ?? kind);
        return NoContent();
    }

    /// <summary>Pause, resume or revoke a publication.</summary>
    /// <remarks>Requires fresh staff verification and a reason.</remarks>
    /// <response code="204">Status updated.</response>
    /// <response code="409">Invalid transition or stale revision.</response>
    [
        HttpPost("status"),
        RequirePermission(Permission.UserManage),
        RequireSessionCheck,
        RequireStaffAction(RequireEnabledPolicy = true)
    ]
    public async Task<IActionResult> ChangeStatus(
        string kind,
        LegalStatusRequest request,
        [FromServices] ICommandHandler<ChangeLegalStatusCommand> handler,
        CancellationToken ct
    )
    {
        if (!env.IsDevelopment())
            return NotFound();
        await handler.HandleAsync(
            new(UserId, kind, request.RevisionId, request.Action, request.Reason, request.Expected),
            ct
        );
        await updates.NotifyAsync(kind);
        return NoContent();
    }
}
