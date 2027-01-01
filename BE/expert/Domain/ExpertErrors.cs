using Caps.Common.Domain;

namespace Caps.Expert.Domain;

/// <summary>Business error codes of the expert service; the FE relies on these codes.</summary>
public static class ExpertErrors
{
    public static AppException AgreementRequired() =>
        new(ErrorType.Forbidden, "AGREEMENT_REQUIRED", "Complete both expert agreements first.");

    public static AppException AgreementChanged() =>
        new(ErrorType.Conflict, "AGREEMENT_CHANGED", "Reload the documents before confirming.");

    public static AppException AgreementWait() =>
        new(ErrorType.Conflict, "AGREEMENT_WAIT", "Wait one minute before requesting a new code.");

    public static AppException AgreementCode() =>
        new(ErrorType.Validation, "AGREEMENT_CODE", "Invalid or expired confirmation code.");

    public static AppException AgreementUnavailable() =>
        new(ErrorType.Unavailable, "AGREEMENT_UNAVAILABLE", "Demo signing is unavailable.");

    public static AppException ApplicationNotFound() =>
        new(ErrorType.NotFound, "APPLICATION_NOT_FOUND", "Expert application not found.");

    public static AppException ApplicationLocked(string status) =>
        new(
            ErrorType.Conflict,
            "APPLICATION_LOCKED",
            $"Application cannot be changed while {status}."
        );

    public static AppException ReapplyTooEarly(DateTimeOffset allowedFrom) =>
        new(
            ErrorType.Conflict,
            "REAPPLY_TOO_EARLY",
            $"A new application is allowed from {allowedFrom:O}."
        );

    public static AppException InvalidPaging(int maxPageSize) =>
        new(
            ErrorType.Validation,
            "INVALID_PAGING",
            $"page must be at least 1 and pageSize between 1 and {maxPageSize}."
        );

    public static AppException InvalidField(string field) =>
        new(ErrorType.Validation, "INVALID_FIELD", $"Unknown expertise field: {field}.");

    public static AppException InvalidBirthDate() =>
        new(ErrorType.Validation, "INVALID_BIRTH_DATE", "Birth date is invalid.");

    public static AppException DeclarationRequired(string code) =>
        new(
            ErrorType.Validation,
            "DECLARATION_REQUIRED",
            $"Agree to the {code} statement before submitting."
        );

    public static AppException InvalidPhone() =>
        new(ErrorType.Validation, "INVALID_PHONE", "Use a Vietnamese phone number.");

    public static AppException ApplicantHasOpenCases(int count) =>
        new(
            ErrorType.Conflict,
            "APPLICANT_HAS_OPEN_CASES",
            $"{count} review case(s) you booked are still open; apply once they end."
        );

    public static AppException OpenCasesUnavailable() =>
        new(
            ErrorType.Unavailable,
            "OPEN_CASES_UNAVAILABLE",
            "Your review cases cannot be checked right now. Try again later."
        );

    public static AppException StaffCannotApply() =>
        new(
            ErrorType.Forbidden,
            "STAFF_CANNOT_APPLY",
            "Staff accounts cannot apply to become an expert."
        );

    public static AppException ContactRequired(string field) =>
        new(ErrorType.Validation, "CONTACT_REQUIRED", $"{field} is required.");

    public static AppException InvalidEvidenceCode() =>
        new(ErrorType.Validation, "INVALID_EVIDENCE_CODE", "Unknown evidence category.");

    public static AppException SupplementNotRequested() =>
        new(
            ErrorType.Validation,
            "SUPPLEMENT_NOT_REQUESTED",
            "Supplementary files are only accepted when more information is requested."
        );

    public static AppException EvidenceGroupNotRequested() =>
        new(
            ErrorType.Validation,
            "EVIDENCE_GROUP_NOT_REQUESTED",
            "This evidence group was not asked for more information."
        );

    public static AppException CompetencyNotRequested() =>
        new(
            ErrorType.Validation,
            "COMPETENCY_NOT_REQUESTED",
            "This competency was not asked for more information."
        );

    public static AppException EvidenceRequired() =>
        new(ErrorType.Validation, "EVIDENCE_REQUIRED", "File is required.");

    public static AppException InvalidHoldReason() =>
        new(
            ErrorType.Validation,
            "INVALID_HOLD_REASON",
            "Provide a reason of up to 500 characters."
        );

