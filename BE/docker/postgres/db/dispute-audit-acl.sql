-- Run as the database administrator after both audit tables exist and automatic retention is off.
\set ON_ERROR_STOP on

BEGIN;

SELECT 'CREATE ROLE caps_audit_owner NOLOGIN'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'caps_audit_owner') \gexec

-- Owning either schema would let the service drop protected tables with DROP SCHEMA CASCADE.
ALTER SCHEMA review OWNER TO caps_audit_owner;
ALTER SCHEMA notification OWNER TO caps_audit_owner;
GRANT USAGE, CREATE ON SCHEMA review TO caps_workflow;
GRANT USAGE, CREATE ON SCHEMA notification TO caps_notification;

ALTER TABLE review.dispute_file_event OWNER TO caps_audit_owner;
ALTER TABLE notification.audit_log OWNER TO caps_audit_owner;

REVOKE ALL ON TABLE review.dispute_file_event FROM PUBLIC, caps_workflow, caps_notification;
REVOKE ALL ON TABLE notification.audit_log FROM PUBLIC, caps_workflow, caps_notification;
GRANT SELECT, INSERT ON TABLE review.dispute_file_event TO caps_workflow;
GRANT SELECT, INSERT ON TABLE notification.audit_log TO caps_notification;

DO $check$
DECLARE
    service_role name;
    audit_table regclass;
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'caps_audit_owner' AND rolcanlogin) THEN
        RAISE EXCEPTION 'The audit owner must not be a login role';
    END IF;

    FOREACH service_role IN ARRAY ARRAY['caps_workflow', 'caps_notification']::name[] LOOP
        IF pg_has_role(service_role, 'caps_audit_owner', 'MEMBER') OR EXISTS (
            SELECT FROM pg_database db WHERE db.datname = current_database()
              AND pg_has_role(service_role, db.datdba, 'MEMBER')
        ) THEN
            RAISE EXCEPTION 'Service role % can assume ownership privileges', service_role;
        END IF;

        FOREACH audit_table IN ARRAY ARRAY['review.dispute_file_event', 'notification.audit_log']::regclass[] LOOP
            IF has_any_column_privilege(service_role, audit_table, 'UPDATE')
               OR has_table_privilege(service_role, audit_table, 'DELETE, TRUNCATE, TRIGGER')
            THEN
                RAISE EXCEPTION 'Service role % has a write privilege beyond INSERT on %', service_role, audit_table;
            END IF;
        END LOOP;
    END LOOP;
END
$check$;

COMMIT;
