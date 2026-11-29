using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Ingestion.DTOs.Responses;
using Caps.Ingestion.Features.CrawlKeywords;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Ingestion.Controllers;

/// <summary>Keyword set used by "Chạy thu thập ngay" with the full keyword set.</summary>
[ApiController, RequirePermission(Permission.KnowledgeManage)]
[Route("api/v1/knowledge/crawl-keywords")]
public sealed class KnowledgeCrawlKeywordsController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Gets the keyword set.</summary>
    /// <remarks>isDefault = true while nobody has saved one: the built-in set (crawler thue_tndn.toml) is returned.</remarks>
    /// <response code="200">The keyword set with its search count.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    [HttpGet]
    public async Task<IActionResult> Get(
        [FromServices] IQueryHandler<GetKeywordSetQuery, KeywordSetResponse> handler,
        CancellationToken ct
    )
    {
        var set = await handler.HandleAsync(new GetKeywordSetQuery(), ct);
        return Ok(ApiResponse<KeywordSetResponse>.Ok(set));
    }

    /// <summary>Replaces the keyword set.</summary>
    /// <remarks>
    /// Values are trimmed and repeats dropped. Group names: lower case letters, digits, _ or -, not doc_types
    /// or seeds, unique. At least one default document type and one term (enabled group) or seed number.
    /// A running crawl keeps the set it started with.
    /// </remarks>
    /// <response code="200">The saved set.</response>
    /// <response code="400">INVALID_KEYWORD_SET with the reason.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    [HttpPut]
    public async Task<IActionResult> Save(
        KeywordSet set,
        [FromServices] ICommandHandler<SaveKeywordSetCommand, KeywordSetResponse> handler,
        CancellationToken ct
    )
    {
        var saved = await handler.HandleAsync(new SaveKeywordSetCommand(UserId, set), ct);
        return Ok(ApiResponse<KeywordSetResponse>.Ok(saved));
    }

    /// <summary>Restores the built-in keyword set.</summary>
    /// <remarks>
    /// Deletes the saved set; the default (crawler thue_tndn.toml) is used again and returned with
    /// isDefault = true. A running crawl keeps the set it started with.
    /// </remarks>
    /// <response code="200">The default set.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    [HttpDelete]
    public async Task<IActionResult> Reset(
        [FromServices] ICommandHandler<ResetKeywordSetCommand, KeywordSetResponse> handler,
        CancellationToken ct
    )
    {
        var set = await handler.HandleAsync(new ResetKeywordSetCommand(), ct);
        return Ok(ApiResponse<KeywordSetResponse>.Ok(set));
    }
}
