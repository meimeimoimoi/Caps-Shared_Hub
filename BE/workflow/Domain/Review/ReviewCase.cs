using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Review;

/// <summary>An expert review of one document version, from request through payment and delivery to acceptance.</summary>
public sealed partial class ReviewCase
{
    // Placeholder response deadline of an unpaid case; payment sets the working-day one
    public static readonly TimeSpan ResponseWindow = TimeSpan.FromHours(24);
    public static readonly TimeSpan PaymentWindow = TimeSpan.FromMinutes(15);

    // Meeting of 2026-11-11: one working day each to answer the request, to review, and to accept the result
    public const int WorkingDaysToRespond = 1;
    public const int WorkingDaysToReview = 1;
    public const int WorkingDaysToAccept = 1;

    /// <summary>An upheld dispute returns this share to the client; the platform keeps the rest (meeting of 2026-11-11).</summary>
    public const short DisputeUpheldRefundPct = 50;

    /// <summary>
    /// Service contract a client agrees to when booking (FE page /contract). Bump it together with the FE's
    /// SERVICE_CONTRACT_VERSION whenever the contract text changes, so a client on an old page reloads first.
    /// </summary>
    public const string ContractVersion = "1.3";

    public const int MaxTurnaroundHours = 720;
    public const int MaxNoResponseDays = 30;
    public const int MaxPlatformFeePct = 99;
    public const int MaxTextLength = 4000;
    public const int MaxContentLength = 100_000;
    public const int MaxInfoRequests = 2;

    /// <summary>How long before the response deadline the expert is reminded of a waiting request.</summary>
    public const int ReminderHours = 3;

    /// <summary>
    /// How long before the deadline to answer a question or fix its owner is reminded: longer, as each is real work
    /// and missing it costs money.
    /// </summary>
    public const int WorkReminderHours = 12;

    /// <summary>
    /// An expert who cannot deliver must say so at least this many working hours before the deadline, so the client
    /// still has time to find someone else; later counts as not delivering (2026-12-20).
    /// </summary>
    public const int NoticeHours = 12;

    /// <summary>The delivery reminder, in working hours before the deadline: 2 hours before the notice ends.</summary>
    public const int DeliveryReminderHours = NoticeHours + 2;
    public const string Verified = "VERIFIED";
    public const string CannotVerify = "CANNOT_VERIFY";
    public const string AttestationNote =
        "Expert attested: information and evidence (T1), AI output (T2), legal basis (T3) checked.";

    public const int MaxCitations = 20;
    public const int MaxCitationLength = 500;

    public const string UserNonResponse = "USER_NON_RESPONSE";
    public const string ExpertFull = "EXPERT_FULL";
    public const string ServiceSuspended = "SERVICE_SUSPENDED";
    public const string ClientWithdrew = "CLIENT_WITHDREW";
    public const string ExpertWithdrew = "EXPERT_WITHDREW";

    /// <summary>History note of a case the expert handed back without fault (U27, 2026-12-17).</summary>
    public const string ExpertReturned = "EXPERT_RETURNED";

    /// <summary>How long after accepting the expert may hand a case back without a violation.</summary>
    public static readonly TimeSpan ReturnWindow = TimeSpan.FromHours(2);

    /// <summary>Why an expert may hand a case back: the files differ from the booking (a pricier document type), cannot be read, or reveal a conflict of interest. Each code has the words staff read in a system report.</summary>
    public static readonly IReadOnlyDictionary<string, string> ReturnReasons = new Dictionary<
        string,
        string
    >
    {
        ["WRONG_DOCUMENT_TYPE"] = "tài liệu khác loại hoặc khác kỳ tính thuế khách đã đặt",
        ["FILES_UNREADABLE"] = "không đọc được tệp của khách",
        ["CONFLICT_OF_INTEREST"] = "có xung đột lợi ích",
    };

    /// <summary>From this many returns within ReturnAbuseDays, each one files a system report for staff.</summary>
    public const int ReturnAbuseCount = 4;
    public const int ReturnAbuseDays = 90;

    /// <summary>From this many cases of one EasyPayKind within EasyPayDays, each one files a system report for staff.</summary>
    public const int EasyPayCount = 3;
    public const int EasyPayDays = 90;

