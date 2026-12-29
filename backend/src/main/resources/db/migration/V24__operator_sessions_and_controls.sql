ALTER TABLE auth_sessions ADD COLUMN renewable boolean NOT NULL DEFAULT false;

CREATE TABLE operator_room_locks (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_id bigint NOT NULL REFERENCES rooms,
    locked_by bigint NOT NULL REFERENCES users,
    locked_at timestamptz NOT NULL,
    reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 2000),
    expected_until timestamptz,
    prior_status text,
    unlocked_by bigint REFERENCES users,
    unlocked_at timestamptz,
    CHECK ((unlocked_at IS NULL) = (unlocked_by IS NULL))
);
CREATE UNIQUE INDEX operator_room_lock_open ON operator_room_locks(room_id) WHERE unlocked_at IS NULL;

ALTER TABLE room_equipment ADD COLUMN managed_actual_count integer CHECK (managed_actual_count BETWEEN 0 AND 999),
    ADD COLUMN managed_good_count integer CHECK (managed_good_count BETWEEN 0 AND 999),
    ADD COLUMN managed_damaged_count integer CHECK (managed_damaged_count BETWEEN 0 AND 999),
    ADD COLUMN managed_maintenance_count integer CHECK (managed_maintenance_count BETWEEN 0 AND 999),
    ADD COLUMN managed_at timestamptz,
    ADD CHECK (num_nonnulls(managed_actual_count,managed_good_count,managed_damaged_count,managed_maintenance_count,managed_at) IN (0,5)),
    ADD CHECK (managed_actual_count=managed_good_count+managed_damaged_count+managed_maintenance_count);
ALTER TABLE room_equipment_history DROP CONSTRAINT room_equipment_history_event_kind_check,
    ADD CHECK (event_kind IN ('CATALOG','INVENTORY','MANAGEMENT'));

CREATE TABLE booking_session_cancellations (
    session_id bigint PRIMARY KEY REFERENCES booking_sessions,
    request_id bigint NOT NULL REFERENCES booking_requests,
    actor_id bigint NOT NULL REFERENCES users,
    cancelled_at timestamptz NOT NULL,
    reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 2000),
    operation_id uuid NOT NULL
);
CREATE INDEX booking_session_cancellation_request ON booking_session_cancellations(request_id,operation_id);

-- A withdrawn anchor keeps its own history. The next available day can become
-- the new anchor for consecutive requests that have not yet been handed over.
CREATE OR REPLACE VIEW handover_slots AS
 SELECT h.session_id AS handover_id,s.id AS session_id,c.id AS calendar_id,c.room_id,c.active,
        s.start_at,c.end_at,c.occupancy_start_at
 FROM booking_handovers h JOIN booking_sessions anchor ON anchor.id=h.session_id
 JOIN booking_requests b ON b.id=anchor.request_id
 JOIN booking_sessions s ON s.request_id=b.id AND
    (s.id=h.session_id OR (b.booking_mode='CONSECUTIVE_DAYS' AND (h.status<>'WITHDRAWN' OR NOT EXISTS (SELECT FROM booking_session_cancellations x WHERE x.session_id=h.session_id)) AND s.start_at>anchor.start_at))
 JOIN room_calendar c ON c.request_id=b.id AND c.start_at=s.start_at AND c.kind='BOOKING';

CREATE FUNCTION mark_booking_completed_if_settled(booking bigint, as_of timestamptz) RETURNS boolean
LANGUAGE sql AS $$
 WITH inserted AS (
    INSERT INTO booking_request_completions(request_id,completed_at)
    SELECT booking,as_of WHERE EXISTS (
        SELECT FROM booking_sessions s JOIN room_use_sessions p ON p.session_id=s.id
        WHERE s.request_id=booking AND p.status='COMPLETED'
    ) AND NOT EXISTS (
        SELECT FROM booking_sessions s LEFT JOIN room_use_sessions p ON p.session_id=s.id
        LEFT JOIN booking_session_cancellations cancelled ON cancelled.session_id=s.id
        WHERE s.request_id=booking AND cancelled.session_id IS NULL
          AND (p.status IS NULL OR p.status NOT IN ('DAILY_CLOSED','COMPLETED'))
    )
    ON CONFLICT DO NOTHING RETURNING request_id
 )
 SELECT EXISTS(SELECT FROM inserted)
$$;

CREATE VIEW effective_room_equipment AS
 SELECT e.*,
     CASE WHEN latest.management THEN e.managed_actual_count ELSE e.actual_count END effective_actual_count,
     CASE WHEN latest.management THEN e.managed_good_count ELSE e.good_count END effective_good_count,
     CASE WHEN latest.management THEN e.managed_damaged_count ELSE e.damaged_count END effective_damaged_count,
     CASE WHEN latest.management THEN e.managed_maintenance_count ELSE e.maintenance_count END effective_maintenance_count,
     CASE WHEN latest.management THEN 'MANAGEMENT' WHEN e.inspected_at IS NOT NULL THEN 'INVENTORY'
          WHEN e.demo_catalog THEN 'CATALOG_DEFAULT' ELSE NULL END count_source
 FROM room_equipment e
 CROSS JOIN LATERAL (SELECT e.managed_at IS NOT NULL AND
     (e.inspected_at IS NULL OR e.managed_at>=e.inspected_at) management) latest;

-- The explicit history refresh keeps both IDs while rescheduling its inactive
-- sample calendar rows. Ordinary booking transactions still check immediately.
ALTER TABLE room_calendar ALTER CONSTRAINT room_calendar_request_id_start_at_booking_end_at_fkey
    DEFERRABLE INITIALLY IMMEDIATE;
