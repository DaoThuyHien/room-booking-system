-- Seed a complete approved-booking fixture at the P1/P2 integration boundary.
-- The P2 and P3 workers create their own state and run their ordinary workflows.
BEGIN;
SELECT pg_advisory_xact_lock(71001001);
DO $$
BEGIN
    IF current_database() <> 'studenthub_p3a_qa'
       OR EXISTS (SELECT FROM rooms WHERE catalog_source='CSV')
       OR NOT EXISTS (SELECT FROM users WHERE user_code='SV-DEMO-01' AND role='STUDENT')
       OR NOT EXISTS (SELECT FROM flyway_schema_history WHERE version='20' AND success)
    THEN RAISE EXCEPTION 'P3A fixture requires the dedicated synthetic V20 QA database';
    END IF;
END $$;

CREATE TEMP TABLE qa_cases (scenario text PRIMARY KEY, start_at timestamptz, end_at timestamptz) ON COMMIT DROP;
INSERT INTO qa_cases
SELECT scenario,
       CASE WHEN scenario='FUTURE' THEN qa_now+interval '3 hours' ELSE qa_now-interval '2 minutes' END,
       CASE WHEN scenario='FUTURE' THEN qa_now+interval '4 hours' ELSE qa_now+interval '75 minutes' END
FROM unnest(ARRAY['READY','USE','MINOR','AGREE','DECLINE','RETURN','FUTURE']) scenario
CROSS JOIN (SELECT :'server_now'::timestamptz qa_now) clock;

INSERT INTO rooms(id,name,building,capacity)
SELECT 1000000 + (row_number() OVER (ORDER BY key)) + :batch::bigint*100, 'QA-'||:'batch'||'-'||key, 'QA', 900
FROM (
    SELECT scenario key FROM qa_cases
    UNION ALL SELECT 'ALT-A'
    UNION ALL SELECT 'ALT-B'
    UNION ALL SELECT 'CLASS'
) qa_rooms;

INSERT INTO booking_requests(code,student_id,organization_id,approver_id,room_id,purpose,
                             start_at,end_at,attendees,status,idempotency_key,payload_hash)
SELECT 'QA-'||:'batch'||'-'||q.scenario, student.id,o.id,o.approver_id,r.id,
       CASE q.scenario WHEN 'READY' THEN 'QA · Nhận phòng'
         WHEN 'USE' THEN 'QA · Gia hạn sử dụng' WHEN 'MINOR' THEN 'QA · Sự cố nhỏ'
         WHEN 'AGREE' THEN 'QA · Đồng ý đổi phòng' WHEN 'DECLINE' THEN 'QA · Từ chối đổi phòng'
         WHEN 'RETURN' THEN 'QA · Gửi ảnh trả phòng' ELSE 'QA · Chưa đến giờ nhận phòng' END,
       q.start_at,q.end_at,900,'APPROVED','p3a-'||:'batch'||'-'||q.scenario,'p3a-fixture'
FROM qa_cases q JOIN rooms r ON r.name='QA-'||:'batch'||'-'||q.scenario
CROSS JOIN users student CROSS JOIN organizations o
WHERE student.user_code='SV-DEMO-01' AND o.id=1 AND o.type='CLASS';

INSERT INTO booking_approvals(request_id,level,actor_id,approved,reason,created_at)
SELECT b.id, a.level, CASE WHEN a.level=1 THEN b.approver_id ELSE pdt.id END, true,
       'Phê duyệt mẫu trong dữ liệu QA', b.start_at-interval '1 hour'
FROM booking_requests b CROSS JOIN users pdt CROSS JOIN (VALUES (1),(2)) a(level)
WHERE b.idempotency_key LIKE 'p3a-'||:'batch'||'-%' AND pdt.user_code='PDT-DEMO-01' AND pdt.active;

INSERT INTO booking_representatives(request_id,kind,unit_name,academic_year,signer_name,signer_email,signer_role)
SELECT b.id,'CLASS','K71-DEMO','2026-2027',u.full_name,u.email,'CVHT'
FROM booking_requests b JOIN users u ON u.id=b.approver_id
WHERE b.idempotency_key LIKE 'p3a-'||:'batch'||'-%';

INSERT INTO booking_sessions(request_id,start_at,end_at)
SELECT id,start_at,end_at FROM booking_requests WHERE idempotency_key LIKE 'p3a-'||:'batch'||'-%';

INSERT INTO room_calendar(room_id,request_id,kind,title,start_at,end_at,occupied_until)
SELECT room_id,id,'BOOKING',code||' · '||purpose,start_at,end_at,end_at+interval '15 minutes'
FROM booking_requests WHERE idempotency_key LIKE 'p3a-'||:'batch'||'-%';

INSERT INTO academic_occurrences(room_id,start_at,end_at,title)
SELECT id, :'server_now'::timestamptz-interval '1 hour', :'server_now'::timestamptz+interval '1 hour',
       'Lịch học chính thức mẫu · QA'
FROM rooms WHERE name='QA-'||:'batch'||'-CLASS';

-- Leaves exactly 15 minutes between a successful 10-minute extension and a following class.
INSERT INTO room_calendar(room_id,kind,title,start_at,end_at,occupied_until)
SELECT b.room_id,'TEACHING','Lịch dạy bổ sung sau lượt mượn · QA',
       b.end_at+interval '25 minutes',b.end_at+interval '55 minutes',b.end_at+interval '70 minutes'
FROM booking_requests b WHERE b.code='QA-'||:'batch'||'-USE';

SELECT p2_seed(id, :'server_now'::timestamptz)
FROM booking_requests WHERE idempotency_key LIKE 'p3a-'||:'batch'||'-%';
COMMIT;
