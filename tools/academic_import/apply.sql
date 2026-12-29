-- Executed in one transaction, after COPY of a private data payload into stage.
-- Use the same mutex as BookingService.submit/commit/sync. Readers see either snapshot.
SELECT pg_advisory_xact_lock(71001001);
LOCK TABLE rooms IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE batch ON COMMIT DROP AS
 SELECT convert_from(decode(data,'base64'),'UTF8')::jsonb AS doc FROM stage;

-- DemoSeeder used explicit IDs. Only advance the identity if it is behind.
DO $$ DECLARE top_id bigint; seq regclass := pg_get_serial_sequence('rooms','id')::regclass;
BEGIN
 SELECT max(id) INTO top_id FROM rooms;
 IF top_id >= coalesce(pg_sequence_last_value(seq),0) THEN PERFORM setval(seq,top_id,true); END IF;
 IF EXISTS (SELECT FROM academic_term t,batch b WHERE t.term<>b.doc->'config'->>'term') THEN
   RAISE EXCEPTION 'This importer replaces the same semester only';
 END IF;
END $$;

SELECT coalesce((doc->>'catalog_only')::boolean,false) AS catalog_only FROM batch \gset
\if :catalog_only
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM academic_term t,batch b WHERE t.workbook_sha256=b.doc->>'workbook_sha256') THEN
   RAISE EXCEPTION 'Catalogue update requires the previously imported workbook. Use full import on first installation.';
 END IF;
END $$;
UPDATE academic_term SET csv_sha256=b.doc->>'csv_sha256' FROM batch b
 WHERE csv_sha256 IS DISTINCT FROM b.doc->>'csv_sha256';
\else
INSERT INTO academic_term(singleton,term,week_one,total_weeks,config,csv_sha256,workbook_sha256)
 SELECT true,doc->'config'->>'term',(doc->'config'->>'week_one_monday')::date,
        (doc->'config'->>'total_weeks')::int,doc->'config',doc->>'csv_sha256',doc->>'workbook_sha256' FROM batch
 ON CONFLICT(singleton) DO UPDATE SET week_one=excluded.week_one,total_weeks=excluded.total_weeks,
 config=excluded.config,csv_sha256=excluded.csv_sha256,workbook_sha256=excluded.workbook_sha256;

\endif

CREATE TEMP TABLE catalog ON COMMIT DROP AS
 SELECT r.* FROM batch, jsonb_to_recordset(doc->'rooms') AS r
 (name text,building text,floor_no integer,capacity integer,category text,note text,
  loan_authorized boolean,timetable_verified boolean);

\if :catalog_only
DO $$ BEGIN
 IF EXISTS (SELECT FROM rooms r WHERE r.listed AND NOT EXISTS (SELECT FROM catalog s WHERE s.name=r.name)) THEN
   RAISE EXCEPTION 'Catalogue update would remove listed rooms';
 END IF;
 IF EXISTS (SELECT FROM academic_source_rows a JOIN catalog s ON s.name=a.room_text WHERE a.room_id IS NULL) THEN
   RAISE EXCEPTION 'New room matches unresolved source rows. Use full import to reconcile the timetable.';
 END IF;
END $$;
UPDATE catalog s SET timetable_verified=r.timetable_verified,
 loan_authorized=CASE WHEN s.building IN ('A','B') OR s.name IN ('104-A','106-B') THEN s.loan_authorized ELSE r.loan_authorized END
 FROM rooms r WHERE r.name=s.name;