    /// <summary>The client has not paid: the expert never sees these, and no response deadline runs yet.</summary>
    public static readonly string[] UnpaidStatuses =
    [
        ReviewCaseStatus.AwaitingPayment,
        ReviewCaseStatus.CancelledUnpaid,
    ];

    /// <summary>A case still running: one document version holds at most one per expert.</summary>
    public static readonly string[] OpenStatuses =
    [
        ReviewCaseStatus.AwaitingPayment,
        ReviewCaseStatus.PendingExpertResponse,
        ReviewCaseStatus.InReview,
        ReviewCaseStatus.AwaitingUserInformation,
        ReviewCaseStatus.AwaitingAcceptance,
        ReviewCaseStatus.AwaitingFix,
        ReviewCaseStatus.Disputed,
    ];

    private ReviewCase() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid DocumentId { get; private set; }
    public Guid SourceVersionId { get; private set; }
    public Guid RequesterUserId { get; private set; }

    // The token carries the client's email; kept so they can be emailed when the expert asks them something.
    // Null for cases booked before it was kept
    public string? RequesterEmail { get; private set; }

    // From the expert's offer at booking, only to email the expert; never sent to the client
    public string? ExpertEmail { get; private set; }
    public Guid ExpertProfileId { get; private set; }

    // Tokens carry user ids only and the expert schema is off limits, so the expert's user id is copied here
    public Guid ExpertUserId { get; private set; }

    /// <summary>Unused since capacity replaced slots; kept because the column exists.</summary>
    public Guid? SlotId { get; }
    public Guid? ServiceOfferingId { get; private set; }

    /// <summary>The booked service, so suspending it refunds only its requests; null for cases booked before it was kept.</summary>
    public string? ServiceCode { get; private set; }

    /// <summary>Price, platform fee and turnaround frozen at booking; later price changes do not touch them.</summary>
    public long Fee { get; private set; }
    public short PlatformFeePct { get; private set; }
    public int TurnaroundHours { get; private set; }

    /// <summary>
    /// Late rule frozen at booking: up to LatePenaltyHours late the client gets LatePenaltyPct back out of the
    /// platform's share and the expert keeps theirs (2026-11-20, see Settle); later, the whole fee; past
    /// LateCancelHours the case is cancelled.
    /// </summary>
    public int LatePenaltyHours { get; private set; }
    public short LatePenaltyPct { get; private set; }
    public int LateCancelHours { get; private set; }

    /// <summary>Share of the fee returned to the client for a late delivery, set when the expert delivers.</summary>
    public short LateRefundPct { get; private set; }

    /// <summary>Share of the fee the admin returned to the client when deciding a dispute; null otherwise.</summary>
    public short? DisputeRefundPct { get; private set; }
    public int InfoRequestCount { get; private set; }

    /// <summary>
    /// Client-silence rule frozen at booking: no answer within NoResponseDays ends the case, the client gets
    /// NoResponseRefundPct back, the expert NoResponseExpertPct, and the platform keeps the rest.
    /// </summary>
    public int NoResponseDays { get; private set; }
    public short NoResponseRefundPct { get; private set; }
    public short NoResponseExpertPct { get; private set; }

    /// <summary>Share returned to the client when the expert never delivers, frozen at booking; the platform keeps the rest.</summary>
    public short NoDeliveryRefundPct { get; private set; }

    // After this the expert can no longer deliver and the expiry job settles the no-delivery split.
    // Like the deadlines, the late window counts only the hours of working days
    private DateTimeOffset? CancelAt(WorkCalendar? calendar) =>
        DeliveryDeadline is { } due
            ? (calendar ?? WorkCalendar.WeekendsOnly).AddWorkingHours(due, LateCancelHours)
            : null;

    /// <summary>When the current step runs out and the expiry job acts; null when nothing runs out.</summary>
    public DateTimeOffset? NextDeadline =>
        Status switch
        {
            ReviewCaseStatus.AwaitingPayment => PaymentDeadline,
            ReviewCaseStatus.PendingExpertResponse => ResponseDeadline,
            ReviewCaseStatus.InReview => DeliveryDeadline,
            ReviewCaseStatus.AwaitingAcceptance => AcceptanceDeadline,
            ReviewCaseStatus.AwaitingFix => FixDeadline,
            _ => null,
        };

