using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Api.DTOs.Requests;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Attachments;
using Caps.Workflow.Application.Features.ReviewCases;
using Caps.Workflow.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>
/// Review cases between a client and an expert: request, prepay, accept or decline, questions, delivery
/// and acceptance. Only the two parties see a case; to anyone else it does not exist.
/// </summary>
[ApiController, Authorize, Route("api/v1/review-cases")]
public sealed class ReviewCasesController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>The one admin who settles disputes cannot be a party, or EnsureNeutral would leave nobody to decide.</summary>
    private void EnsureNotDisputeAdmin()
    {
        if (User.HasClaim("permission", nameof(Permission.DisputeResolve)))
            throw WorkflowErrors.DisputeAdminCannotTakePart();
    }

    /// <summary>Returns the caller's cases as client or expert, newest first.</summary>
    /// <response code="200">The cases (may be empty).</response>
    [RequireSessionCheck]
    [HttpGet]
    public async Task<IActionResult> List(
        [FromServices] IQueryHandler<ListMyReviewCaseQuery, ReviewCaseResponse[]> handler,
        CancellationToken ct
    )
    {
        var cases = await handler.HandleAsync(new(UserId), ct);
        return Ok(ApiResponse<ReviewCaseResponse[]>.Ok(cases));
    }

    /// <summary>Downloads the data of every contract the caller signed as the expert, as CSV.</summary>
    /// <remarks>
    /// E-commerce Law art. 17(2)(đ): one row per accepted case with the frozen terms, dates and fee split; no
    /// client identity. A locked expert asks support instead (admin export).
    /// </remarks>
    /// <response code="200">The CSV file (UTF-8 with BOM); only the header when the caller has no contract.</response>
    [RequireSessionCheck]
    [HttpGet("expert/contract-data")]
    public async Task<IActionResult> ContractData(
        [FromServices] IQueryHandler<ExportContractDataQuery, ContractDataFile> handler,
        CancellationToken ct
    )
    {
        var file = await handler.HandleAsync(new(UserId), ct);
        Response.Headers.CacheControl = "private, no-store";
        return File(file.Content, "text/csv; charset=utf-8", file.FileName);
    }

    /// <summary>Returns one case.</summary>
    /// <response code="200">The case.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND (also when the caller is not a party).</response>
    [RequireSessionCheck]
    [HttpGet("{caseId:guid}")]
    public async Task<IActionResult> Get(
        Guid caseId,
        [FromServices] IQueryHandler<GetReviewCaseQuery, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(new(UserId, caseId), ct);
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>What booking an expert's service would cost the client in each case, in VND.</summary>
    /// <remarks>
    /// Read from the offer a booking would freeze now: a late or missed delivery, an unanswered question and
    /// an upheld dispute. With documentType, the expert's own price for that type is used. The platform fee
    /// and the expert's share are not returned.
    /// </remarks>
    /// <response code="200">The client's terms.</response>
    /// <response code="400">serviceCode is missing.</response>
    /// <response code="404">EXPERT_SERVICE_UNAVAILABLE: the expert does not sell this service now.</response>
    /// <response code="409">DOCUMENT_TYPE_NOT_TAKEN: the expert does not take this document type now.</response>
    /// <response code="503">SERVICE_LINK_UNAVAILABLE: the expert service cannot be reached.</response>
    [HttpGet("terms")]
    public async Task<IActionResult> Terms(
        [FromQuery] Guid expertProfileId,
        [FromQuery] string serviceCode,
        [FromQuery] string? documentType,
        [FromServices]
            IQueryHandler<GetBookingTermsQuery, ReviewCaseResponse.ClientTermsResponse> handler,
        CancellationToken ct
    )
    {
        var terms = await handler.HandleAsync(new(expertProfileId, serviceCode, documentType), ct);
        return Ok(ApiResponse<ReviewCaseResponse.ClientTermsResponse>.Ok(terms));
    }

    /// <summary>Requests a review of one document version; the case waits 15 minutes for payment.</summary>
    /// <remarks>Price, platform fee and the late and no-answer rules are read from the expert service and frozen on
    /// the case; the review is due one working day after the expert accepts. `contractVersion` is the service
    /// contract version the client agreed to, stored on the case.</remarks>
    /// <response code="200">The case, AWAITING_PAYMENT.</response>
    /// <response code="400">TEXT_REQUIRED, TEXT_TOO_LONG, or CONTRACT_NOT_AGREED: no agreement to the current contract version.</response>
    /// <response code="403">DISPUTE_ADMIN_CANNOT_TAKE_PART: the caller settles disputes.</response>
    /// <response code="404">DOCUMENT_NOT_FOUND or EXPERT_SERVICE_UNAVAILABLE.</response>
    /// <response code="409">
    /// REVIEW_CASE_ALREADY_OPEN: the document already has an open case, whatever the version or the expert;
    /// DOCUMENT_TYPE_NOT_OPEN: the type was never published, or no system administrator has named its expert fields yet;
    /// TAX_YEAR_NOT_OPEN: the form or its paper list is not published for the year the document's period starts in;
    /// EXPERT_FIELD_MISSING: the expert holds none of the fields the document type's template names;
    /// DOCUMENT_TYPE_NOT_TAKEN: the expert turned this document type off;
    /// PRICE_CHANGED: expectedFee is missing or no longer the expert's price (the message carries the current one).
    /// </response>
    /// <response code="503">SERVICE_LINK_UNAVAILABLE: the expert service cannot be reached.</response>
    [HttpPost]
    public async Task<IActionResult> Create(
        RequestReviewRequest r,
        [FromServices] ICommandHandler<RequestReviewCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        EnsureNotDisputeAdmin();
        var reviewCase = await handler.HandleAsync(r.ToCommand(UserId, currentUser.Email), ct);
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>Pays the case fee from the client's credits; the expert then has 1 working day to answer.</summary>
    /// <response code="200">The case, PENDING_EXPERT_RESPONSE.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    /// <response code="409">CASE_STATUS_INVALID or CASE_DEADLINE_PASSED.</response>
    /// <response code="503">SERVICE_LINK_UNAVAILABLE or SESSION_CHECK_UNAVAILABLE.</response>
    [HttpPost("{caseId:guid}/pay"), RequireSessionCheck]
    public async Task<IActionResult> Pay(
        Guid caseId,
        [FromServices] ICommandHandler<PayReviewCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(new(UserId, caseId), ct);
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>Creates a PayOS bank-transfer payment (QR code) for the case fee.</summary>
    /// <remarks>
    /// Show qrCode, poll GET /api/v1/billing/payos/topups/{paymentId} until SUCCEEDED, then call pay: the fee is
    /// already held, so pay only moves the case to the expert.
    /// </remarks>
    /// <response code="200">The payment link.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    /// <response code="409">CASE_STATUS_INVALID or CASE_DEADLINE_PASSED.</response>
    /// <response code="503">SERVICE_LINK_UNAVAILABLE or SESSION_CHECK_UNAVAILABLE.</response>
    [HttpPost("{caseId:guid}/payment"), RequireSessionCheck]
    public async Task<IActionResult> CreatePayment(
        Guid caseId,
        [FromServices] ICommandHandler<CreateCasePaymentCommand, CasePaymentResponse> handler,
        CancellationToken ct
    )
    {
        var payment = await handler.HandleAsync(new(UserId, caseId), ct);
        return Ok(ApiResponse<CasePaymentResponse>.Ok(payment));
    }

    /// <summary>The expert signs the service contract and accepts a paid request; the delivery deadline starts now.</summary>
    /// <remarks>`contractVersion` must be the version the client agreed to at booking (agreedContractVersion, or the current one for older cases); it is stored as expertContractVersion and AcceptedAt is the signing time.</remarks>
    /// <response code="200">The case, IN_REVIEW.</response>
    /// <response code="400">CONTRACT_NOT_AGREED.</response>
    /// <response code="403">DISPUTE_ADMIN_CANNOT_TAKE_PART: the caller settles disputes.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND (also when the caller is not the case's expert).</response>
    /// <response code="409">CASE_STATUS_INVALID or CASE_DEADLINE_PASSED.</response>
    [HttpPost("{caseId:guid}/accept"), RequireSessionCheck]
    public async Task<IActionResult> Accept(
        Guid caseId,
        AcceptReviewRequest r,
        [FromServices] ICommandHandler<AcceptReviewCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        EnsureNotDisputeAdmin();
        var reviewCase = await handler.HandleAsync(new(UserId, caseId, r.ContractVersion), ct);
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>The expert declines a paid request; the client is refunded in full.</summary>
    /// <response code="200">The case, EXPERT_DECLINED.</response>
    /// <response code="400">TEXT_REQUIRED or TEXT_TOO_LONG (reason).</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    /// <response code="409">CASE_STATUS_INVALID.</response>
    /// <response code="503">SERVICE_LINK_UNAVAILABLE or SESSION_CHECK_UNAVAILABLE.</response>
    [HttpPost("{caseId:guid}/decline"), RequireSessionCheck]
    public async Task<IActionResult> Decline(
        Guid caseId,
        DeclineReviewRequest r,
        [FromServices] ICommandHandler<DeclineReviewCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(new(UserId, caseId, r.Reason), ct);
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>The expert reports that they cannot complete a case they accepted; the client is refunded in full.</summary>
    /// <remarks>Allowed in IN_REVIEW and AWAITING_USER_INFORMATION. The case ends EXPERT_DECLINED with the note EXPERT_WITHDREW and the expert's slot is freed. Records 2 violation points, or 3 (counted as not delivered) less than 12 working hours before the delivery deadline or after it.</remarks>
    /// <response code="200">The case, EXPERT_DECLINED.</response>
    /// <response code="400">TEXT_REQUIRED or TEXT_TOO_LONG (reason).</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    /// <response code="409">CASE_STATUS_INVALID: not accepted yet, already delivered or over.</response>
    /// <response code="503">SERVICE_LINK_UNAVAILABLE or SESSION_CHECK_UNAVAILABLE.</response>
    [HttpPost("{caseId:guid}/expert-withdraw"), RequireSessionCheck]
    public async Task<IActionResult> ExpertWithdraw(
        Guid caseId,
        DeclineReviewRequest r,
        [FromServices] ICommandHandler<ExpertWithdrawReviewCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(new(UserId, caseId, r.Reason), ct);
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>The expert hands an accepted case back without fault; the client is refunded in full.</summary>
    /// <remarks>Within 2 hours of accepting, in IN_REVIEW or AWAITING_USER_INFORMATION, when the files are not what the booking said. The case ends EXPERT_DECLINED with the note EXPERT_RETURNED, no violation is recorded and the slot is freed; the 4th return within 90 days files a system report for staff.</remarks>
    /// <response code="200">The case, EXPERT_DECLINED.</response>
    /// <response code="400">RETURN_REASON_INVALID, TEXT_REQUIRED or TEXT_TOO_LONG (detail).</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    /// <response code="409">CASE_STATUS_INVALID or RETURN_WINDOW_CLOSED.</response>
    /// <response code="503">SERVICE_LINK_UNAVAILABLE or SESSION_CHECK_UNAVAILABLE.</response>
    [HttpPost("{caseId:guid}/return"), RequireSessionCheck]
    public async Task<IActionResult> Return(
        Guid caseId,
        ReturnReviewRequest r,
        [FromServices] ICommandHandler<ReturnReviewCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(new(UserId, caseId, r.ReasonCode, r.Detail), ct);
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>The client stops a running case whose expert lost the field it needs; refunded in full.</summary>
    /// <remarks>Only after an admin took the field back (expertFieldRevoked on the case), in IN_REVIEW or AWAITING_USER_INFORMATION. The case ends EXPERT_DECLINED with the note EXPERT_FIELD_REVOKED, no violation is recorded and the expert's slot is freed. Doing nothing lets the case go on.</remarks>
    /// <response code="200">The case, EXPERT_DECLINED.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND (also for the expert).</response>
    /// <response code="409">CASE_STATUS_INVALID: no field was taken back, or the case is delivered or over.</response>
    /// <response code="503">SERVICE_LINK_UNAVAILABLE or SESSION_CHECK_UNAVAILABLE.</response>
    [HttpPost("{caseId:guid}/stop-field-revoked"), RequireSessionCheck]
    public async Task<IActionResult> StopForRevokedField(
        Guid caseId,
        [FromServices] ICommandHandler<StopForRevokedFieldCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(new(UserId, caseId), ct);
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>The client withdraws a request the expert has not answered yet.</summary>
    /// <remarks>Unpaid: the case is CANCELLED_UNPAID. Paid: it is WITHDRAWN and the fee is refunded in full.</remarks>
    /// <response code="200">The case, CANCELLED_UNPAID or WITHDRAWN.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND (also for the expert).</response>
    /// <response code="409">CASE_STATUS_INVALID: the expert already accepted or the case is over.</response>
    /// <response code="503">SERVICE_LINK_UNAVAILABLE or SESSION_CHECK_UNAVAILABLE.</response>
    [HttpPost("{caseId:guid}/withdraw"), RequireSessionCheck]
    public async Task<IActionResult> Withdraw(
        Guid caseId,
        [FromServices] ICommandHandler<WithdrawReviewCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(new(UserId, caseId), ct);
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>The expert asks the client for missing information; the review pauses.</summary>
    /// <response code="200">The case, AWAITING_USER_INFORMATION.</response>
    /// <response code="400">TEXT_REQUIRED or TEXT_TOO_LONG.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    // <response code="409">CASE_STATUS_INVALID or INFO_REQUEST_LIMIT (asked twice already).</response>
    [HttpPost("{caseId:guid}/request-information"), RequireSessionCheck]
    public async Task<IActionResult> RequestInformation(
        Guid caseId,
        RequestInformationRequest r,
        [FromServices] ICommandHandler<RequestInformationCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(new(UserId, caseId, r.Message, r.Reason), ct);
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>The expert asks the client for 1–2 more working days before the delivery deadline.</summary>
    /// <remarks>Once per case. Nothing changes until the client accepts; without an answer the deadline stays.</remarks>
    /// <response code="200">The case with the pending extension.</response>
    /// <response code="400">EXTENSION_DAYS_INVALID, TEXT_REQUIRED or TEXT_TOO_LONG.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    /// <response code="409">CASE_STATUS_INVALID, CASE_DEADLINE_PASSED or EXTENSION_ALREADY_REQUESTED.</response>
    [HttpPost("{caseId:guid}/extension"), RequireSessionCheck]
    public async Task<IActionResult> RequestExtension(
        Guid caseId,
        ExtensionRequest r,
        [FromServices] ICommandHandler<RequestExtensionCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(new(UserId, caseId, r.Days, r.Reason), ct);
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>The client accepts the extension; the delivery deadline moves by the days asked.</summary>
    /// <response code="200">The case with its new delivery deadline.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    /// <response code="409">EXTENSION_NOT_PENDING, CASE_STATUS_INVALID or CASE_DEADLINE_PASSED.</response>
    [HttpPost("{caseId:guid}/extension/accept"), RequireSessionCheck]
    public async Task<IActionResult> AcceptExtension(
        Guid caseId,
        [FromServices] ICommandHandler<DecideExtensionCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(new(UserId, caseId, true), ct);
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>The client declines the extension; the delivery deadline stays.</summary>
    /// <response code="200">The case, deadline unchanged.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    /// <response code="409">EXTENSION_NOT_PENDING, CASE_STATUS_INVALID or CASE_DEADLINE_PASSED.</response>
    [HttpPost("{caseId:guid}/extension/decline"), RequireSessionCheck]
    public async Task<IActionResult> DeclineExtension(
        Guid caseId,
        [FromServices] ICommandHandler<DecideExtensionCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(new(UserId, caseId, false), ct);
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>The client answers the expert's question; the delivery deadline moves back by the wait.</summary>
    /// <response code="200">The case, IN_REVIEW.</response>
    /// <response code="400">TEXT_REQUIRED or TEXT_TOO_LONG.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    /// <response code="409">CASE_STATUS_INVALID or INFO_REQUEST_CLOSED.</response>
    [HttpPost("{caseId:guid}/provide-information"), RequireSessionCheck]
    public async Task<IActionResult> ProvideInformation(
        Guid caseId,
        CaseTextRequest r,
        [FromServices] ICommandHandler<ProvideInformationCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(new(UserId, caseId, r.Message), ct);
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>The expert saves a draft of the revised document while reviewing.</summary>
    /// <remarks>Replaces the previous draft. The client sees it only after delivery; delivering without a revision sends this draft.</remarks>
    /// <response code="200">The case with the saved draft.</response>
    /// <response code="400">REVISED_CONTENT_INVALID.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    /// <response code="409">CASE_STATUS_INVALID (only IN_REVIEW, AWAITING_USER_INFORMATION or AWAITING_FIX).</response>
    [HttpPost("{caseId:guid}/revisions")]
    public async Task<IActionResult> SaveRevision(
        Guid caseId,
        SaveRevisionRequest r,
        [FromServices] ICommandHandler<SaveRevisionCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(
            new(UserId, caseId, r.RevisedContent?.GetRawText(), r.Manual),
            ct
        );
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>The expert delivers the result; the client has 1 working day to confirm, then it auto-confirms.</summary>
    /// <remarks>While AWAITING_FIX this answers the fix request and needs one fixReplies entry per listed error.</remarks>
    /// <response code="200">The case, AWAITING_ACCEPTANCE.</response>
    /// <response code="400">RESULT_INVALID, TEXT_REQUIRED, TEXT_TOO_LONG or REVISED_CONTENT_INVALID or ATTESTATION_REQUIRED or CITATIONS_INVALID or FIX_REPLIES_INVALID or FIX_UNCHANGED (an error marked fixed, the result identical).</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    /// <response code="409">CASE_STATUS_INVALID or CASE_DEADLINE_PASSED (past the late cancel hours).</response>
    [HttpPost("{caseId:guid}/deliver"), RequireSessionCheck]
    public async Task<IActionResult> Deliver(
        Guid caseId,
        DeliverReviewRequest r,
        [FromServices] ICommandHandler<DeliverReviewCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(
            new(
                UserId,
                caseId,
                r.Result,
                r.Summary,
                r.CannotVerifyReason,
                r.Citations,
                r.Attested,
                r.RevisedContent?.GetRawText(),
                r.FixReplies
            ),
            ct
        );
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>The client sends the result back to the expert once, listing every error to fix.</summary>
    /// <remarks>
    /// The fee stays held. The expert answers each error within 1 working day through deliver; without an answer a
    /// system admin takes the case as a dispute. Cases under contract 1.1 or older have no fix round.
    /// </remarks>
    /// <response code="200">The case, AWAITING_FIX.</response>
    /// <response code="400">FIX_ITEMS_INVALID or TEXT_REQUIRED.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    /// <response code="409">CASE_STATUS_INVALID, CASE_DEADLINE_PASSED or FIX_NOT_AVAILABLE.</response>
    [HttpPost("{caseId:guid}/request-fix"), RequireSessionCheck]
    public async Task<IActionResult> RequestFix(
        Guid caseId,
        RequestFixRequest r,
        [FromServices] ICommandHandler<RequestFixCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(new(UserId, caseId, r.Errors), ct);
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>The client accepts the result; the expert is paid minus the platform fee.</summary>
    /// <response code="200">The case, COMPLETED.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    /// <response code="409">CASE_STATUS_INVALID.</response>
    /// <response code="503">SERVICE_LINK_UNAVAILABLE or SESSION_CHECK_UNAVAILABLE.</response>
    [HttpPost("{caseId:guid}/confirm"), RequireSessionCheck]
    public async Task<IActionResult> Confirm(
        Guid caseId,
        [FromServices] ICommandHandler<ConfirmReviewCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(new(UserId, caseId), ct);
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>The client rates the expert once the case is over (COMPLETED, AUTO_CONFIRMED or RESOLVED).</summary>
    /// <remarks>Once per case, cannot be changed; it counts into the expert's marketplace rating.</remarks>
    /// <response code="200">The rated case.</response>
    /// <response code="400">RATING_INVALID or TEXT_TOO_LONG.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND (also for the expert).</response>
    /// <response code="409">RATING_CLOSED or RATING_EXISTS.</response>
    /// <response code="503">SERVICE_LINK_UNAVAILABLE.</response>
    [HttpPost("{caseId:guid}/rating"), RequireSessionCheck]
    public async Task<IActionResult> Rate(
        Guid caseId,
        RateReviewRequest request,
        [FromServices] ICommandHandler<RateReviewCommand, ReviewCaseResponse> handler,
        CancellationToken ct
    )
    {
        var reviewCase = await handler.HandleAsync(
            new(UserId, caseId, request.Stars, request.Comment),
            ct
        );
        return Ok(ApiResponse<ReviewCaseResponse>.Ok(reviewCase));
    }

    /// <summary>The client reports the expert of the case for suspected fraud or abuse.</summary>
    /// <remarks>Once per case. Staff review it outside the case (hold the payout, lock the account); the expert is not told.</remarks>
    /// <response code="204">Reported.</response>
    /// <response code="400">REPORT_REASON_INVALID.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND (also for the expert).</response>
    /// <response code="409">EXPERT_ALREADY_REPORTED.</response>
    [HttpPost("{caseId:guid}/report"), RequireSessionCheck]
    public async Task<IActionResult> ReportExpert(
        Guid caseId,
        ReportExpertRequest request,
        [FromServices] ICommandHandler<ReportExpertCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(new(UserId, caseId, request.Reason), ct);
        return NoContent();
    }

    /// <summary>Downloads the uploaded file the case reviews.</summary>
    /// <remarks>Client always; expert once the case is paid. Versions built in the app have no file.</remarks>
    /// <response code="200">The file bytes.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND or ATTACHMENT_NOT_FOUND.</response>
    [RequireSessionCheck]
    [HttpGet("{caseId:guid}/source-file")]
    public async Task<IActionResult> SourceFile(
        Guid caseId,
        [FromServices] IQueryHandler<OpenSourceFileQuery, AttachmentFile> handler,
        CancellationToken ct
    )
    {
        var file = await handler.HandleAsync(new(UserId, caseId), ct);
        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = "private, no-store";
        return File(file.Content, file.ContentType, file.FileName);
    }
}
