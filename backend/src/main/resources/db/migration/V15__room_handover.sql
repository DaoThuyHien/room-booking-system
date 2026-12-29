-- The scheduled bounds remain the booking_sessions foreign key. Actual occupancy
-- may start early, or later when the remaining time is moved to a replacement.
ALTER TABLE room_calendar ADD COLUMN occupancy_start_at timestamptz;
ALTER TABLE room_calendar ADD CHECK (occupancy_start_at IS NULL OR
    (kind='BOOKING' AND occupancy_start_at<end_at));
ALTER TABLE room_calendar ADD CONSTRAINT room_calendar_actual_occupancy
    EXCLUDE USING gist (room_id WITH =,tstzrange(coalesce(occupancy_start_at,start_at),occupied_until,'[)') WITH &&)
    WHERE (active);
DO $$
DECLARE constraint_name text;
BEGIN
    SELECT conname INTO STRICT constraint_name FROM pg_constraint
    WHERE conrelid='room_calendar'::regclass AND contype='x' AND conname<>'room_calendar_actual_occupancy';
    EXECUTE format('ALTER TABLE room_calendar DROP CONSTRAINT %I',constraint_name);
END $$;

CREATE OR REPLACE VIEW p1_calendar AS
 SELECT id,room_id,request_id,kind AS source_type,kind,title,coalesce(occupancy_start_at,start_at) AS start_at,
        end_at,occupied_until,CASE WHEN active THEN 'ACTIVE' ELSE 'CANCELLED' END AS status,active
 FROM room_calendar
 UNION ALL
 SELECT -id,room_id,NULL::bigint,'OFFICIAL_TIMETABLE','TEACHING',title,start_at,end_at,
        end_at + interval '15 minutes','ACTIVE',true FROM academic_occurrences;

CREATE OR REPLACE FUNCTION p1_room_reason(r rooms, slot_start timestamptz, slot_end timestamptz,
                                attendance integer, ignore_request bigint, needs_loan boolean)
RETURNS text LANGUAGE sql STABLE AS $$
 SELECT CASE
 WHEN NOT r.listed THEN 'Địa điểm thuộc danh mục cũ.'
 WHEN r.status='MAINTENANCE' THEN 'Phòng đang bảo trì.'
 WHEN r.status='LOCKED' THEN 'Phòng bị khóa, không đủ điều kiện sử dụng.'
 WHEN r.capacity<attendance THEN 'Số người tham dự vượt sức chứa của phòng.'
 WHEN r.catalog_source='CSV' AND needs_loan AND NOT r.loan_authorized
   THEN 'Địa điểm chưa được phép đăng ký mượn.'
 WHEN EXISTS (SELECT FROM p1_calendar c WHERE c.active AND c.room_id=r.id AND c.kind='BOOKING'
               AND (ignore_request IS NULL OR c.request_id IS DISTINCT FROM ignore_request)
               AND c.start_at < slot_end + interval '15 minutes' AND c.occupied_until > slot_start)
   THEN 'Trùng lịch mượn phòng hoặc khoảng đệm 15 phút.'
 WHEN EXISTS (SELECT FROM p1_calendar c WHERE c.active AND c.room_id=r.id AND c.kind<>'BOOKING'
               AND c.start_at < slot_end + interval '15 minutes' AND c.occupied_until > slot_start)
   THEN 'Trùng lịch học hoặc khoảng đệm 15 phút.'
 END
$$;