    public static AppException InvalidIdentityCase() =>
        new(ErrorType.Validation, "INVALID_IDENTITY_CASE", "Invalid preservation reference.");

    public static AppException IdentityHoldConflict() =>
        new(ErrorType.Conflict, "IDENTITY_HOLD_CONFLICT", "Check the version and active case.");

    public static AppException EvidenceInvalidUrl() =>
        new(
            ErrorType.Validation,
            "EVIDENCE_INVALID_URL",
            "Enter a public HTTP or HTTPS URL without credentials (at most 2048 characters)."
        );

    public static AppException EvidenceTooLarge() =>
        new(ErrorType.Validation, "EVIDENCE_TOO_LARGE", "File must be 10 MB or smaller.");

    public static AppException EvidenceInvalidType() =>
        new(
            ErrorType.Validation,
            "EVIDENCE_INVALID_TYPE",
            "Only PDF, PNG or JPG files are allowed."
        );

    public static AppException EvidenceLimit(int max) =>
        new(ErrorType.Conflict, "EVIDENCE_LIMIT", $"An application can hold at most {max} files.");

    public static AppException EvidenceNotFound() =>
        new(ErrorType.NotFound, "EVIDENCE_NOT_FOUND", "File not found.");

    public static AppException CvLimit() =>
        new(ErrorType.Conflict, "CV_LIMIT", "Keep one CV per application.");

    public static AppException CvChanged() =>
        new(ErrorType.Conflict, "CV_CHANGED", "Reload the application before replacing the CV.");

    public static AppException EvidenceDuplicate() =>
        new(ErrorType.Conflict, "EVIDENCE_DUPLICATE", "This file or link has already been added.");

    public static AppException IdentityMixed() =>
        new(
            ErrorType.Validation,
            "IDENTITY_MIXED",
            "Use both ID card sides or a passport, never both."
        );

    public static AppException IdentityKindInvalid() =>
        new(ErrorType.Validation, "IDENTITY_KIND_INVALID", "Unknown identity paper.");

    public static AppException IdentityStoreOnly() =>
        new(
            ErrorType.Validation,
            "IDENTITY_STORE_ONLY",
            "Upload identity papers (EV-01) in the identity section; files and links in EV-01 are not accepted."
        );

    public static AppException IdentityInvalidType() =>
        new(ErrorType.Validation, "IDENTITY_INVALID_TYPE", "Only PNG or JPG images are allowed.");

    public static AppException IdentityTooLarge() =>
        new(ErrorType.Validation, "IDENTITY_TOO_LARGE", "Image must be 5 MB or smaller.");

    public static AppException ResidenceNotRequested() =>
        new(
            ErrorType.Validation,
            "RESIDENCE_NOT_REQUESTED",
            "A residence paper is accepted only when the reviewer asks for it."
        );

    public static AppException IdentityStorageUnavailable() =>
        new(
            ErrorType.Unavailable,
            "IDENTITY_STORAGE_UNAVAILABLE",
            "Identity papers cannot be stored or opened securely right now; try again later."
        );

    public static AppException EvidenceLocked() =>
        new(ErrorType.Conflict, "EVIDENCE_LOCKED", "Submitted files cannot be removed.");

    public static AppException EmailNotVerified() =>
        new(
            ErrorType.Forbidden,
            "EMAIL_NOT_VERIFIED",
            "Verify your email address before changing your expert application."
        );

    public static AppException ApplicationIncomplete(IEnumerable<string> missing) =>
        new(
            ErrorType.Validation,
            "APPLICATION_INCOMPLETE",
            $"Missing required information: {string.Join(", ", missing)}."
        );

    public static AppException SupplementEmpty() =>
        new(
            ErrorType.Validation,
            "SUPPLEMENT_EMPTY",
            "Add an explanation or at least one new file."
        );

    public static AppException AlreadyEligible() =>
        new(
            ErrorType.Conflict,
            "ALREADY_ELIGIBLE",
            "Eligibility has already been confirmed; no new application is needed."
        );

    public static AppException ApplicationNotInReview(string status) =>
        new(
            ErrorType.Conflict,
            "APPLICATION_NOT_IN_REVIEW",
            $"Only submitted applications can be decided; this one is {status}."
        );

    public static AppException SelfReviewNotAllowed() =>
        new(
            ErrorType.Forbidden,
            "SELF_REVIEW_NOT_ALLOWED",
            "Reviewers cannot decide their own application."
        );

