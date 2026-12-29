-- Run via p4-history.ps1. No application actions, mail, notifications or workflow messages.
BEGIN;
SELECT pg_advisory_xact_lock(71001001);
CREATE TEMP TABLE history_target ON COMMIT DROP AS SELECT :'expected_database'::text database_name;
DO $$
BEGIN
    IF current_database() <> (SELECT database_name FROM history_target) THEN
        RAISE EXCEPTION 'Wrong database for illustration import';
    END IF;
    IF NOT EXISTS (SELECT FROM flyway_schema_history WHERE version='20' AND success) THEN
        RAISE EXCEPTION 'Flyway V20 is required';
    END IF;
    IF (SELECT count(*) FROM users WHERE active AND (user_code,email,role) IN (
        ('SV-DEMO-01','demo@vnu.edu.vn','STUDENT'),
        ('CVHT-DEMO-01','cvht.demo@vnu.edu.vn','ADVISOR'),
        ('CLB-DEMO-01','clb.demo@vnu.edu.vn','CLUB_MANAGER'),
        ('PDT-DEMO-01','pdt.demo@vnu.edu.vn','PDT'),
        ('NVPCG-DEMO-01','staff.demo@example.invalid','LECTURE_STAFF')
    ))<>5 THEN
        RAISE EXCEPTION 'Expected five active demo accounts; no records were imported';
    END IF;
END $$;

CREATE TEMP TABLE history_actors ON COMMIT DROP AS
SELECT student.id student_id,advisor.id advisor_id,pdt.id pdt_id,staff.id staff_id,
       o.id organization_id,advisor.full_name advisor_name,advisor.email advisor_email
FROM users student CROSS JOIN users advisor CROSS JOIN users pdt CROSS JOIN users staff
JOIN organizations o ON o.type='CLASS' AND o.active
WHERE student.user_code='SV-DEMO-01' AND advisor.user_code='CVHT-DEMO-01'
  AND pdt.user_code='PDT-DEMO-01' AND staff.user_code='NVPCG-DEMO-01' AND o.approver_id=advisor.id
ORDER BY o.id LIMIT 1;

CREATE TEMP TABLE history_plan ON COMMIT DROP AS
WITH cases(case_key, code, purpose, begins, ends, extra) AS (
    VALUES
      ('normal','MINHHOA-P4-01','Minh họa · trả phòng thông thường',time '08:00',time '09:00',interval '0'),
      ('extension','MINHHOA-P4-02','Minh họa · hoàn tất sau gia hạn',time '10:00',time '11:00',interval '20 minutes'),
      ('incident','MINHHOA-P4-03','Minh họa · hoàn tất sau sự cố thiết bị',time '14:00',time '15:00',interval '0')
), dates AS (
    SELECT (now() at time zone 'Asia/Ho_Chi_Minh')::date - d AS usage_day
    FROM generate_series(7,120) d
)
SELECT c.*, 'studenthub-p4-illustration-v1-'||case_key illustration_key,
       old.id existing_id, slot.room_id, slot.room_name, slot.usage_day,
       slot.start_at,slot.end_at,slot.effective_end,
       ((slot.usage_day-3)+time '08:00') at time zone 'Asia/Ho_Chi_Minh' created_at
FROM cases c
LEFT JOIN booking_requests old ON old.illustration_key='studenthub-p4-illustration-v1-'||c.case_key
LEFT JOIN LATERAL (
    SELECT r.id room_id,r.name room_name,d.usage_day,
           (d.usage_day+c.begins) at time zone 'Asia/Ho_Chi_Minh' start_at,
           (d.usage_day+c.ends) at time zone 'Asia/Ho_Chi_Minh' end_at,
           (d.usage_day+c.ends+c.extra) at time zone 'Asia/Ho_Chi_Minh' effective_end
    FROM dates d CROSS JOIN rooms r
    WHERE old.id IS NULL
      AND extract(isodow FROM d.usage_day)<>7 AND extract(isodow FROM d.usage_day-3)<>7
      AND NOT EXISTS (SELECT FROM business_holidays h WHERE h.holiday_date=d.usage_day-3)
      AND p1_room_reason(r,(d.usage_day+c.begins) at time zone 'Asia/Ho_Chi_Minh',
          (d.usage_day+c.ends+c.extra) at time zone 'Asia/Ho_Chi_Minh',20,null,true) IS NULL
    ORDER BY d.usage_day DESC,r.capacity,r.id LIMIT 1 FOR SHARE OF r
) slot ON true;

DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM history_actors) THEN
        RAISE EXCEPTION 'No active demo class assigned to the demo adviser';
    END IF;
    IF EXISTS (SELECT FROM history_plan WHERE existing_id IS NULL AND room_id IS NULL) THEN
        RAISE EXCEPTION 'No eligible room and historical interval for one or more examples';
    END IF;
    IF EXISTS (
        SELECT FROM history_plan p JOIN booking_requests b ON b.code=p.code
        WHERE b.illustration_key IS DISTINCT FROM p.illustration_key
    ) THEN RAISE EXCEPTION 'An existing request uses an illustration code'; END IF;
    IF EXISTS (
        SELECT FROM history_plan p WHERE p.existing_id IS NOT NULL AND NOT EXISTS (
            SELECT FROM booking_request_completions c WHERE c.request_id=p.existing_id
        )
    ) THEN RAISE EXCEPTION 'An existing illustration is incomplete; inspect before reapplying'; END IF;
END $$;

SELECT code,purpose,CASE WHEN existing_id IS NULL THEN 'ADD' ELSE 'SKIP' END action,
       room_name,(start_at at time zone 'Asia/Ho_Chi_Minh') vietnam_start,
       (effective_end at time zone 'Asia/Ho_Chi_Minh') vietnam_end
FROM history_plan ORDER BY code;

\if :apply
INSERT INTO booking_requests(code,student_id,organization_id,approver_id,room_id,purpose,
       start_at,end_at,attendees,status,created_at,confirmed_at,idempotency_key,payload_hash,
       review_started_at,pdt_remind_at,pdt_overdue_at,illustration_key)
SELECT p.code,a.student_id,a.organization_id,a.advisor_id,p.room_id,p.purpose,
       p.start_at,p.end_at,20,'APPROVED',p.created_at,p.created_at+interval '15 minutes',
       p.illustration_key,p.illustration_key,p.created_at+interval '15 minutes',
       p.created_at+interval '3 hours 15 minutes',p.created_at+interval '6 hours 15 minutes',p.illustration_key
FROM history_plan p CROSS JOIN history_actors a WHERE p.existing_id IS NULL;

CREATE TEMP TABLE history_new ON COMMIT DROP AS
SELECT p.*,b.id request_id FROM history_plan p JOIN booking_requests b USING (illustration_key)
WHERE p.existing_id IS NULL;

INSERT INTO booking_approvals(request_id,level,actor_id,approved,reason,created_at)
SELECT p.request_id,v.level,v.actor,true,'Quyết định mẫu trong hồ sơ minh họa',p.created_at+v.elapsed
FROM history_new p CROSS JOIN history_actors a CROSS JOIN LATERAL (
    VALUES (1,a.advisor_id,interval '15 minutes'),(2,a.pdt_id,interval '1 hour')
) v(level,actor,elapsed);

INSERT INTO booking_representatives(request_id,kind,unit_name,academic_year,signer_name,signer_email,signer_role)
SELECT p.request_id,'CLASS','Lớp minh họa', yr || '-' || (yr+1),a.advisor_name,a.advisor_email,'CVHT'
FROM history_new p CROSS JOIN history_actors a
CROSS JOIN LATERAL (SELECT extract(year FROM p.usage_day-interval '8 months')::integer yr) year_start;

INSERT INTO booking_sessions(request_id,start_at,end_at)
SELECT request_id,start_at,end_at FROM history_new;

INSERT INTO room_calendar(room_id,request_id,kind,title,start_at,end_at,occupied_until,booking_end_at)
SELECT room_id,request_id,'BOOKING',code||' · '||purpose,start_at,effective_end,
       effective_end+interval '15 minutes',end_at
