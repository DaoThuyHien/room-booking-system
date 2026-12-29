-- Historical room IDs remain valid for requests, calendar entries and audit.
ALTER TABLE rooms
  ALTER COLUMN building DROP NOT NULL,
  ALTER COLUMN status DROP NOT NULL,
  ADD COLUMN floor_no integer,
  ADD COLUMN category text,
  ADD COLUMN catalog_source text NOT NULL DEFAULT 'LOCAL' CHECK (catalog_source IN ('LOCAL','CSV')),
  ADD COLUMN listed boolean NOT NULL DEFAULT true,
  ADD COLUMN loan_authorized boolean NOT NULL DEFAULT false,
  ADD COLUMN timetable_verified boolean NOT NULL DEFAULT false;

-- One active academic snapshot for the catalogue. Source files stay outside Git.
CREATE TABLE academic_term (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 term text NOT NULL, week_one date NOT NULL CHECK (extract(isodow FROM week_one)=1),
 total_weeks integer CHECK(total_weeks > 0),
 config jsonb NOT NULL, csv_sha256 text NOT NULL, workbook_sha256 text NOT NULL
);

-- Keep every source row, including headings, online classes, shared classes,
-- exact duplicates and unresolved assignments. The original workbook is local.
CREATE TABLE academic_source_rows (
 sheet text NOT NULL, row_no integer NOT NULL, classification text NOT NULL,
 room_id bigint REFERENCES rooms(id), room_text text, cohort text, course_code text,
 subject text, class_size integer, section text, group_name text, lesson_type text,
 weekday integer CHECK(weekday BETWEEN 2 AND 8), shift text, lecturer text, note text,
 week_rule text NOT NULL, weeks integer[], first_week integer,
 issue text, duplicate_of integer, raw_cells jsonb NOT NULL,
 PRIMARY KEY(sheet,row_no),
 FOREIGN KEY(sheet,duplicate_of) REFERENCES academic_source_rows(sheet,row_no) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX academic_rows_by_room ON academic_source_rows(room_id,weekday);
-- Distinct physical intervals are separate from loans. All contributing rows
-- remain identifiable, including multiple sections claiming the same interval.
CREATE TABLE academic_occurrences (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 room_id bigint NOT NULL REFERENCES rooms(id), start_at timestamptz NOT NULL,
 end_at timestamptz NOT NULL, title text NOT NULL, CHECK(start_at<end_at),
 UNIQUE(room_id,start_at,end_at)
);
CREATE TABLE academic_occurrence_sources (
 occurrence_id bigint NOT NULL REFERENCES academic_occurrences(id) ON DELETE CASCADE,
 sheet text NOT NULL, row_no integer NOT NULL,
 PRIMARY KEY(occurrence_id,sheet,row_no),
 FOREIGN KEY(sheet,row_no) REFERENCES academic_source_rows(sheet,row_no) ON DELETE CASCADE
);
CREATE VIEW p1_calendar AS
 SELECT id,room_id,request_id,kind AS source_type,kind,title,start_at,end_at,occupied_until,
        CASE WHEN active THEN 'ACTIVE' ELSE 'CANCELLED' END AS status,active
 FROM room_calendar
 UNION ALL
 SELECT -id,room_id,NULL::bigint,'OFFICIAL_TIMETABLE','TEACHING',title,start_at,end_at,
        end_at + interval '15 minutes','ACTIVE',true FROM academic_occurrences;

-- Shared by lookup, submit/revise, manual sync and the final P1 room lock.
CREATE FUNCTION p1_room_reason(r rooms, slot_start timestamptz, slot_end timestamptz,
                               attendance integer, ignore_request bigint, needs_loan boolean)
RETURNS text LANGUAGE sql STABLE AS $$
 SELECT CASE
 WHEN NOT r.listed THEN 'Địa điểm thuộc danh mục cũ.'
 WHEN r.status='MAINTENANCE' THEN 'Phòng đang bảo trì.'
 WHEN r.status='LOCKED' THEN 'Phòng bị khóa, không đủ điều kiện sử dụng.'
 WHEN r.capacity<attendance THEN 'Số người tham dự vượt sức chứa của phòng.'
 WHEN EXISTS (SELECT FROM p1_calendar c WHERE c.active AND c.room_id=r.id
               AND (ignore_request IS NULL OR c.request_id IS DISTINCT FROM ignore_request)
               AND c.start_at < slot_end + interval '15 minutes' AND c.occupied_until > slot_start)
   THEN 'Trùng lịch học/lịch sử dụng hoặc vi phạm khoảng đệm 15 phút.'
 WHEN r.catalog_source='CSV' AND needs_loan AND NOT r.loan_authorized
   THEN 'Chưa xác nhận địa điểm được phép mượn.'
 WHEN r.catalog_source='CSV' AND (NOT r.timetable_verified OR NOT EXISTS
   (SELECT FROM academic_term t WHERE (slot_start AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= t.week_one
    AND (slot_end AT TIME ZONE 'Asia/Ho_Chi_Minh')::date < t.week_one + 7*t.total_weeks))
   THEN 'Chưa xác minh đầy đủ thời khóa biểu cho thời điểm này.'
 END
$$;