    // Same code as the workflow service: the one dispute admin never takes part in a case (document 09)
    public static AppException DisputeAdminCannotTakePart() =>
        new(
            ErrorType.Forbidden,
            "DISPUTE_ADMIN_CANNOT_TAKE_PART",
            "An account that settles disputes cannot become an expert."
        );

    public static AppException InvalidEligibilityCriteria() =>
        new(
            ErrorType.Validation,
            "INVALID_ELIGIBILITY_CRITERIA",
            "Give exactly one result for each of EV-01 to EV-06."
        );

    public static AppException InvalidEligibilityResult(string code) =>
        new(
            ErrorType.Validation,
            "INVALID_ELIGIBILITY_RESULT",
            $"Result of {code} must be PASS, FAIL or NEED_MORE_INFORMATION (NOT_APPLICABLE only where the policy allows it)."
        );

    public static AppException EligibilityNoteRequired(string code) =>
        new(
            ErrorType.Validation,
            "ELIGIBILITY_NOTE_REQUIRED",
            $"Explain the result of {code}: what is missing or why it is not met."
        );

    public static AppException ExperienceBelowMinimum(int minYears) =>
        new(
            ErrorType.Validation,
            "EXPERIENCE_BELOW_MINIMUM",
            $"EV-06 cannot pass: the declared experience is below {minYears} years."
        );

    public static AppException EligibilityRequired() =>
        new(
            ErrorType.Conflict,
            "ELIGIBILITY_REQUIRED",
            "Pass the eligibility review (Gate 1) before registering for a service."
        );

    public static AppException QualificationNotFound() =>
        new(ErrorType.NotFound, "QUALIFICATION_NOT_FOUND", "Service qualification not found.");

    public static AppException QualificationExists(string status) =>
        new(
            ErrorType.Conflict,
            "QUALIFICATION_EXISTS",
            $"This service already has a qualification that is {status}."
        );

    public static AppException QualificationLocked(string status) =>
        new(
            ErrorType.Conflict,
            "QUALIFICATION_LOCKED",
            $"Qualification cannot be changed while {status}."
        );

    public static AppException QualificationNotInReview(string status) =>
        new(
            ErrorType.Conflict,
            "QUALIFICATION_NOT_IN_REVIEW",
            $"Only qualifications in competency review can be decided; this one is {status}."
        );

    public static AppException QualificationNotPendingApproval(string status) =>
        new(
            ErrorType.Conflict,
            "QUALIFICATION_NOT_PENDING_APPROVAL",
            $"Only qualifications waiting for final approval can be decided; this one is {status}."
        );

    public static AppException FinalApproverIsReviewer() =>
        new(
            ErrorType.Forbidden,
            "FINAL_APPROVER_IS_REVIEWER",
            "The Gate 2 reviewer cannot also give the final approval."
        );

    public static AppException InvalidFinalApprovalDecision() =>
        new(
            ErrorType.Validation,
            "INVALID_FINAL_APPROVAL_DECISION",
            "Decision must be APPROVE or RETURN_FOR_REVIEW."
        );

    public static AppException FinalApprovalNoteRequired() =>
        new(
            ErrorType.Validation,
            "FINAL_APPROVAL_NOTE_REQUIRED",
            "Explain what must be reviewed again."
        );

    public static AppException ServiceNotApproved(string status) =>
        new(
            ErrorType.Conflict,
            "SERVICE_NOT_APPROVED",
            $"Only an approved service can be suspended; this one is {status}."
        );

    public static AppException ServiceNotSuspended(string status) =>
        new(
            ErrorType.Conflict,
            "SERVICE_NOT_SUSPENDED",
            $"Only a suspended service can be reinstated; this one is {status}."
        );

    public static AppException SuspensionNoteRequired() =>
        new(
            ErrorType.Validation,
            "SUSPENSION_NOTE_REQUIRED",
            "Give the reason for the suspension."
        );

    public static AppException ReinstateNoteRequired() =>
        new(
            ErrorType.Validation,
            "REINSTATE_NOTE_REQUIRED",
            "Give the reason for reopening the service."
        );

    public static AppException InvalidServiceAccessAction() =>
        new(
            ErrorType.Validation,
            "INVALID_SERVICE_ACCESS_ACTION",
            "Action must be SUSPEND or REINSTATE."
        );

