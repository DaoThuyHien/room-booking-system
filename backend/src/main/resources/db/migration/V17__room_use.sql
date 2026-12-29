-- Keep the approved P1 bounds as the FK, separately from the effective calendar end.
ALTER TABLE room_calendar ADD COLUMN booking_end_at timestamptz;
UPDATE room_calendar SET booking_end_at=end_at WHERE request_id IS NOT NULL;
ALTER TABLE room_calendar DROP CONSTRAINT room_calendar_request_id_start_at_end_at_fkey,
    ADD FOREIGN KEY (request_id,start_at,booking_end_at) REFERENCES booking_sessions(request_id,start_at,end_at),
    ADD CHECK ((request_id IS NULL)=(booking_end_at IS NULL) AND
               (booking_end_at IS NULL OR booking_end_at<=end_at));
CREATE FUNCTION calendar_default_booking_end() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.request_id IS NOT NULL AND NEW.booking_end_at IS NULL THEN
        NEW.booking_end_at := NEW.end_at;
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER calendar_default_booking_end BEFORE INSERT ON room_calendar
    FOR EACH ROW EXECUTE FUNCTION calendar_default_booking_end();

CREATE OR REPLACE VIEW handover_slots AS
 SELECT h.session_id AS handover_id,s.id AS session_id,c.id AS calendar_id,c.room_id,c.active,
        s.start_at,c.end_at,c.occupancy_start_at
 FROM booking_handovers h JOIN booking_sessions anchor ON anchor.id=h.session_id
 JOIN booking_requests b ON b.id=anchor.request_id
 JOIN booking_sessions s ON s.request_id=b.id AND (s.id=h.session_id OR b.booking_mode='CONSECUTIVE_DAYS')
 JOIN room_calendar c ON c.request_id=b.id AND c.start_at=s.start_at AND c.kind='BOOKING';

CREATE TABLE room_use_sessions (
    session_id bigint PRIMARY KEY REFERENCES booking_sessions(id),
    handover_id bigint NOT NULL REFERENCES handover_records(session_id),
    calendar_id bigint NOT NULL UNIQUE REFERENCES room_calendar(id),
    room_id bigint NOT NULL REFERENCES rooms(id),
    started_at timestamptz NOT NULL,
    status text NOT NULL CHECK (status IN ('IN_USE','SUSPENDED','AWAITING_HANDOVER',
        'RETURN_PENDING_INSPECTION','DAILY_CLOSED')),
    ended_at timestamptz,
    process_key bigint UNIQUE,
    start_published_at timestamptz,
    CHECK ((ended_at IS NOT NULL) = (status IN ('RETURN_PENDING_INSPECTION','DAILY_CLOSED')))
);

CREATE TABLE room_use_incidents (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    session_id bigint NOT NULL REFERENCES room_use_sessions(session_id),
    room_id bigint NOT NULL REFERENCES rooms(id),
    reported_by bigint NOT NULL REFERENCES users(id),
    reported_at timestamptz NOT NULL,
    report text NOT NULL,
    status text NOT NULL CHECK (status IN ('REPORTED','MINOR','RESOLVED','STOPPED','LOCKED',
        'PROPOSED','AWAITING_HANDOVER','RELOCATED','ENDED_EARLY')),
    inspection text,
    response text,
    equipment_condition text,
    proposed_room_id bigint REFERENCES rooms(id)
);

CREATE TABLE room_use_safety_holds (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    incident_id bigint NOT NULL UNIQUE REFERENCES room_use_incidents(id),
    room_id bigint NOT NULL REFERENCES rooms(id),
    prior_status text NOT NULL,
    stopped_at timestamptz NOT NULL,
    locked_at timestamptz,
    cleared_at timestamptz
);
CREATE UNIQUE INDEX room_use_open_hold ON room_use_safety_holds(room_id) WHERE cleared_at IS NULL;
CREATE TABLE room_use_affected_bookings (
    incident_id bigint REFERENCES room_use_incidents(id),
    calendar_id bigint REFERENCES room_calendar(id),
    request_id bigint NOT NULL REFERENCES booking_requests(id),
    start_at timestamptz NOT NULL,
    end_at timestamptz NOT NULL,
    PRIMARY KEY (incident_id,calendar_id)
);
CREATE TABLE room_use_transfers (
    incident_id bigint PRIMARY KEY REFERENCES room_use_incidents(id),
    from_room_id bigint NOT NULL REFERENCES rooms(id),
    to_room_id bigint NOT NULL REFERENCES rooms(id),
    reserved_at timestamptz NOT NULL,
    old_occupancy_start_at timestamptz,
    handed_over_at timestamptz,
    staff_id bigint REFERENCES users(id),
    inspection jsonb
);