CREATE TABLE booking_handovers (
    session_id bigint PRIMARY KEY REFERENCES booking_sessions(id),
    original_room_id bigint NOT NULL REFERENCES rooms(id),
    opens_at timestamptz NOT NULL,
    deadline_at timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','INCIDENT','HANDED_OVER','IN_USE','FAILED','OVERDUE','WITHDRAWN')),
    proposed_room_id bigint REFERENCES rooms(id),
    failure_reason text,
    notified_at timestamptz,
    ended_at timestamptz,
    start_published boolean NOT NULL DEFAULT false,
    result_published boolean NOT NULL DEFAULT false,
    process_key bigint UNIQUE
);
CREATE TABLE handover_records (
    session_id bigint PRIMARY KEY REFERENCES booking_handovers(session_id),
    staff_id bigint NOT NULL REFERENCES users(id),
    recipient_user_id bigint NOT NULL REFERENCES users(id),
    recipient_name text NOT NULL,
    actual_room_id bigint NOT NULL REFERENCES rooms(id),
    handed_over_at timestamptz NOT NULL,
    inspection jsonb NOT NULL
);
CREATE TABLE handover_authorizations (
    session_id bigint PRIMARY KEY REFERENCES booking_handovers(session_id),
    recipient_user_id bigint NOT NULL REFERENCES users(id),
    authorized_by bigint NOT NULL REFERENCES users(id),
    authorized_at timestamptz NOT NULL
);
CREATE TABLE handover_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    session_id bigint NOT NULL REFERENCES booking_handovers(session_id),
    event_key text NOT NULL,
    actor_id bigint REFERENCES users(id),
    occurred_at timestamptz NOT NULL,
    kind text NOT NULL,
    details jsonb NOT NULL,
    UNIQUE (session_id,event_key)
);
CREATE TABLE handover_incidents (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    session_id bigint NOT NULL REFERENCES booking_handovers(session_id),
    room_id bigint NOT NULL REFERENCES rooms(id),
    detail text NOT NULL,
    repair_possible boolean NOT NULL,
    resolved_at timestamptz,
    resolved_by bigint REFERENCES users(id)
);
CREATE UNIQUE INDEX open_handover_incident ON handover_incidents(session_id,room_id) WHERE resolved_at IS NULL;
CREATE INDEX handover_incidents_room ON handover_incidents(room_id) WHERE resolved_at IS NULL;
CREATE TABLE handover_prior_checks (
    calendar_id bigint PRIMARY KEY REFERENCES room_calendar(id),
    staff_id bigint NOT NULL REFERENCES users(id),
    checked_at timestamptz NOT NULL,
    note text NOT NULL
);
CREATE TABLE handover_daily_access (
    handover_id bigint NOT NULL REFERENCES booking_handovers(session_id),
    session_id bigint PRIMARY KEY REFERENCES booking_sessions(id),
    opened_at timestamptz NOT NULL,
    opened_by bigint NOT NULL REFERENCES users(id),
    closed_at timestamptz,
    closed_by bigint REFERENCES users(id),
    CHECK ((closed_at IS NULL) = (closed_by IS NULL))
);

-- P1 calls this in the same transaction as approval. Reconciliation uses a
-- cutoff so old expired approvals do not get retrospectively cancelled.
CREATE FUNCTION p2_seed(only_request bigint, as_of timestamptz) RETURNS void LANGUAGE sql AS $$
 INSERT INTO booking_handovers(session_id,original_room_id,opens_at,deadline_at)
 SELECT s.id,b.room_id,s.start_at-interval '30 minutes',s.start_at+interval '30 minutes'
 FROM booking_requests b JOIN booking_sessions s ON s.request_id=b.id
 JOIN room_calendar c ON c.request_id=b.id AND c.start_at=s.start_at AND c.active AND c.kind='BOOKING'
 WHERE b.status='APPROVED' AND (only_request IS NULL OR b.id=only_request)
   AND (only_request IS NOT NULL OR s.start_at+interval '30 minutes'>=as_of)
   AND (b.booking_mode<>'CONSECUTIVE_DAYS' OR s.start_at=b.start_at)
 ON CONFLICT (session_id) DO NOTHING;
$$;

CREATE VIEW handover_slots AS
 SELECT h.session_id AS handover_id, s.id AS session_id,c.id AS calendar_id,c.room_id,c.active,
        s.start_at,s.end_at,c.occupancy_start_at
 FROM booking_handovers h JOIN booking_sessions anchor ON anchor.id=h.session_id
 JOIN booking_requests b ON b.id=anchor.request_id
 JOIN booking_sessions s ON s.request_id=b.id AND (s.id=h.session_id OR b.booking_mode='CONSECUTIVE_DAYS')
 JOIN room_calendar c ON c.request_id=b.id AND c.start_at=s.start_at AND c.kind='BOOKING';
