CREATE FUNCTION p2_reception_deadline(starts timestamptz, ends timestamptz) RETURNS timestamptz
LANGUAGE sql IMMUTABLE STRICT AS $$ SELECT least(starts + interval '30 minutes', ends) $$;

UPDATE booking_handovers h SET deadline_at=least(h.deadline_at,p2_reception_deadline(s.start_at,s.end_at))
FROM booking_sessions s WHERE h.session_id=s.id AND h.status IN ('PENDING','INCIDENT')
  AND h.deadline_at>p2_reception_deadline(s.start_at,s.end_at);

CREATE OR REPLACE FUNCTION p2_seed(only_request bigint, as_of timestamptz) RETURNS void LANGUAGE sql AS $$
 INSERT INTO booking_handovers(session_id,original_room_id,opens_at,deadline_at)
 SELECT s.id,c.room_id,p2_reception_opens_at(s.start_at),p2_reception_deadline(s.start_at,s.end_at)
 FROM booking_requests b JOIN booking_sessions s ON s.request_id=b.id
 JOIN room_calendar c ON c.request_id=b.id AND c.start_at=s.start_at AND c.active AND c.kind='BOOKING'
 WHERE b.status='APPROVED' AND (only_request IS NULL OR b.id=only_request)
   AND (only_request IS NOT NULL OR p2_reception_deadline(s.start_at,s.end_at)>=as_of)
   AND (b.booking_mode<>'CONSECUTIVE_DAYS' OR s.start_at=b.start_at)
 ON CONFLICT (session_id) DO NOTHING;
$$;

-- Once an unopened consecutive anchor expires, its sibling sessions are owned
-- by the replacement anchor. The expired anchor remains accessible in history.
CREATE OR REPLACE VIEW handover_slots AS
 SELECT h.session_id AS handover_id,s.id AS session_id,c.id AS calendar_id,c.room_id,c.active,
        s.start_at,c.end_at,c.occupancy_start_at
 FROM booking_handovers h JOIN booking_sessions anchor ON anchor.id=h.session_id
 JOIN booking_requests b ON b.id=anchor.request_id
 JOIN booking_sessions s ON s.request_id=b.id AND (s.id=h.session_id OR
    (b.booking_mode='CONSECUTIVE_DAYS' AND h.status<>'OVERDUE'
     AND (h.status<>'WITHDRAWN' OR NOT EXISTS (
       SELECT FROM booking_session_cancellations x WHERE x.session_id=h.session_id))
     AND s.start_at>anchor.start_at))
 JOIN room_calendar c ON c.request_id=b.id AND c.start_at=s.start_at AND c.kind='BOOKING';

ALTER TABLE room_use_sessions ADD COLUMN return_evidence_missing_at timestamptz,
    ADD CHECK (return_evidence_missing_at IS NULL OR status='COMPLETED');

CREATE OR REPLACE FUNCTION mark_booking_completed_if_settled(booking bigint, as_of timestamptz)
RETURNS boolean LANGUAGE sql AS $$
 WITH inserted AS (
    INSERT INTO booking_request_completions(request_id,completed_at)
    SELECT booking,as_of WHERE EXISTS (
        SELECT FROM booking_sessions s JOIN room_use_sessions p ON p.session_id=s.id
        WHERE s.request_id=booking AND p.status='COMPLETED'
    ) AND NOT EXISTS (
        SELECT FROM booking_sessions s LEFT JOIN room_use_sessions p ON p.session_id=s.id
        LEFT JOIN booking_session_cancellations cancelled ON cancelled.session_id=s.id
        LEFT JOIN booking_handovers h ON h.session_id=s.id
        WHERE s.request_id=booking AND cancelled.session_id IS NULL
          AND h.status IS DISTINCT FROM 'OVERDUE'
          AND (p.status IS NULL OR p.status NOT IN ('DAILY_CLOSED','COMPLETED'))
    )
    ON CONFLICT DO NOTHING RETURNING request_id
 )
 SELECT EXISTS(SELECT FROM inserted)
$$;
