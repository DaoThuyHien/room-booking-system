BEGIN;
DO $$ BEGIN
    IF EXISTS (SELECT FROM academic_term WHERE term <> 'COVERAGE-TEST') THEN
        RAISE EXCEPTION 'Run only against an isolated test database';
    END IF;
END $$;
INSERT INTO academic_term(term,week_one,total_weeks,config,csv_sha256,workbook_sha256)
VALUES ('COVERAGE-TEST', DATE '2026-12-14' - 14*7, 16,'{"coverage_weeks":15}','test','test')
ON CONFLICT (singleton) DO NOTHING;

INSERT INTO rooms(id,name,building,capacity,catalog_source,loan_authorized,timetable_verified)
VALUES (900000,'ZZ-TEST-COVERAGE','TEST',75,'CSV',true,true)
ON CONFLICT (name) DO NOTHING;
INSERT INTO academic_occurrences(room_id,start_at,end_at,title)
SELECT id,'2026-12-22T09:00:00+07:00','2026-12-22T10:00:00+07:00','Dữ liệu kiểm thử đã lưu'
FROM rooms WHERE name='ZZ-TEST-COVERAGE'
ON CONFLICT DO NOTHING;
COMMIT;