    public static AppException PricingNotAllowed(string qualificationStatus) =>
        new(
            ErrorType.Forbidden,
            "PRICING_NOT_ALLOWED",
            $"Only experts approved for this service can price it; the service is {qualificationStatus}."
        );

    public static AppException ServiceNotFound() =>
        new(ErrorType.NotFound, "SERVICE_NOT_FOUND", "Service not found or not offered.");

    public static AppException DocumentTypeInvalid() =>
        new(
            ErrorType.Validation,
            "DOCUMENT_TYPE_INVALID",
            "Document type code is required, at most 64 characters."
        );

    public static AppException DocumentTypeNotOpen() =>
        new(
            ErrorType.Conflict,
            "DOCUMENT_TYPE_NOT_OPEN",
            "This document type does not exist or is not open for review yet."
        );

    public static AppException ExpertFieldMissing() =>
        new(
            ErrorType.Conflict,
            "EXPERT_FIELD_MISSING",
            "You do not cover the fields this document type needs."
        );

    public static AppException DocumentTypesUnavailable() =>
        new(
            ErrorType.Unavailable,
            "DOCUMENT_TYPES_UNAVAILABLE",
            "The document types cannot be read right now; try again later."
        );

    public static AppException PlatformFeeInvalid(int max) =>
        new(
            ErrorType.Validation,
            "PLATFORM_FEE_INVALID",
            $"Platform fee must be between 0 and {max} percent."
        );

    public static AppException LateRefundAboveHalfFee(int maxPercent) =>
        new(
            ErrorType.Validation,
            "LATE_REFUND_ABOVE_HALF_FEE",
            $"The late delivery refund may be at most half the platform fee ({maxPercent} percent)."
        );

    public static AppException LateRuleInvalid(int maxHours) =>
        new(
            ErrorType.Validation,
            "LATE_RULE_INVALID",
            $"Late hours must be 0 to {maxHours} with the cancel hours not below the penalty hours, and the penalty at most 100 percent."
        );

    public static AppException NoDeliveryRuleInvalid() =>
        new(
            ErrorType.Validation,
            "NO_DELIVERY_RULE_INVALID",
            "The refund when the expert never delivers must be 0 to 100 percent."
        );

    public static AppException NoResponseRuleInvalid(int maxDays) =>
        new(
            ErrorType.Validation,
            "NO_RESPONSE_RULE_INVALID",
            $"The no-response days must be 1 to {maxDays} working days, and the client's plus the expert's share at most 100 percent."
        );

    public static AppException PlatformFeeNotSet() =>
        new(
            ErrorType.RuleViolation,
            "PLATFORM_FEE_NOT_SET",
            "The platform fee of this service is not set yet, so it cannot be priced."
        );

    public static AppException FeeInvalid(long min, long max, long step) =>
        new(
            ErrorType.Validation,
            "FEE_INVALID",
            $"Fee must be between {min} and {max} VND, in steps of {step}."
        );

    public static AppException PlatformFeeTooSoon(int noticeDays, DateOnly earliest) =>
        new(
            ErrorType.Validation,
            "PLATFORM_FEE_TOO_SOON",
            $"A platform fee change must be announced {noticeDays} days ahead; it can take effect on {earliest:yyyy-MM-dd} at the earliest."
        );

    public static AppException PlatformFeeNotPending() =>
        new(
            ErrorType.Conflict,
            "PLATFORM_FEE_NOT_PENDING",
            "There is no pending platform fee change to cancel. Reload and try again."
        );

    public static AppException OfferingConflict() =>
        new(
            ErrorType.Conflict,
            "OFFERING_CONFLICT",
            "This service was changed at the same time. Reload and try again."
        );

    public static AppException CapacityInvalid(int max) =>
        new(ErrorType.Validation, "CAPACITY_INVALID", $"Capacity must be between 1 and {max}.");

    public static AppException ExpertNotFound() =>
        new(ErrorType.NotFound, "EXPERT_NOT_FOUND", "Expert not found.");

    public static AppException ExpertAccountCannotBook() =>
        new(
            ErrorType.Conflict,
            "EXPERT_ACCOUNT_CANNOT_BOOK",
            "An expert, or an account applying to be one, cannot book another expert."
        );

    public static AppException ExpertNotBookable() =>
        new(
            ErrorType.NotFound,
            "EXPERT_NOT_BOOKABLE",
            "The expert does not offer this service right now."
        );

