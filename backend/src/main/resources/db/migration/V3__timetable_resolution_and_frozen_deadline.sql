-- Preserve source conflict snapshots; a resolution only installs a safe teaching occurrence.
ALTER TABLE timetable_conflicts
 ADD COLUMN resolved_by BIGINT REFERENCES users(id),
 ADD COLUMN resolved_at TIMESTAMPTZ,
 ADD COLUMN resolution_note VARCHAR(2000),
 ADD COLUMN resolved_calendar_id BIGINT UNIQUE REFERENCES room_calendar(id),
 ADD COLUMN resolution_payload_hash VARCHAR(64),
 ADD CONSTRAINT resolution_complete CHECK(status<>'RESOLVED' OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL AND resolution_note IS NOT NULL AND resolved_calendar_id IS NOT NULL));
-- Freeze the confirmation period at submission, including requests queued during broker outages.
-- Existing requests were made with the default 12-hour policy; issued tokens remain the authority for rotations.
ALTER TABLE booking_requests ADD COLUMN confirmation_duration VARCHAR(40) NOT NULL DEFAULT 'PT12H';
