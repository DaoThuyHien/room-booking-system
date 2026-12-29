-- Existing room IDs and both academic and booking calendars stay intact.
CREATE FUNCTION room_resource_keys(code text) RETURNS text[]
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  WITH normalized AS (
    SELECT regexp_replace(upper(translate(code, '–—', '--')), '[[:space:]]+', '', 'g') AS value
  )
  SELECT ARRAY(SELECT DISTINCT
    CASE WHEN part ~ '^[0-9]+$' AND value LIKE '%+%' THEN
      part || coalesce(substring(value FROM '(-[A-Z][A-Z0-9]*)$'), '') ELSE part END
    FROM normalized CROSS JOIN LATERAL regexp_split_to_table(value, '\+') part ORDER BY 1)
$$;
ALTER TABLE rooms ADD COLUMN resource_keys text[] GENERATED ALWAYS AS (room_resource_keys(name)) STORED;
CREATE INDEX rooms_resource_keys ON rooms USING gin(resource_keys);

CREATE FUNCTION room_shares_resource(first_id bigint, second_id bigint) RETURNS boolean
LANGUAGE sql STABLE STRICT AS $$
  SELECT a.resource_keys && b.resource_keys FROM rooms a,rooms b WHERE a.id=first_id AND b.id=second_id
$$;

CREATE FUNCTION booking_needs_standard(id bigint) RETURNS boolean
LANGUAGE sql STABLE STRICT AS $$
  SELECT NOT EXISTS (SELECT FROM booking_representatives rep
    JOIN booking_requests b ON b.id=rep.request_id JOIN users u ON u.id=b.approver_id
    WHERE rep.request_id=$1 AND rep.kind='OTHER' AND u.role='ADVISOR')
$$;

-- Only consecutive Demo Mode segments supplied by the workflow share a buffer group.
-- Actual occupancy is still exclusive even inside the group.
ALTER TABLE room_calendar ADD COLUMN continuous_booking_key bigint;
ALTER TABLE room_calendar ADD CHECK (continuous_booking_key IS NULL OR
    (kind='BOOKING' AND request_id IS NOT NULL AND continuous_booking_key=request_id AND request_id>0));
ALTER TABLE room_calendar ADD CONSTRAINT room_calendar_physical_occupancy
    EXCLUDE USING gist (room_id WITH =, tstzrange(coalesce(occupancy_start_at,start_at),end_at,'[)') WITH &&)
    WHERE (active);
ALTER TABLE room_calendar ADD CONSTRAINT room_calendar_separate_buffer
    EXCLUDE USING gist (room_id WITH =, (coalesce(continuous_booking_key,-id)) WITH <>,
        tstzrange(coalesce(occupancy_start_at,start_at),occupied_until,'[)') WITH &&) WHERE (active);
ALTER TABLE room_calendar DROP CONSTRAINT room_calendar_actual_occupancy;

CREATE OR REPLACE FUNCTION p1_room_reason(r rooms, slot_start timestamptz, slot_end timestamptz,
    attendance integer, ignore_request bigint, needs_loan boolean) RETURNS text