    public static AppException ExpertAccountNotActive() =>
        new(
            ErrorType.Conflict,
            "EXPERT_ACCOUNT_NOT_ACTIVE",
            "The expert's account is locked or about to be locked, so it cannot take new cases."
        );

    public static AppException ExpertFull() =>
        new(ErrorType.Conflict, "EXPERT_FULL", "The expert has no free slot.");

    public static AppException CaseSlotConflict() =>
        new(
            ErrorType.Conflict,
            "CASE_SLOT_CONFLICT",
            "This review case already holds a slot of another expert."
        );

    public static AppException NewEvidenceRequired() =>
        new(
            ErrorType.Validation,
            "NEW_EVIDENCE_REQUIRED",
            "Upload new or updated competency evidence before sending a re-registration for review."
        );

    public static AppException InvalidCompetencyCriteria() =>
        new(
            ErrorType.Validation,
            "INVALID_COMPETENCY_CRITERIA",
            "Give exactly one result for each of C1 to C5."
        );

    public static AppException InvalidCompetencyResult(string code) =>
        new(
            ErrorType.Validation,
            "INVALID_COMPETENCY_RESULT",
            $"Result of {code} must be PASS, FAIL or NEED_MORE_INFORMATION."
        );

    public static AppException CompetencyNoteRequired(string code) =>
        new(
            ErrorType.Validation,
            "COMPETENCY_NOTE_REQUIRED",
            $"Write the assessment note for {code}."
        );

    public static AppException CompetencyEvidenceRequired(string code) =>
        new(
            ErrorType.Validation,
            "COMPETENCY_EVIDENCE_REQUIRED",
            $"Cite at least one file supporting the result of {code}."
        );

    public static AppException CompetencyEvidenceUnknown(string code) =>
        new(
            ErrorType.Validation,
            "COMPETENCY_EVIDENCE_UNKNOWN",
            $"A file cited for {code} does not belong to this qualification."
        );

    public static AppException MaterialChangeRequired(IEnumerable<string> criteria) =>
        new(
            ErrorType.Conflict,
            "MATERIAL_CHANGE_REQUIRED",
            $"Update your information or add new evidence for: {string.Join(", ", criteria)}."
        );

    public static AppException UnknownPolicySetting(string key) =>
        new(ErrorType.Validation, "UNKNOWN_POLICY_SETTING", $"Unknown policy setting: {key}.");

    public static AppException PolicySettingOutOfRange(string key, int min, int max) =>
        new(
            ErrorType.Validation,
            "POLICY_SETTING_OUT_OF_RANGE",
            $"{key} must be a whole number between {min} and {max}."
        );

    public static AppException PolicySettingStep(string key, int step) =>
        new(ErrorType.Validation, "POLICY_SETTING_STEP", $"{key} must be a multiple of {step}.");

    public static AppException PolicyReasonRequired() =>
        new(ErrorType.Validation, "POLICY_REASON_REQUIRED", "Give the reason for the change.");

    public static AppException PolicyReasonTooLong(int max) =>
        new(
            ErrorType.Validation,
            "POLICY_REASON_TOO_LONG",
            $"The reason can be at most {max} characters."
        );

    public static AppException PolicyExpectedValueRequired(string key) =>
        new(
            ErrorType.Validation,
            "POLICY_EXPECTED_VALUE_REQUIRED",
            $"Send the value of {key} you are changing from."
        );

    /// <summary>Someone else changed the value since it was read; nothing was saved.</summary>
    public static AppException PolicyRangeInverted(string minKey, string maxKey) =>
        new(
            ErrorType.Validation,
            "POLICY_RANGE_INVERTED",
            $"{minKey} may not be greater than {maxKey}."
        );

    public static AppException PolicyChanged(string key) =>
        new(
            ErrorType.Conflict,
            "POLICY_CHANGED",
            $"{key} was changed by someone else. Reload and try again."
        );

    /// <summary>Another reviewer holds the review; the caller reloads it to see who.</summary>
    public static AppException ReviewClaimed() =>
        new(
            ErrorType.Conflict,
            "REVIEW_CLAIMED",
            "Another reviewer is already working on this review."
        );

    /// <summary>The review returned to the queue or belongs to another reviewer; nothing was saved.</summary>
    public static AppException ReviewNotClaimed() =>
        new(
            ErrorType.Conflict,
            "REVIEW_NOT_CLAIMED",
            "Claim this review before deciding it; it is not yours or your claim has expired."
        );

