using System.Text.Json;
using Caps.Workflow.Application.Features.ReviewCases;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Api.DTOs.Requests;

/// <summary>A review request for one version of the client's document; the price comes from the expert service.</summary>
public sealed record RequestReviewRequest(
    Guid DocumentId,
    Guid SourceVersionId,
    Guid ExpertProfileId,
    string ServiceCode,
    string? ProblemDescription,
    string? ExpectedOutcome,
    long? ExpectedFee = null,
    string? ContractVersion = null,
    string? DocumentType = null,
    Guid? ChecklistId = null,
    BookingAnswer[]? Answers = null,
    int? SupplementNo = null
)
{
    public RequestReviewCommand ToCommand(Guid userId, string? email) =>
        new(
            userId,
            email,
            DocumentId,
            SourceVersionId,
            ExpertProfileId,
            ServiceCode,
            ProblemDescription,
            ExpectedOutcome,
            ContractVersion,
            ExpectedFee,
            DocumentType,
            ChecklistId,
            Answers,
            SupplementNo
        );
}

/// <summary>Why the expert turns the request down, or gives up a case they accepted.</summary>
public sealed record DeclineReviewRequest(string? Reason);

/// <summary>The service contract version the expert signs when accepting; must match the one the client agreed to.</summary>
public sealed record AcceptReviewRequest(string? ContractVersion);

/// <summary>Why the expert hands an accepted case back: one of WRONG_DOCUMENT_TYPE, FILES_UNREADABLE, CONFLICT_OF_INTEREST, plus the details.</summary>
public sealed record ReturnReviewRequest(string? ReasonCode, string? Detail);

/// <summary>What the expert is missing and why the review needs it; both required, up to 4000 characters together.</summary>
public sealed record RequestInformationRequest(string? Message, string? Reason);

/// <summary>An answer from the client, up to 4000 characters.</summary>
public sealed record CaseTextRequest(string? Message);

/// <summary>The errors the expert has to fix, 1 to 20, each up to 4000 characters.</summary>
public sealed record RequestFixRequest(string[]? Errors);

/// <summary>
/// The review result: VERIFIED, or CANNOT_VERIFY with a reason. After a fix request also one reply per listed error,
/// in the same order: fixed, or kept with the reason.
/// </summary>
public sealed record DeliverReviewRequest(
    string? Result,
    string? Summary,
    string? CannotVerifyReason,
    string[]? Citations,
    bool Attested,
    JsonElement? RevisedContent,
    FixReply[]? FixReplies = null
);

/// <summary>
/// The expert's draft of the revised document, a JSON object; with Manual (the "Lưu nháp" button) the time is logged
/// for the client and the admin, and the draft may be left out when the case has no template.
/// </summary>
public sealed record SaveRevisionRequest(JsonElement? RevisedContent, bool Manual = false);

/// <summary>1 to 5 stars for the expert, with an optional comment.</summary>
public sealed record RateReviewRequest(int Stars, string? Comment);

/// <summary>How many working days the expert asks for (1–2) and why.</summary>
public sealed record ExtensionRequest(int Days, string? Reason);