FROM history_new;

CREATE TEMP TABLE history_slots ON COMMIT DROP AS
SELECT n.*,s.id session_id,c.id calendar_id,n.effective_end-interval '2 minutes' actual_end
FROM history_new n JOIN booking_sessions s USING (request_id) JOIN room_calendar c USING (request_id);

INSERT INTO booking_handovers(session_id,original_room_id,opens_at,deadline_at,status,ended_at)
SELECT session_id,room_id,start_at-interval '30 minutes',start_at+interval '30 minutes','IN_USE',start_at FROM history_slots;

INSERT INTO handover_records(session_id,staff_id,recipient_user_id,recipient_name,actual_room_id,handed_over_at,inspection)
SELECT p.session_id,a.staff_id,a.student_id,u.full_name,p.room_id,p.start_at,
       '{"identityVerified":true,"roomEmpty":true,"roomSafe":true,"equipmentReady":true,
         "roomCondition":"Hồ sơ minh họa · phòng sẵn sàng",
         "equipment":[{"name":"Máy chiếu","quantity":1,"condition":"Tốt"}]}'
FROM history_slots p CROSS JOIN history_actors a JOIN users u ON u.id=a.student_id;

INSERT INTO room_use_sessions(session_id,handover_id,calendar_id,room_id,started_at,status,ended_at)
SELECT session_id,session_id,calendar_id,room_id,start_at,'COMPLETED',actual_end FROM history_slots;

INSERT INTO room_use_events(session_id,operation_id,actor_id,occurred_at,kind,fingerprint,message_name,outcome,details)
SELECT p.session_id,'00000000-0000-0000-0000-000000000001',a.student_id,p.start_at+interval '10 minutes',
       'EXTEND',p.illustration_key,'illustration','ACCEPTED',
       jsonb_build_object('message','Minh họa · đã gia hạn 20 phút','previousEndAt',p.end_at,'requestedEndAt',p.effective_end)
FROM history_slots p CROSS JOIN history_actors a WHERE p.case_key='extension';

INSERT INTO room_use_incidents(session_id,room_id,reported_by,reported_at,report,status,inspection,response,equipment_condition)
SELECT p.session_id,p.room_id,a.student_id,p.start_at+interval '10 minutes',
       'Minh họa · máy chiếu chưa có tín hiệu','RESOLVED','Đã kiểm tra dây kết nối',
       'Đã gắn lại dây kết nối','Máy chiếu hoạt động bình thường'
FROM history_slots p CROSS JOIN history_actors a WHERE p.case_key='incident';

INSERT INTO room_use_returns(session_id,room_id,actor_id,submitted_at,effective_end_at,actual_end_at)
SELECT p.session_id,p.room_id,a.student_id,p.actual_end,p.effective_end,p.actual_end
FROM history_slots p CROSS JOIN history_actors a;

INSERT INTO room_use_return_photos(session_id,position,media_type,photo)
SELECT session_id,1,'image/png',decode(:'photo','base64') FROM history_slots;

INSERT INTO room_return_inspections(session_id,checked_by,checked_at,room_condition,room_safe,equipment,
       confirmed_by,confirmed_at,completed_at)
SELECT p.session_id,a.staff_id,p.actual_end+interval '3 minutes','Minh họa · đã kiểm tra và tiếp nhận lại phòng',true,
       '[{"name":"Máy chiếu","quantity":1,"condition":"OK","note":"Đủ thiết bị"}]',
       a.staff_id,p.actual_end+interval '4 minutes',p.actual_end+interval '4 minutes'
FROM history_slots p CROSS JOIN history_actors a;

INSERT INTO handover_prior_checks(calendar_id,staff_id,checked_at,note)
SELECT p.calendar_id,a.staff_id,p.actual_end+interval '3 minutes','Minh họa · đã kiểm tra trả phòng'
FROM history_slots p CROSS JOIN history_actors a;

INSERT INTO booking_request_completions(request_id,completed_at)
SELECT request_id,actual_end+interval '4 minutes' FROM history_slots;
COMMIT;
\else
ROLLBACK;
\endif