    public string ProblemDescription { get; private set; } = default!;
    public string? ExpectedOutcome { get; private set; }

    /// <summary>
    /// Contract version the client agreed to when booking, i.e. at CreatedAt; the opening status history row names
    /// the client. Null for cases booked before the agreement was recorded.
    /// </summary>
    public string? AgreedContractVersion { get; private set; }

    /// <summary>
    /// The document type the client booked and paid for (its price); the expert checks the files against it and
    /// may hand the case back when they are a different type. Null for cases booked before it was recorded.
    /// </summary>
    public string? DocumentType { get; private set; }

    /// <summary>Contract version the expert signed when accepting, i.e. at AcceptedAt; null before acceptance or for older cases.</summary>
    public string? ExpertContractVersion { get; private set; }

    /// <summary>Supporting documents frozen at booking; null when no checklist was published for the document.</summary>
    public ReviewDossier? Dossier { get; private set; }

    public string Status { get; private set; } = ReviewCaseStatus.AwaitingPayment;
    public string? Result { get; private set; }
    public string? CannotVerifyReason { get; private set; }
    public string? ReviewSummary { get; private set; }

    /// <summary>The expert's edited copy of an AI draft (jsonb), compared field by field with the source.</summary>
    public string? RevisedContent { get; private set; }

    /// <summary>Legal basis the expert relied on (BR-M10), one reference per entry.</summary>
    public string[] Citations { get; private set; } = [];

    public string? DeclineReason { get; private set; }
    public string? TerminationReason { get; private set; }
    public DateTimeOffset ResponseDeadline { get; private set; }

    /// <summary>Set by the expiry job when it reminds the expert; a case is reminded once.</summary>
    public DateTimeOffset? ReminderSentAt { get; }
    public DateTimeOffset? AcceptedAt { get; private set; }
    public DateTimeOffset? PaymentDeadline { get; private set; }
    public DateTimeOffset? PaidAt { get; private set; }

    /// <summary>Unused: accepting starts the review at once; kept because the column exists.</summary>
    public DateTimeOffset? StartDeadline { get; }
    public DateTimeOffset? StartedAt { get; private set; }
    public DateTimeOffset? DeliveryDeadline { get; private set; }
    public DateTimeOffset? DeliveredAt { get; private set; }

    /// <summary>Working days the expert asked to add to the delivery deadline; null when never asked.</summary>
    public short? ExtensionDays { get; private set; }
    public string? ExtensionReason { get; private set; }
    public DateTimeOffset? ExtensionRequestedAt { get; private set; }

    /// <summary>EXTENSION_ACCEPTED or EXTENSION_DECLINED; null while the client has not answered.</summary>
    public string? ExtensionDecision { get; private set; }
    public DateTimeOffset? ExtensionDecidedAt { get; private set; }
    public DateTimeOffset? AcceptanceDeadline { get; private set; }
    public DateTimeOffset? CompletedAt { get; private set; }
    public DateTimeOffset CreatedAt { get; private set; }
    public DateTimeOffset UpdatedAt { get; private set; }
    public ICollection<ReviewTask> ReviewTasks { get; } = [];
    public ICollection<InfoRequest> InfoRequests { get; } = [];
    public ICollection<ReviewAttachment> Attachments { get; } = [];
    public ICollection<ReviewStatusHistory> StatusHistories { get; } = [];

