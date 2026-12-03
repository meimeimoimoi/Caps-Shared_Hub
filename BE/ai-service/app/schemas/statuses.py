from enum import StrEnum


class OperationStatus(StrEnum):
    SUCCESS = "SUCCESS"
    # A draft was produced but carries a blocking flag (unauthorized numbers, no valid AI content).
    NEEDS_REVIEW = "NEEDS_REVIEW"


class DocumentStatus(StrEnum):
    APPROVED = "APPROVED"
    EXPIRED = "EXPIRED"
    REVOKED = "REVOKED"
    ARCHIVED = "ARCHIVED"


class ScopeResult(StrEnum):
    IN_SCOPE = "IN_SCOPE"
    OUT_OF_SCOPE = "OUT_OF_SCOPE"


class AnswerStatus(StrEnum):
    ANSWERED = "ANSWERED"
    NEED_CLARIFICATION = "NEED_CLARIFICATION"
    REJECTED = "REJECTED"
