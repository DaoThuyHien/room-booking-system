-- Existing issued links/processes keep their frozen period. New submissions use 8h.
ALTER TABLE booking_requests ALTER COLUMN confirmation_duration SET DEFAULT 'PT8H';
CREATE TABLE business_holidays (holiday_date DATE PRIMARY KEY,description VARCHAR(200) NOT NULL);
ALTER TABLE booking_requests ADD COLUMN review_started_at TIMESTAMPTZ,
 ADD COLUMN pdt_remind_at TIMESTAMPTZ, ADD COLUMN pdt_overdue_at TIMESTAMPTZ,
 ADD COLUMN pdt_reminded_at TIMESTAMPTZ, ADD COLUMN pdt_warned_at TIMESTAMPTZ;
CREATE TABLE pdt_sla_dispatch(request_id BIGINT PRIMARY KEY REFERENCES booking_requests(id),published BOOLEAN NOT NULL DEFAULT FALSE,process_key BIGINT);
-- Backfill only pending review; never modify approved calendars or reset confirmation tokens.
UPDATE booking_requests SET review_started_at=coalesce(confirmed_at,created_at) WHERE status='PENDING_REVIEW';
