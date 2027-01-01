using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Features.Documents;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>Admin previews for document retention and verification of erasure across storage locations.</summary>
[ApiController, Route("api/v1/admin/review-cases/d03")]
[RequirePermission(Permission.DisputeResolve), RequireSessionCheck]
public sealed class AdminErasureController(
    ICurrentUser currentUser,
    IEnumerable<IBusinessErasure> services,
    IEnumerable<ID03SourcePreview> sources
) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();
    private IBusinessErasure Erasure => services.SingleOrDefault() ?? throw CommonErrors.NotFound();

    /// <summary>Calculates retention on classified metadata without changing records or files.</summary>
    /// <response code="200">A date and whether the item may be reviewed.</response>
    [HttpPost("retention-preview")]
    public async Task<IActionResult> PreviewDocumentRetention(RetentionInput input, CancellationToken ct)
    {
        if (
            input.Bases is null
            || input.Bases.Length > 32
            || input.Bases.Any(basis => basis is null)
        )
        {
            return BadRequest();
        }

        var result = await Erasure.PreviewRetentionAsync(
            UserId,
            input.DocumentId,
            input.Bases,
            input.RestrictionsCleared,
            ct
        );
        Response.Headers.CacheControl = "private, no-store";
        return Ok(new { Status = result.Status.ToString(), result.RetainUntil });
    }

    /// <summary>Returns the latest evidence for an independent reviewer.</summary>
    /// <remarks>Only delegated reviewers can access the references.</remarks>
    /// <response code="200">Current review and inventory revisions.</response>
    [HttpGet("documents/{documentId:guid}/external-scope")]
    public async Task<IActionResult> GetExternalErasureReview(Guid documentId, CancellationToken ct)
    {
        var (request, absent, caseFileOpened) = await Erasure.ReadExternalScopeAsync(documentId, UserId, ct);
        Response.Headers.CacheControl = "private, no-store";
        return Ok(new
        {
            Review = request.ExternalReviews.Length,
            Absent = absent,
            CaseFileOpened = caseFileOpened,
            request.InventoryRevision,
            request.IsFullyComplete,
            Copies = request.ExternalReviews.LastOrDefault()?.Copies ?? [],
        });
    }

    public sealed record RetentionInput(
        Guid? DocumentId,
        D03Retention.Basis[] Bases,
        bool RestrictionsCleared
    );

    /// <summary>Reads Billing, Chatbox and FIX-07 metadata for an explicitly scoped document review.</summary>
    /// <response code="200">Source availability, retention decisions and copy reconciliation.</response>
    [HttpPost("documents/{documentId:guid}/source-preview")]
    public async Task<IActionResult> PreviewDocumentSources(
        Guid documentId,
        D03SourceEvidence.Selection selection,
        CancellationToken ct
    )
    {
        var source = sources.SingleOrDefault() ?? throw CommonErrors.NotFound();
        var view = await source.ReadAsync(documentId, UserId, selection, ct);
        Response.Headers.CacheControl = "private, no-store";
        return Ok(
            new
            {
                view.Billing,
                Chat = view.Chat is { } chat
                    ? new
                    {
                        chat.ConversationPresent,
                        chat.MessageCount,
                        chat.ReportCopies,
                        chat.LastUserMessageAt,
                        Retention = new
                        {
                            Status = chat.Retention.Status.ToString(),
                            chat.Retention.RetainUntil,
                        },
                    }
                    : null,
                Audit = view.Audit is { } audit
                    ? new
                    {
                        audit.WorkflowRecords,
                        audit.NotificationRecords,
                        audit.ArchiveRecords,
                        audit.InventoriesMatch,
                        audit.SelectedEventAt,
                        Retention = new
                        {
                            Status = audit.Retention.Status.ToString(),
                            audit.Retention.RetainUntil,
                        },
                    }
                    : null,
            }
        );
    }
}
