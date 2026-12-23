using Caps.Common.Domain;

namespace Caps.Billing.Domain;

/// <summary>Business error codes of the billing service; the FE relies on these codes.</summary>
public static class BillingErrors
{
    public static AppException InvalidPaging(int maxPageSize) =>
        new(
            ErrorType.Validation,
            "INVALID_PAGING",
            $"page must be at least 1 and pageSize between 1 and {maxPageSize}."
        );

    public static AppException InvalidDateRange(int maxDays) =>
        new(
            ErrorType.Validation,
            "INVALID_DATE_RANGE",
            $"to must not be before from, and the range is at most {maxDays} days."
        );

    public static AppException InvalidBankAccount(string field) =>
        new(ErrorType.Validation, "INVALID_BANK_ACCOUNT", $"Invalid bank account field: {field}.");

    public static AppException BankAccountNotFound() =>
        new(ErrorType.NotFound, "BANK_ACCOUNT_NOT_FOUND", "Bank account not found.");

    public static AppException BankAccountDuplicate() =>
        new(ErrorType.Conflict, "BANK_ACCOUNT_DUPLICATE", "This bank account is already linked.");

    public static AppException BankAccountLimit(int max) =>
        new(
            ErrorType.Conflict,
            "BANK_ACCOUNT_LIMIT",
            $"At most {max} bank accounts can be linked."
        );

    public static AppException BankAccountAlreadyReviewed() =>
        new(
            ErrorType.Conflict,
            "BANK_ACCOUNT_ALREADY_REVIEWED",
            "This bank account has already been verified or rejected."
        );

    public static AppException BankAccountSelfReview() =>
        new(
            ErrorType.Forbidden,
            "BANK_ACCOUNT_SELF_REVIEW",
            "Staff cannot review their own bank account."
        );

    public static AppException BankAccountNumberUnavailable() =>
        new(
            ErrorType.Conflict,
            "BANK_ACCOUNT_NUMBER_UNAVAILABLE",
            "The stored bank account number cannot be decrypted; the user must link the bank account again."
        );

    public static AppException InvalidAmount() =>
        new(ErrorType.Validation, "INVALID_AMOUNT", "Amount must be positive.");

    public static AppException InvalidTopupAmount(long min, long max) =>
        new(
            ErrorType.Validation,
            "INVALID_TOPUP_AMOUNT",
            $"Top-up amount must be between {min} and {max} VND."
        );

    public static AppException PaymentUnavailable() =>
        new(
            ErrorType.Unavailable,
            "PAYMENT_UNAVAILABLE",
            "The payment provider is not available right now."
        );

    public static AppException PaymentConflict() =>
        new(ErrorType.Conflict, "PAYMENT_CONFLICT", "Could not start the payment, please retry.");

    public static AppException InvalidWebhookSignature() =>
        new(
            ErrorType.Validation,
            "INVALID_WEBHOOK_SIGNATURE",
            "The payment notification is malformed or its signature is invalid."
        );

    public static AppException PaymentNotFound() =>
        new(ErrorType.NotFound, "PAYMENT_NOT_FOUND", "Payment not found.");

    public static AppException PaymentAlreadySucceeded() =>
        new(ErrorType.Conflict, "PAYMENT_ALREADY_SUCCEEDED", "The payment has already succeeded.");

    public static AppException InsufficientCredits() =>
        new(ErrorType.Conflict, "INSUFFICIENT_CREDITS", "The wallet balance is not enough.");

    public static AppException CasePaymentPending() =>
        new(
            ErrorType.Conflict,
            "CASE_PAYMENT_PENDING",
            "The case fee has not been received from PayOS yet."
        );

    public static AppException EscrowNotFound() =>
        new(ErrorType.NotFound, "ESCROW_NOT_FOUND", "No escrow exists for this review case.");

    public static AppException EscrowAlreadyExists() =>
        new(
            ErrorType.Conflict,
            "ESCROW_ALREADY_EXISTS",
            "Credits are already held for this review case."
        );

    public static AppException EscrowNotHeld() =>
        new(ErrorType.Conflict, "ESCROW_NOT_HELD", "The escrow has already been settled.");

    public static AppException SettlementMismatch() =>
        new(
            ErrorType.Validation,
            "SETTLEMENT_MISMATCH",
            "Refund, platform fee and payout must be non-negative and add up to the held amount."
        );

    public static AppException SettlementExpertMismatch() =>
        new(
            ErrorType.Conflict,
            "SETTLEMENT_EXPERT_MISMATCH",
            "The expert does not match the one this case already pays."
        );

    public static AppException InvalidPlatformFee() =>
        new(
            ErrorType.Validation,
            "INVALID_PLATFORM_FEE",
            "The platform fee must be between 0 and 100 percent."
        );

