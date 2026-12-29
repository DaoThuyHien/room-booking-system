-- Clearing a safety lock confirms the room is safe. The 15-minute gap still
-- applies to the old room when the active calendar row moved to a replacement.
CREATE OR REPLACE FUNCTION p1_room_reason(r rooms, slot_start timestamptz, slot_end timestamptz,
                                          attendance integer, ignore_request bigint, needs_loan boolean)
RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN EXISTS (
        SELECT FROM room_use_safety_holds h WHERE h.room_id=r.id AND h.cleared_at IS NULL
    ) THEN 'Phòng đang có sự cố an toàn, chưa thể sử dụng.'
    WHEN EXISTS (
        SELECT FROM room_use_safety_holds h JOIN room_use_transfers t ON t.incident_id=h.incident_id
        WHERE h.room_id=r.id AND h.cleared_at IS NOT NULL AND t.handed_over_at IS NOT NULL
          AND h.stopped_at < slot_end AND h.stopped_at+interval '15 minutes' > slot_start
    ) THEN 'Chưa đủ khoảng đệm 15 phút sau khi dừng sử dụng phòng.'
    ELSE p1_room_reason_before_p3(r,slot_start,slot_end,attendance,ignore_request,needs_loan) END
$$;

-- Historical P2 uses that staff already checked before P3 existed need no
-- return intake. The guard in P2 protects new P3 uses regardless of that check.
CREATE OR REPLACE FUNCTION p3_seed(only_handover bigint, as_of timestamptz) RETURNS void LANGUAGE sql AS $$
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
      AND (s.end_at>as_of OR NOT EXISTS (
          SELECT FROM handover_prior_checks prior WHERE prior.calendar_id=s.calendar_id
      ))
    ON CONFLICT (session_id) DO NOTHING
$$;
