using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Expert.Api.DTOs.Requests;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.Features.Availability;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Expert.Api.Controllers;

[ApiController, Authorize(Policy = "AuthSession"), RequireSessionCheck]
[Route("api/v1/experts/me/availability/agreement")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class ExpertSigningController(ICurrentUser currentUser) : ControllerBase
{
    private Applicant Applicant => Applicant.From(currentUser);

    /// <summary>Reads the expert's own preview or immutable signed documents.</summary>
    /// <remarks>Demo documents are only available in Development.</remarks>
    /// <response code="200">Agreement state.</response>
    /// <response code="403">No approved qualification.</response>
    [HttpGet]
    public async Task<IActionResult> Get(
        [FromServices] IQueryHandler<GetAgreementQuery, AgreementView> handler,
        CancellationToken ct
    )
    {
        var result = await handler.HandleAsync(new(Applicant), ct);
        return Ok(ApiResponse<AgreementView>.Ok(result));
    }

    /// <summary>Requests a local confirmation code for both documents.</summary>
    /// <remarks>Only the verified account address receives the code.</remarks>
    /// <response code="200">Code issued.</response>
    /// <response code="409">Documents changed or rate limited.</response>
    [HttpPost("otp")]
    public async Task<IActionResult> RequestOtp(
        ExpertSigningRequest body,
        [FromServices] ICommandHandler<SignAgreementCommand, AgreementView> handler,
        CancellationToken ct
    )
    {
        var result = await handler.HandleAsync(
            new(Applicant, body.Digest, body.ContractAccepted, body.NdaAccepted, null, true),
            ct
        );
        return Ok(ApiResponse<AgreementView>.Ok(result));
    }

    /// <summary>Confirms both documents using the emailed code.</summary>
    /// <remarks>Only one confirmation is allowed per version.</remarks>
    /// <response code="200">Signed receipt.</response>
    /// <response code="400">Invalid or expired code.</response>
    [HttpPost("confirm")]
    public async Task<IActionResult> Confirm(
        ExpertSigningRequest body,
        [FromServices] ICommandHandler<SignAgreementCommand, AgreementView> handler,
        CancellationToken ct
    )
    {
        var result = await handler.HandleAsync(
            new(Applicant, body.Digest, body.ContractAccepted, body.NdaAccepted, body.Code, false),
            ct
        );
        return Ok(ApiResponse<AgreementView>.Ok(result));
    }
}