    public static AppException PaymentAmountMismatch() =>
        new(
            ErrorType.Conflict,
            "PAYMENT_AMOUNT_MISMATCH",
            "The paid amount does not match the payment."
        );

    public static AppException PayoutNotFound() =>
        new(ErrorType.NotFound, "PAYOUT_NOT_FOUND", "Payout not found.");

    public static AppException PayoutNotTransferable() =>
        new(
            ErrorType.Conflict,
            "PAYOUT_NOT_TRANSFERABLE",
            "The payout is already being transferred or has been paid."
        );

    /// <summary>The new split gives someone less than was already sent to them; money sent is never taken back.</summary>
    public static AppException PayoutAlreadySent() =>
        new(
            ErrorType.Conflict,
            "PAYOUT_ALREADY_SENT",
            "More than this share was already sent and money sent is never taken back; choose a split that gives at least that much."
        );

    public static AppException PayoutNoBankAccount() =>
        new(
            ErrorType.Conflict,
            "PAYOUT_NO_BANK_ACCOUNT",
            "The expert has no bank account to receive this payout."
        );

    public static AppException PayoutAccountNotVerified() =>
        new(
            ErrorType.Conflict,
            "PAYOUT_ACCOUNT_NOT_VERIFIED",
            "The expert's bank account has not been verified by staff."
        );

    public static AppException PayoutOnHold(DateTimeOffset until) =>
        new(
            ErrorType.Conflict,
            "PAYOUT_ON_HOLD",
            $"The payout is held until {until:O} and cannot be sent before then."
        );

    public static AppException PayoutAttemptsExhausted(int max) =>
        new(
            ErrorType.Conflict,
            "PAYOUT_ATTEMPTS_EXHAUSTED",
            $"The payout failed {max} times; the expert must link another verified bank account."
        );

    public static AppException PayoutInsufficientBalance(long balance) =>
        new(
            ErrorType.Conflict,
            "PAYOUT_INSUFFICIENT_BALANCE",
            $"The PayOS payout account holds {balance} VND, less than this payout."
        );

    public static AppException PayoutHeld(DateTimeOffset reviewBy) =>
        new(
            ErrorType.Conflict,
            "PAYOUT_HELD",
            $"The payout is on hold for review until {reviewBy:O}."
        );

    public static AppException PayoutUnderReview() =>
        new(
            ErrorType.Conflict,
            "PAYOUT_UNDER_REVIEW",
            "An admin is reviewing how the case ended; nothing is sent until the decision."
        );

    public static AppException PayoutAmountMismatch(long expected) =>
        new(
            ErrorType.Validation,
            "PAYOUT_AMOUNT_MISMATCH",
            $"The amount entered does not match the payout ({expected} VND)."
        );

    public static AppException PayoutManualInvalid() =>
        new(
            ErrorType.Validation,
            "PAYOUT_MANUAL_INVALID",
            "The transfer time must be between when the payout was ordered and now."
        );

    public static AppException PayoutBankRefUsed() =>
        new(
            ErrorType.Conflict,
            "PAYOUT_BANK_REF_USED",
            "This bank transaction id already confirms another payout."
        );

    public static AppException PayoutChannelAvailable() =>
        new(
            ErrorType.Conflict,
            "PAYOUT_CHANNEL_AVAILABLE",
            "The PayOS payout channel is configured; send the payout through it."
        );

    public static AppException PayoutExportRangeInvalid(int maxDays) =>
        new(
            ErrorType.Validation,
            "PAYOUT_EXPORT_RANGE_INVALID",
            $"The export range must end after it starts and span at most {maxDays} days."
        );

    public static AppException PayoutNotHeld() =>
        new(ErrorType.Conflict, "PAYOUT_NOT_HELD", "The payout is not on hold.");

    public static AppException PayoutHoldInvalid(int maxDays) =>
        new(
            ErrorType.Validation,
            "PAYOUT_HOLD_INVALID",
            $"A hold needs a reason of at least 10 characters and a review within 1 to {maxDays} days; past 30 days in all it also needs a request from an authority or both parties' agreement."
        );

    public static AppException AiCreditHoldNotFound() =>
        new(
            ErrorType.NotFound,
            "AI_CREDIT_HOLD_NOT_FOUND",
            "No held credit exists for this AI usage."
        );

    public static AppException AiCreditHoldConflict() =>
        new(
            ErrorType.Conflict,
            "AI_CREDIT_HOLD_CONFLICT",
            "Credits are already held for this AI usage with different parameters."
        );

    public static AppException AiCreditHoldClosed() =>
        new(
            ErrorType.Conflict,
            "AI_CREDIT_HOLD_CLOSED",
            "The held credits for this AI usage have already been captured or released."
        );
}
