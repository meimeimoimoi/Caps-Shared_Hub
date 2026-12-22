-- Export only record identifiers and timestamps for the approved case IDs.
\set ON_ERROR_STOP on
BEGIN READ ONLY;

WITH cases AS (
    SELECT unnest(string_to_array(:'case_ids', ',')::uuid[]) AS id
),
workflow AS (
    SELECT d.review_case_id AS "caseId", e."Id" AS "eventId", e."At" AS "at",
           EXISTS (
               SELECT FROM review.event_outbox q WHERE q.id = e."Id" AND q.sent_at IS NULL
           ) AS pending
    FROM review.dispute_file_event e
    JOIN review.review_dispute d ON d.id = e."DisputeId"
    JOIN cases c ON c.id = d.review_case_id
    WHERE e."Action" IN (
        'OPEN_REDACTED_SUMMARY', 'OPEN_IMAGE_PREVIEW', 'DENY_IMAGE_PREVIEW',
        'IMAGE_PREVIEW_READ_FAILED', 'ALLOW_ORIGINAL', 'DENY_ORIGINAL',
        'ORIGINAL_PREPARED', 'ORIGINAL_READ_FAILED', 'SERVER_WRITE_COMPLETED',
        'SEND_FAILED', 'SEND_INTERRUPTED'
    )
),
notification AS (
    SELECT a.entity_id AS "caseId", a.id AS "eventId", a.created_at AS "at"
    FROM notification.audit_log a
    JOIN cases c ON c.id = a.entity_id
    WHERE a.entity_type = 'REVIEW_CASE'
      AND a.service = 'workflow'
      AND a.action = 'SENSITIVE_REVIEW_ACCESS'
)
SELECT json_build_object(
    'workflow', COALESCE((SELECT json_agg(w) FROM workflow w), '[]'::json),
    'notification', COALESCE((SELECT json_agg(n) FROM notification n), '[]'::json)
);

COMMIT;
