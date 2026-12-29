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
 WHEN EXISTS (SELECT FROM room_calendar c WHERE c.active AND c.room_id=r.id AND c.kind='BOOKING'
               AND (ignore_request IS NULL OR c.request_id IS DISTINCT FROM ignore_request)
               AND c.start_at < slot_end + interval '15 minutes' AND c.occupied_until > slot_start)
   THEN 'Trùng lịch mượn phòng hoặc khoảng đệm 15 phút.'
 WHEN EXISTS (SELECT FROM p1_calendar c WHERE c.active AND c.room_id=r.id AND c.kind<>'BOOKING'
               AND c.start_at < slot_end + interval '15 minutes' AND c.occupied_until > slot_start)
   THEN 'Trùng lịch học hoặc khoảng đệm 15 phút.'
 END
$$;

-- Record confirmed coverage of the known workbook without regenerating any intervals.
UPDATE academic_term SET config = jsonb_set(config, '{coverage_weeks}', '15'::jsonb)
WHERE term='HK1-2026-2027' AND week_one=DATE '2026-09-07' AND total_weeks=16
  AND workbook_sha256='92df07c5663343ef88b9a39e578b885627b0ef0d496790f248cbeb6510e59b0c';

CREATE VIEW academic_timetable_coverage AS
    SELECT week_one AS first_day,
           week_one + 7*coalesce((config->>'coverage_weeks')::int,total_weeks) - 1 AS last_day
    FROM academic_term
    WHERE coalesce((config->>'coverage_weeks')::int,total_weeks) IS NOT NULL;