    public static (ReviewCase Case, ReviewStatusHistory Opened) Request(
        Guid requesterUserId,
        string? requesterEmail,
        Guid documentId,
        Guid sourceVersionId,
        ReviewOffer offer,
        string? problemDescription,
        string? expectedOutcome,
        string? contractVersion,
        DateTimeOffset now,
        ReviewDossier? dossier = null
    )
    {
        // No booking without agreeing to the contract in force; one agreed on an outdated page is refused too
        if (contractVersion != ContractVersion)
        {
            throw WorkflowErrors.ContractNotAgreed();
        }

        // The offer comes from the expert service; never trust it blindly
        if (
            offer.Fee <= 0
            || offer.PlatformFeePct < 0
            || offer.PlatformFeePct > MaxPlatformFeePct
            || offer.TurnaroundHours < 1
            || offer.TurnaroundHours > MaxTurnaroundHours
            || offer.LatePenaltyHours < 0
            || offer.LatePenaltyPct < 0
            || offer.LatePenaltyPct > 100
            || offer.LateCancelHours < offer.LatePenaltyHours
            || offer.LateCancelHours > MaxTurnaroundHours
            || offer.NoResponseDays < 1
            || offer.NoResponseDays > MaxNoResponseDays
            || offer.NoResponseRefundPct < 0
            || offer.NoResponseExpertPct < 0
            || offer.NoResponseRefundPct + offer.NoResponseExpertPct > 100
            || offer.NoDeliveryRefundPct is < 0 or > 100
        )
        {
            throw WorkflowErrors.OfferInvalid();
        }

        // An expert booking their own service would inflate their marketplace ranking
        if (offer.ExpertUserId == requesterUserId)
        {
            throw WorkflowErrors.SelfReview();
        }
        var reviewCase = new ReviewCase
        {
            RequesterUserId = requesterUserId,
            RequesterEmail = requesterEmail,
            ExpertEmail = offer.ExpertEmail,
            DocumentId = documentId,
            SourceVersionId = sourceVersionId,
            ExpertProfileId = offer.ExpertProfileId,
            ExpertUserId = offer.ExpertUserId,
            ServiceOfferingId = offer.ServiceOfferingId,
            ServiceCode = offer.ServiceCode,
            Fee = offer.Fee,
            PlatformFeePct = offer.PlatformFeePct,
            TurnaroundHours = offer.TurnaroundHours,
            LatePenaltyHours = offer.LatePenaltyHours,
            LatePenaltyPct = offer.LatePenaltyPct,
            LateCancelHours = offer.LateCancelHours,
            NoResponseDays = offer.NoResponseDays,
            NoResponseRefundPct = offer.NoResponseRefundPct,
            NoResponseExpertPct = offer.NoResponseExpertPct,
            NoDeliveryRefundPct = offer.NoDeliveryRefundPct,
            ProblemDescription = RequiredText(problemDescription, "Problem description"),
            ExpectedOutcome = OptionalText(expectedOutcome, "Expected outcome"),
            AgreedContractVersion = contractVersion,
            DocumentType = offer.DocumentType,
            Dossier = dossier,
            PaymentDeadline = now + PaymentWindow,
            // The column is NOT NULL: latest possible deadline until payment sets the real one
            ResponseDeadline = now + PaymentWindow + ResponseWindow,
            CreatedAt = now,
            UpdatedAt = now,
        };

        var opened = ReviewStatusHistory.Record(
            reviewCase.Id,
            null,
            reviewCase.Status,
            requesterUserId,
            null,
            now
        );
        return (reviewCase, opened);
    }

    /// <summary>Not found (not forbidden) for anyone else, so other experts cannot probe case ids.</summary>
    public void EnsureExpert(Guid expertProfileId)
    {
        if (expertProfileId != ExpertProfileId)
        {
            throw WorkflowErrors.ReviewCaseNotFound();
        }
    }

    /// <summary>The client sees the case from the request; the expert only once it is paid.</summary>
    public void EnsureVisibleTo(Guid userId)
    {
        var visible =
            userId == RequesterUserId
            || (userId == ExpertUserId && !UnpaidStatuses.Contains(Status));
        if (!visible)
        {
            throw WorkflowErrors.ReviewCaseNotFound();
        }
    }

    public void EnsureRequester(Guid userId)
    {
        if (userId != RequesterUserId)
        {
            throw WorkflowErrors.ReviewCaseNotFound();
        }
    }

    /// <summary>The chat role of a party to this case; anyone else is told the case does not exist.</summary>
    public string ParticipantRoleOf(Guid userId)
    {
        if (userId == RequesterUserId)
        {
            return CaseParticipant.Client;
        }
        if (userId == ExpertUserId)
        {
            return CaseParticipant.Expert;
        }
        throw WorkflowErrors.ReviewCaseNotFound();
    }