    public static AppException ClaimReassignReasonRequired() =>
        new(
            ErrorType.Validation,
            "CLAIM_REASSIGN_REASON_REQUIRED",
            "Give the reason for handing the review to another reviewer."
        );

    public static AppException ClaimReassignReasonTooLong(int max) =>
        new(
            ErrorType.Validation,
            "CLAIM_REASSIGN_REASON_TOO_LONG",
            $"The reason can be at most {max} characters."
        );

    public static AppException InformationRequestLimit(int max) =>
        new(
            ErrorType.Conflict,
            "INFORMATION_REQUEST_LIMIT",
            $"More information has already been requested {max} times; decide with the evidence at hand."
        );

    public static AppException EvidenceCompetencyRequired() =>
        new(
            ErrorType.Validation,
            "EVIDENCE_COMPETENCY_REQUIRED",
            "Tie the file to at least one competency."
        );

    public static AppException InvalidCompetencyCode() =>
        new(ErrorType.Validation, "INVALID_COMPETENCY_CODE", "Unknown competency.");

    public static AppException CompetencyDescriptionTooLong(int max) =>
        new(
            ErrorType.Validation,
            "COMPETENCY_DESCRIPTION_TOO_LONG",
            $"The description can be at most {max} characters."
        );

    public static AppException CompetencyEvidenceMissing() =>
        new(
            ErrorType.Validation,
            "COMPETENCY_EVIDENCE_MISSING",
            "Add at least one file or link tied to a competency before submitting."
        );

    /// <summary>E7: each competency that failed needs a new file tied to it.</summary>
    public static AppException CompetencyNewEvidenceRequired(IEnumerable<string> competencies) =>
        new(
            ErrorType.Validation,
            "COMPETENCY_NEW_EVIDENCE_REQUIRED",
            $"Add new evidence for: {string.Join(", ", competencies)}."
        );

    public static AppException ReviewerNotFound() =>
        new(
            ErrorType.NotFound,
            "REVIEWER_NOT_FOUND",
            "Reviewer not found; they must open the review queue at least once."
        );

    public static AppException ScreeningNotFound() =>
        new(ErrorType.NotFound, "SCREENING_NOT_FOUND", "Screening run not found.");

    public static AppException ScreeningRunNotRetryable() =>
        new(
            ErrorType.Conflict,
            "SCREENING_RUN_NOT_RETRYABLE",
            "Only a failed or timed-out screening run can be retried."
        );

    public static AppException ScreeningPointNotFound() =>
        new(ErrorType.NotFound, "SCREENING_POINT_NOT_FOUND", "Screening point not found.");

    public static AppException ScreeningPointReasonRequired() =>
        new(
            ErrorType.Validation,
            "SCREENING_REASON_REQUIRED",
            "Provide a reason when marking a screening point as checked."
        );

    public static AppException ScreeningPointReasonTooLong(int max) =>
        new(
            ErrorType.Validation,
            "SCREENING_REASON_TOO_LONG",
            $"The reason can be at most {max} characters."
        );

    public static AppException InvalidScreeningPointAction() =>
        new(
            ErrorType.Validation,
            "INVALID_SCREENING_ACTION",
            "Action must be CHECKED, USED_FOR_SUPPLEMENT or REOPEN."
        );

    public static AppException ScreeningPointsUnresolved(int openCount) =>
        new(
            ErrorType.Conflict,
            "SCREENING_POINTS_UNRESOLVED",
            $"Resolve all {openCount} open screening points before deciding Gate 1."
        );

    public static AppException EvidenceGroupAssignNotAllowed() =>
        new(
            ErrorType.Validation,
            "EVIDENCE_GROUP_ASSIGN_NOT_ALLOWED",
            "Only supplementary evidence can be assigned to a criterion group."
        );

    public static AppException ViolationNotFound() =>
        new(ErrorType.NotFound, "VIOLATION_NOT_FOUND", "The violation was not found.");

    public static AppException ViolationAlreadyExcused() =>
        new(ErrorType.Conflict, "VIOLATION_ALREADY_EXCUSED", "The violation is already excused.");

    public static AppException ViolationNotExcusable() =>
        new(
            ErrorType.Conflict,
            "VIOLATION_NOT_EXCUSABLE",
            "An upheld complaint cannot be excused."
        );

    public static AppException ViolationExcuseReasonRequired() =>
        new(
            ErrorType.Validation,
            "VIOLATION_EXCUSE_REASON_REQUIRED",
            "Give the reason for the excuse."
        );

