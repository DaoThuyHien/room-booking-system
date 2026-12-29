ALTER TABLE booking_requests ADD COLUMN illustration_key text UNIQUE;
ALTER TABLE room_use_sessions
    DROP CONSTRAINT room_use_sessions_status_check,
    DROP CONSTRAINT room_use_sessions_check,
    ADD CHECK (status IN ('IN_USE','SUSPENDED','AWAITING_HANDOVER',
                          'RETURN_PENDING_INSPECTION','DAILY_CLOSED','COMPLETED')),
    ADD CHECK ((ended_at IS NOT NULL) = (status IN ('RETURN_PENDING_INSPECTION','DAILY_CLOSED','COMPLETED')));

CREATE TABLE room_return_inspections (
    session_id bigint PRIMARY KEY REFERENCES room_use_returns(session_id),
    checked_by bigint NOT NULL REFERENCES users(id),
    checked_at timestamptz NOT NULL,
    room_condition text NOT NULL,
    room_safe boolean NOT NULL,
    equipment jsonb NOT NULL,
    abnormality text,
    follow_up text,
    confirmed_by bigint REFERENCES users(id),
    confirmed_at timestamptz,
    completed_at timestamptz,
    CHECK ((confirmed_at IS NULL) = (confirmed_by IS NULL)),
    CHECK (confirmed_at IS NULL OR confirmed_at >= checked_at),
    CHECK (completed_at IS NULL OR (confirmed_at IS NOT NULL AND completed_at >= confirmed_at))
);
CREATE TABLE room_return_workflows (
    session_id bigint PRIMARY KEY REFERENCES room_use_returns(session_id),
    process_key bigint UNIQUE,
    start_published boolean NOT NULL DEFAULT false,
    inspection_published boolean NOT NULL DEFAULT false,
    confirmation_published boolean NOT NULL DEFAULT false
);
CREATE TABLE room_return_operations (
    session_id bigint REFERENCES room_use_returns(session_id),
    operation_id uuid,
    actor_id bigint NOT NULL REFERENCES users(id),
    kind text NOT NULL,
    fingerprint text NOT NULL,
    occurred_at timestamptz NOT NULL,
    details jsonb NOT NULL,
    PRIMARY KEY (session_id,operation_id)
);
CREATE TABLE room_return_safety_blocks (
    session_id bigint PRIMARY KEY REFERENCES room_return_inspections(session_id),
    room_id bigint NOT NULL REFERENCES rooms(id),
    blocked_at timestamptz NOT NULL,
    cleared_at timestamptz,
    cleared_by bigint REFERENCES users(id),
    CHECK ((cleared_at IS NULL) = (cleared_by IS NULL))
);
CREATE INDEX room_return_unsafe_room ON room_return_safety_blocks(room_id) WHERE cleared_at IS NULL;
CREATE TABLE room_return_affected_bookings (
    session_id bigint REFERENCES room_return_inspections(session_id),
    calendar_id bigint REFERENCES room_calendar(id),
    request_id bigint NOT NULL REFERENCES booking_requests(id),
    PRIMARY KEY (session_id,calendar_id)
);
CREATE TABLE booking_request_completions (
    request_id bigint PRIMARY KEY REFERENCES booking_requests(id),
    completed_at timestamptz NOT NULL
);
CREATE INDEX room_use_open_room ON room_use_sessions(room_id,started_at)
    WHERE status NOT IN ('DAILY_CLOSED','COMPLETED');

-- Preserve the booked bounds and the P3 calendar exclusion. Late occupation
-- supplies an additional safety interval before either scheduling or handover.
ALTER FUNCTION p1_room_reason(rooms,timestamptz,timestamptz,integer,bigint,boolean)
    RENAME TO p1_room_reason_before_p4;

CREATE FUNCTION p1_room_reason(r rooms, slot_start timestamptz, slot_end timestamptz,
                               attendance integer, ignore_request bigint, needs_loan boolean)
RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN EXISTS (
        SELECT FROM room_return_safety_blocks b WHERE b.room_id=r.id AND b.cleared_at IS NULL
    ) THEN 'Phòng chưa đủ điều kiện an toàn sau kiểm tra trả phòng.'
    WHEN EXISTS (
        SELECT FROM room_use_returns prior
        WHERE prior.room_id=r.id AND prior.actual_end_at>prior.effective_end_at
          AND prior.effective_end_at<slot_end AND prior.actual_end_at+interval '15 minutes'>slot_start
    ) THEN 'Chưa đủ khoảng đệm 15 phút sau khi kết thúc sử dụng thực tế.'
    ELSE p1_room_reason_before_p4(r,slot_start,slot_end,attendance,ignore_request,needs_loan) END
$$;

CREATE OR REPLACE FUNCTION p3_uninspected_use(room bigint, except_session bigint, as_of timestamptz)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT FROM room_use_sessions p
        WHERE p.room_id=room AND p.session_id<>except_session AND p.started_at<=as_of
          AND p.status NOT IN ('DAILY_CLOSED','COMPLETED')
    )
$$;