    /// <summary>
    /// New messages are accepted from the expert's acceptance until the case ends, so an unpaid booking
    /// cannot be used for free questions.
    /// </summary>
    public void EnsureChatOpen()
    {
        if (
            Status
            is not (
                ReviewCaseStatus.InReview
                or ReviewCaseStatus.AwaitingUserInformation
                or ReviewCaseStatus.AwaitingAcceptance
                or ReviewCaseStatus.AwaitingFix
            )
        )
        {
            throw WorkflowErrors.ChatClosed(Status);
        }
    }

    private void EnsureStatus(string expected)
    {
        if (Status != expected)
        {
            throw WorkflowErrors.CaseStatusInvalid(Status);
        }
    }

    private void EnsureStep(string expected, DateTimeOffset? deadline, DateTimeOffset now)
    {
        EnsureStatus(expected);
        if (now >= deadline)
        {
            throw WorkflowErrors.DeadlinePassed();
        }
    }

    private ReviewStatusHistory MoveTo(
        string status,
        Guid? actorUserId,
        string? note,
        DateTimeOffset now
    )
    {
        var history = ReviewStatusHistory.Record(Id, Status, status, actorUserId, note, now);
        // A question cannot outlive its case: withdrawn, handed back or stopped closes it, with no one at fault
        if (
            Status == ReviewCaseStatus.AwaitingUserInformation
            && status != ReviewCaseStatus.InReview
        )
        {
            foreach (var request in InfoRequests)
            {
                request.Close();
            }
        }
        Status = status;
        UpdatedAt = now;
        return history;
    }

    // Hides contact details, so the parties cannot move the case off the platform; staff may give a hotline
    private static string RequiredText(string? value, string field, bool fromStaff = false)
    {
        var text = fromStaff ? value?.Trim() : ContactText.Hide(value?.Trim());
        if (string.IsNullOrEmpty(text) || text.Length > MaxTextLength)
        {
            throw WorkflowErrors.TextRequired(field, MaxTextLength);
        }
        return text;
    }

    private static string? OptionalText(string? value, string field, bool fromStaff = false)
    {
        var text = fromStaff ? value?.Trim() : ContactText.Hide(value?.Trim());
        if (text?.Length > MaxTextLength)
        {
            throw WorkflowErrors.TextTooLong(field, MaxTextLength);
        }
        return string.IsNullOrEmpty(text) ? null : text;
    }

    // The expert's copy of an AI draft: a json object, bounded like the draft itself
    private static bool IsJsonObject(string json)
    {
        if (json.Length > MaxContentLength)
        {
            return false;
        }
        try
        {
            using var document = JsonDocument.Parse(json);
            return document.RootElement.ValueKind == JsonValueKind.Object;
        }
        catch (JsonException)
        {
            return false;
        }
    }

    // Only text values: hiding inside the raw JSON broke it on an amount like 84500000000 (2026-12-23)
    private static string HideContactsInJson(string json)
    {
        var root = JsonNode.Parse(json);
        return HideContactsIn(root) ? root!.ToJsonString(RelaxedJson) : json;
    }

    private static readonly JsonSerializerOptions RelaxedJson = new()
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private static bool HideContactsIn(JsonNode? node)
    {
        var changed = false;
        if (node is JsonObject obj)
        {
            foreach (var (key, child) in obj.ToList())
            {
                changed |= HideContactsIn(child, hidden => obj[key] = hidden);
            }
        }
        else if (node is JsonArray array)
        {
            for (var i = 0; i < array.Count; i++)
            {
                var at = i;
                changed |= HideContactsIn(array[i], hidden => array[at] = hidden);
            }
        }
        return changed;
    }

    private static bool HideContactsIn(JsonNode? child, Action<string> replace)
    {
        if (child is not JsonValue value || !value.TryGetValue(out string? text))
        {
            return HideContactsIn(child);
        }
        var hidden = ContactText.Hide(text);
        if (hidden == text)
        {
            return false;
        }
        replace(hidden);
        return true;
    }
}