    public static AppException ViolationExcuseLimit(int max, int days) =>
        new(
            ErrorType.Conflict,
            "VIOLATION_EXCUSE_LIMIT",
            $"At most {max} violations can be excused within {days} days."
        );

    public static AppException ViolationExcuseAlreadyRequested() =>
        new(
            ErrorType.Conflict,
            "VIOLATION_EXCUSE_ALREADY_REQUESTED",
            "An excuse was already asked for this violation."
        );

    public static AppException ViolationExcuseRequestClosed(int days) =>
        new(
            ErrorType.Conflict,
            "VIOLATION_EXCUSE_REQUEST_CLOSED",
            $"An excuse can be asked within {days} days of the violation."
        );

    public static AppException ViolationExcuseNotRequested() =>
        new(
            ErrorType.Conflict,
            "VIOLATION_EXCUSE_NOT_REQUESTED",
            "There is no excuse request waiting."
        );

    public static AppException ViolationExcuseFileLimit(int max) =>
        new(ErrorType.Validation, "VIOLATION_EXCUSE_FILE_LIMIT", $"Attach at most {max} files.");

    public static AppException ViolationFileNotFound() =>
        new(ErrorType.NotFound, "VIOLATION_FILE_NOT_FOUND", "The file was not found.");

    public static AppException FieldNotInRegistration(string required) =>
        new(
            ErrorType.Validation,
            "FIELD_NOT_IN_REGISTRATION",
            $"The application only takes the field {required}; add other fields after approval."
        );

    public static AppException FieldChangeNotAllowed() =>
        new(
            ErrorType.Conflict,
            "FIELD_CHANGE_NOT_ALLOWED",
            "Fields can be changed once a service is approved."
        );

    public static AppException FieldAlreadyHeld(string field) =>
        new(ErrorType.Conflict, "FIELD_ALREADY_HELD", $"{field} is already on the profile.");

    public static AppException FieldRevokeReasonRequired() =>
        new(
            ErrorType.Validation,
            "FIELD_REVOKE_REASON_REQUIRED",
            "Say why the field is taken back."
        );

    public static AppException LastField() =>
        new(ErrorType.Conflict, "FIELD_LAST", "The profile keeps at least one field.");

    public static AppException FieldInUse(string field) =>
        new(ErrorType.Conflict, "FIELD_IN_USE", $"An approved service needs {field}.");

    public static AppException FieldChangePending(string field) =>
        new(ErrorType.Conflict, "FIELD_CHANGE_PENDING", $"{field} is part of an open request.");

    public static AppException FieldLimit(int max) =>
        new(
            ErrorType.Conflict,
            "FIELD_LIMIT",
            $"At most {max} fields, counting those under review; replace one instead."
        );

    public static AppException FieldChangeExplanationRequired() =>
        new(
            ErrorType.Validation,
            "FIELD_CHANGE_EXPLANATION_REQUIRED",
            "Describe the experience in this field."
        );

    public static AppException FieldChangeFileLimit(int max) =>
        new(ErrorType.Validation, "FIELD_CHANGE_FILE_LIMIT", $"Attach at most {max} files.");

    public static AppException FieldChangeNotFound() =>
        new(ErrorType.NotFound, "FIELD_CHANGE_NOT_FOUND", "The field request was not found.");

    public static AppException FieldChangeFileNotFound() =>
        new(ErrorType.NotFound, "FIELD_CHANGE_FILE_NOT_FOUND", "The file was not found.");

    public static AppException FieldChangeLocked(string status) =>
        new(
            ErrorType.Conflict,
            "FIELD_CHANGE_LOCKED",
            $"The field request is {status} and cannot take this action."
        );

    public static AppException FieldChangeUpdated() =>
        new(
            ErrorType.Conflict,
            "FIELD_CHANGE_UPDATED",
            "The expert sent more since you opened this request; read it again before deciding."
        );

    public static AppException FieldChangeOnHold() =>
        new(
            ErrorType.Conflict,
            "FIELD_CHANGE_ON_HOLD",
            "The expert is suspended; the request can be decided once they are active again."
        );

    public static AppException FieldChangeCriteriaInvalid(string codes) =>
        new(
            ErrorType.Validation,
            "FIELD_CHANGE_CRITERIA_INVALID",
            $"Give exactly one result for each of {codes}."
        );
}
