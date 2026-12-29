CREATE TABLE academic_teacher_accounts (
    user_id bigint PRIMARY KEY REFERENCES users(id),
    teacher_key varchar(64) NOT NULL UNIQUE REFERENCES academic_teachers(teacher_key)
);

ALTER TABLE users
    ALTER COLUMN email TYPE varchar(254),
    ALTER COLUMN full_name TYPE varchar(250),
    ALTER COLUMN user_code TYPE varchar(67),
    ADD COLUMN controlled_directory_password boolean NOT NULL DEFAULT false;
CREATE INDEX users_email_normalized ON users (lower(email));

ALTER TABLE email_outbox
    ALTER COLUMN to_email TYPE varchar(254),
    ALTER COLUMN subject TYPE text,
    ADD COLUMN centralized_delivery boolean NOT NULL DEFAULT false;

ALTER TABLE booking_session_cancellations DROP CONSTRAINT booking_session_cancellations_reason_check,
    ALTER COLUMN reason DROP NOT NULL,
    ADD COLUMN initiated_by_student boolean NOT NULL DEFAULT false,
    ADD CHECK ((initiated_by_student AND reason IS NULL) OR
        (NOT initiated_by_student AND reason IS NOT NULL AND length(trim(reason)) BETWEEN 1 AND 2000));

-- V15 applies this same lead to persisted P2 handover windows. Before an
-- approved or reanchored window exists, derive it from the scheduled start.
CREATE FUNCTION p2_reception_opens_at(starts timestamptz) RETURNS timestamptz
LANGUAGE sql IMMUTABLE STRICT AS $$ SELECT starts - interval '30 minutes' $$;