LANGUAGE sql STABLE AS $$
 SELECT CASE
 WHEN NOT r.listed THEN 'Địa điểm thuộc danh mục cũ.'
 WHEN r.catalog_source='CSV' AND needs_loan AND NOT r.loan_authorized
    THEN 'Địa điểm này chỉ dành cho nhóm học thuật có giảng viên phụ trách.'
 WHEN position('+' in r.name)>0 AND EXISTS (
    SELECT FROM unnest(r.resource_keys) key
    WHERE NOT EXISTS (SELECT FROM rooms physical WHERE physical.listed AND physical.resource_keys=ARRAY[key])
 ) THEN 'Cần xác minh các phòng thành phần trước khi đặt địa điểm ghép.'
 WHEN EXISTS (SELECT FROM rooms x WHERE x.resource_keys && r.resource_keys AND x.status='MAINTENANCE')
    THEN 'Phòng hoặc phòng thành phần đang bảo trì.'
 WHEN EXISTS (SELECT FROM rooms x WHERE x.resource_keys && r.resource_keys AND x.status='LOCKED')
    THEN 'Phòng hoặc phòng thành phần đang bị khóa.'
 WHEN r.capacity<attendance THEN 'Số người tham dự vượt sức chứa của phòng.'
 WHEN EXISTS (SELECT FROM room_return_safety_blocks b JOIN rooms x ON x.id=b.room_id
    WHERE x.resource_keys && r.resource_keys AND b.cleared_at IS NULL)
    THEN 'Phòng chưa đủ điều kiện an toàn sau kiểm tra trả phòng.'
 WHEN EXISTS (SELECT FROM room_use_safety_holds h JOIN rooms x ON x.id=h.room_id
    WHERE x.resource_keys && r.resource_keys AND h.cleared_at IS NULL)
    THEN 'Phòng đang có sự cố an toàn, chưa thể sử dụng.'
 WHEN EXISTS (SELECT FROM room_use_returns prior JOIN rooms x ON x.id=prior.room_id
    WHERE x.resource_keys && r.resource_keys AND prior.actual_end_at>prior.effective_end_at
      AND prior.effective_end_at<slot_end AND prior.actual_end_at+interval '15 minutes'>slot_start)
    THEN 'Chưa đủ khoảng đệm 15 phút sau khi kết thúc sử dụng thực tế.'
 WHEN EXISTS (SELECT FROM room_use_safety_holds h JOIN room_use_transfers t ON t.incident_id=h.incident_id
    JOIN rooms x ON x.id=h.room_id WHERE x.resource_keys && r.resource_keys
    AND h.cleared_at IS NOT NULL AND t.handed_over_at IS NOT NULL AND h.stopped_at<slot_end
    AND h.stopped_at+interval '15 minutes'>slot_start)
    THEN 'Chưa đủ khoảng đệm 15 phút sau khi dừng sử dụng phòng.'
 WHEN EXISTS (SELECT FROM p1_calendar c WHERE c.active AND c.kind='BOOKING'
    AND c.room_id IN (SELECT id FROM rooms x WHERE x.resource_keys && r.resource_keys)
    AND (ignore_request IS NULL OR c.request_id IS DISTINCT FROM ignore_request)
    AND c.start_at<slot_end+interval '15 minutes' AND c.occupied_until>slot_start)
    THEN 'Trùng lịch mượn phòng hoặc khoảng đệm 15 phút.'
 WHEN EXISTS (SELECT FROM p1_calendar c WHERE c.active AND c.kind<>'BOOKING'
    AND c.room_id IN (SELECT id FROM rooms x WHERE x.resource_keys && r.resource_keys)
    AND c.start_at<slot_end+interval '15 minutes' AND c.occupied_until>slot_start)
    THEN 'Trùng lịch học hoặc khoảng đệm 15 phút.'
 END
$$;

CREATE OR REPLACE FUNCTION p3_uninspected_use(room bigint, except_session bigint, as_of timestamptz)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT FROM room_use_sessions p
        WHERE p.room_id IN (SELECT id FROM rooms WHERE resource_keys &&
             (SELECT resource_keys FROM rooms WHERE id=room))
        AND p.session_id<>except_session AND p.started_at<=as_of
        AND p.status NOT IN ('DAILY_CLOSED','COMPLETED'))
$$;

ALTER TABLE academic_students DROP CONSTRAINT scoped_student_has_class,
    ADD CONSTRAINT scoped_student_has_class CHECK (directory_scope <> 'IN_SCOPE' OR
        (class_code IS NOT NULL AND cohort IS NOT NULL AND cohort IN ('K67','K68','K69','K70','K71')));

ALTER TABLE academic_classes ADD COLUMN directory_scope text NOT NULL DEFAULT 'LEGACY'
    CHECK (directory_scope IN ('LEGACY','IN_SCOPE','OUT_OF_SCOPE'));
