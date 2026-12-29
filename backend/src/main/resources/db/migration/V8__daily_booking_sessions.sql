ALTER TABLE booking_requests ADD COLUMN booking_mode text NOT NULL DEFAULT 'SINGLE_DAY'
    CHECK (booking_mode IN ('SINGLE_DAY','CONSECUTIVE_DAYS','DAILY_WINDOW'));

-- A proposed session inherits its room from its request. It does not occupy the calendar.
CREATE TABLE booking_sessions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id bigint NOT NULL REFERENCES booking_requests(id),
    start_at timestamptz NOT NULL,
    end_at timestamptz NOT NULL CHECK (end_at > start_at),
    UNIQUE (request_id,start_at,end_at)
);
INSERT INTO booking_sessions(request_id,start_at,end_at)
    SELECT id,start_at,end_at FROM booking_requests;

ALTER TABLE room_calendar DROP CONSTRAINT room_calendar_request_id_key,
    ADD UNIQUE (request_id,start_at),
    ADD FOREIGN KEY (request_id,start_at,end_at)
        REFERENCES booking_sessions(request_id,start_at,end_at);
-- The existing active-calendar exclusion constraint still enforces the 15-minute buffer.