\else
-- Retire only the two known generated series. Keep calendar IDs and all user/EX14 rows.
UPDATE room_calendar c SET active=false
 FROM rooms r WHERE c.room_id=r.id AND c.active AND c.request_id IS NULL
 AND NOT EXISTS (SELECT FROM timetable_conflicts t WHERE t.resolved_calendar_id=c.id)
 AND (c.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date=(c.end_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
 AND ((r.id=1 AND r.name='105-G2' AND c.kind='TEACHING' AND c.title='Lịch học mẫu · Lập trình căn bản'
       AND (c.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::time='08:00' AND (c.end_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::time='10:00'
       AND extract(isodow FROM c.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh') IN (1,3,5))
 OR (r.id=2 AND r.name='201-G2' AND c.kind='ROOM_CHANGE' AND c.title='Lịch đổi phòng học phần mẫu'
       AND (c.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::time='13:00' AND (c.end_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::time='15:00'
       AND extract(isodow FROM c.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh')=2))
 AND NOT EXISTS (SELECT FROM academic_source_rows);

UPDATE rooms r SET listed=false,loan_authorized=false,timetable_verified=false
 WHERE listed AND NOT EXISTS (SELECT FROM catalog s WHERE s.name=r.name);
-- Known maintenance text was synthetic. Preserve any independently changed operational status.
UPDATE rooms SET status=NULL WHERE id=4 AND name='302-G2' AND catalog_source='LOCAL'
 AND status='MAINTENANCE' AND note='Đang bảo trì hệ thống điện' AND building='Tòa G2' AND capacity=45;
\endif
MERGE INTO rooms r USING catalog s ON r.name=s.name
 WHEN MATCHED AND (r.building,r.capacity,r.floor_no,r.category,r.note,r.catalog_source,r.listed,r.loan_authorized,r.timetable_verified)
 IS DISTINCT FROM (s.building,s.capacity,s.floor_no,s.category,s.note,'CSV'::text,true,s.loan_authorized,s.timetable_verified)
 THEN UPDATE SET building=s.building,capacity=s.capacity,floor_no=s.floor_no,category=s.category,
   note=s.note,catalog_source='CSV',listed=true,loan_authorized=s.loan_authorized,timetable_verified=s.timetable_verified
 WHEN NOT MATCHED THEN INSERT (name,building,capacity,floor_no,category,note,status,catalog_source,loan_authorized,timetable_verified)
 VALUES(s.name,s.building,s.capacity,s.floor_no,s.category,s.note,NULL,'CSV',s.loan_authorized,s.timetable_verified);

\if :catalog_only
-- Existing source rows, occurrences and links stay in place.
\else
-- Only importer-owned source links and rows are rebuilt. Preserve stable interval IDs.
DELETE FROM academic_source_rows;
INSERT INTO academic_source_rows
 (sheet,row_no,classification,room_id,room_text,cohort,course_code,subject,class_size,section,group_name,
  lesson_type,weekday,shift,lecturer,note,week_rule,weeks,first_week,issue,duplicate_of,raw_cells)
 SELECT s.sheet,s.row_no,s.classification,r.id,s.room_text,s.cohort,s.course_code,s.subject,s.class_size,s.section,s.group_name,
        s.lesson_type,s.weekday,s.shift,s.lecturer,s.note,s.week_rule,s.weeks,s.first_week,s.issue,s.duplicate_of,s.raw_cells
 FROM batch CROSS JOIN jsonb_to_recordset(doc->'rows') AS s
 (sheet text,row_no int,classification text,room_text text,cohort text,course_code text,subject text,class_size int,
  section text,group_name text,lesson_type text,weekday int,shift text,lecturer text,note text,week_rule text,
  weeks int[],first_week int,issue text,duplicate_of int,raw_cells jsonb)
 LEFT JOIN rooms r ON r.name=s.room_text AND r.listed;

CREATE TEMP TABLE events ON COMMIT DROP AS
 SELECT r.id room_id,(s.day+s.begin) AT TIME ZONE 'Asia/Ho_Chi_Minh' start_at,
        (s.day+s.finish) AT TIME ZONE 'Asia/Ho_Chi_Minh' end_at,s.title,s.sources
 FROM batch CROSS JOIN jsonb_to_recordset(doc->'events') AS s
 (room text,day date,begin time,finish time,title text,sources jsonb)
 JOIN rooms r ON r.name=s.room AND r.listed;
CREATE UNIQUE INDEX ON events(room_id,start_at,end_at);
MERGE INTO academic_occurrences a USING events s
 ON a.room_id=s.room_id AND a.start_at=s.start_at AND a.end_at=s.end_at
 WHEN MATCHED THEN UPDATE SET title=s.title
 WHEN NOT MATCHED THEN INSERT(room_id,start_at,end_at,title) VALUES(s.room_id,s.start_at,s.end_at,s.title)
 WHEN NOT MATCHED BY SOURCE THEN DELETE;
INSERT INTO academic_occurrence_sources(occurrence_id,sheet,row_no)
 SELECT a.id,src.sheet,src.row_no FROM events e JOIN academic_occurrences a USING(room_id,start_at,end_at)
 CROSS JOIN jsonb_to_recordset(e.sources) AS src(sheet text,row_no int);

\endif

SELECT jsonb_build_object('loan_authorized_rooms',(SELECT count(*) FROM rooms WHERE listed AND loan_authorized),
 'catalog_rooms',(SELECT count(*) FROM rooms WHERE listed),
 'source_rows',(SELECT count(*) FROM academic_source_rows),'dated_intervals',(SELECT count(*) FROM academic_occurrences),
 'source_links',(SELECT count(*) FROM academic_occurrence_sources),
 'retained_unlisted_rooms',(SELECT count(*) FROM rooms WHERE NOT listed),
 'legacy_calendar_overlaps',coalesce((SELECT jsonb_agg(jsonb_build_array(a.id,c.id,c.request_id))
     FROM academic_occurrences a JOIN room_calendar c ON a.room_id=c.room_id AND c.active
     AND a.start_at<c.occupied_until AND c.start_at<a.end_at+interval '15 minutes'),'[]'::jsonb),
 'official_interval_overlaps',coalesce((SELECT jsonb_agg(jsonb_build_array(a.id,b.id))
     FROM academic_occurrences a JOIN academic_occurrences b ON a.id<b.id AND a.room_id=b.room_id
     AND a.start_at<b.end_at+interval '15 minutes' AND b.start_at<a.end_at+interval '15 minutes'),'[]'::jsonb));
