using System.Text.Json;
using Caps.Workflow.Application.Features.ReviewCases;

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
    BookingAnswer[]? Answers = null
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
            Answers
        );
}

/// <summary>Why the expert turns the request down, or gives up a case they accepted.</summary>
public sealed record DeclineReviewRequest(string? Reason);

/// <summary>The service contract version the expert signs when accepting; must match the one the client agreed to.</summary>
public sealed record AcceptReviewRequest(string? ContractVersion);

/// <summary>Why the expert hands an accepted case back: one of WRONG_DOCUMENT_TYPE, FILES_UNREADABLE, CONFLICT_OF_INTEREST, plus the details.</summary>
public sealed record ReturnReviewRequest(string? ReasonCode, string? Detail);

/// <summary>A question from the expert or an answer from the client, up to 4000 characters.</summary>
public sealed record CaseTextRequest(string? Message);

/// <summary>The review result: VERIFIED, or CANNOT_VERIFY with a reason.</summary>
public sealed record DeliverReviewRequest(
    string? Result,
    string? Summary,
    string? CannotVerifyReason,
    string[]? Citations,
    bool Attested,
    JsonElement? RevisedContent
);

/// <summary>The expert's draft of the revised document, a JSON object.</summary>
public sealed record SaveRevisionRequest(JsonElement? RevisedContent);

/// <summary>1 to 5 stars for the expert, with an optional comment.</summary>
public sealed record RateReviewRequest(int Stars, string? Comment);

/// <summary>How many working days the expert asks for (1–2) and why.</summary>
public sealed record ExtensionRequest(int Days, string? Reason);
