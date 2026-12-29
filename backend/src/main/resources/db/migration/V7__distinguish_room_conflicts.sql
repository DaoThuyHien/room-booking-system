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
 WHEN r.catalog_source='CSV' AND (NOT r.timetable_verified OR NOT EXISTS
   (SELECT FROM academic_term t WHERE (slot_start AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= t.week_one
    AND (slot_end AT TIME ZONE 'Asia/Ho_Chi_Minh')::date < t.week_one + 7*t.total_weeks))
   THEN 'Chưa xác minh đầy đủ thời khóa biểu cho thời điểm này.'
 END
$$;