CREATE TABLE room_use_returns (
    session_id bigint PRIMARY KEY REFERENCES room_use_sessions(session_id),
    room_id bigint NOT NULL REFERENCES rooms(id),
    actor_id bigint NOT NULL REFERENCES users(id),
    submitted_at timestamptz NOT NULL,
    effective_end_at timestamptz NOT NULL,
    actual_end_at timestamptz NOT NULL,
    incident_id bigint REFERENCES room_use_incidents(id),
    evidence_note text,
    photo_media_type text,
    photo bytea,
    workflow_ready_at timestamptz,
    CHECK ((photo IS NOT NULL AND photo_media_type IS NOT NULL) OR incident_id IS NOT NULL)
);

CREATE TABLE room_use_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    session_id bigint NOT NULL REFERENCES room_use_sessions(session_id),
    operation_id uuid NOT NULL,
    actor_id bigint REFERENCES users(id),
    occurred_at timestamptz NOT NULL,
    kind text NOT NULL,
    fingerprint text NOT NULL,
    message_name text NOT NULL,
    outcome text NOT NULL,
    details jsonb NOT NULL,
    published_at timestamptz,
    handled_at timestamptz,
    UNIQUE (session_id,operation_id)
);
CREATE INDEX room_use_events_pending ON room_use_events(session_id,id) WHERE handled_at IS NULL;

-- Keep the existing P1/P2 checks beneath the immediate safety barrier.
ALTER FUNCTION p1_room_reason(rooms,timestamptz,timestamptz,integer,bigint,boolean)
    RENAME TO p1_room_reason_before_p3;
CREATE FUNCTION p1_room_reason(r rooms, slot_start timestamptz, slot_end timestamptz,
                               attendance integer, ignore_request bigint, needs_loan boolean)
RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN EXISTS (
        SELECT FROM room_use_safety_holds h WHERE h.room_id=r.id AND h.cleared_at IS NULL
    ) THEN 'Phòng đang có sự cố an toàn, chưa thể sử dụng.'
    ELSE p1_room_reason_before_p3(r,slot_start,slot_end,attendance,ignore_request,needs_loan) END
$$;

CREATE FUNCTION p3_seed(only_handover bigint, as_of timestamptz) RETURNS void LANGUAGE sql AS $$
    INSERT INTO room_use_sessions(session_id,handover_id,calendar_id,room_id,started_at,status)
    SELECT s.session_id,s.handover_id,s.calendar_id,s.room_id,
           greatest(s.start_at,coalesce(a.opened_at,r.handed_over_at)),'IN_USE'
    FROM handover_slots s
    JOIN booking_handovers h ON h.session_id=s.handover_id
    JOIN handover_records r ON r.session_id=s.handover_id
    JOIN booking_sessions bs ON bs.id=s.session_id
    JOIN booking_requests b ON b.id=bs.request_id
    LEFT JOIN handover_daily_access a ON a.session_id=s.session_id
    WHERE h.status='IN_USE' AND b.status='APPROVED' AND s.active AND s.start_at<=as_of
      AND (only_handover IS NULL OR s.handover_id=only_handover)
      AND (s.session_id=s.handover_id OR a.opened_at IS NOT NULL) AND a.closed_at IS NULL
    ON CONFLICT (session_id) DO NOTHING
$$;

-- P2 checks this barrier at handover, including when the next booking already exists.
CREATE FUNCTION p3_uninspected_use(room bigint, except_session bigint, as_of timestamptz)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (SELECT FROM room_use_sessions p
    WHERE p.room_id=room AND p.session_id<>except_session AND p.started_at<=as_of
      AND p.status<>'DAILY_CLOSED')
$$;
CREATE INDEX room_use_room ON room_use_sessions(room_id,started_at) WHERE status<>'DAILY_CLOSED';
