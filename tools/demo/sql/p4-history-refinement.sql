-- Refresh only the three existing sample records. IDs and external references stay intact.
BEGIN;
SELECT pg_advisory_xact_lock(71001001);
SET CONSTRAINTS room_calendar_request_id_start_at_booking_end_at_fkey DEFERRED;

CREATE TEMP TABLE sample_options ON COMMIT DROP AS
SELECT :'expected_database'::text db_name, :'photo_source'::text photo_source,
       nullif(:'photo_type','') media_type, decode(:'photo','base64') bytes;

CREATE TEMP TABLE sample_plan ON COMMIT DROP AS
WITH scenarios(sample,purpose,attendees,start_time,end_time,submitted,checked,confirmed) AS (
    VALUES ('normal','Sinh hoạt lớp',30,time '08:00',time '09:00',time '08:58',time '09:01',time '09:04'),
           ('incident','Tổ chức seminar',40,time '14:00',time '15:00',time '14:58',time '15:01',time '15:04'),
           ('extension','Thảo luận nhóm',20,time '10:00',time '11:00',time '11:18',time '11:21',time '11:22')
), accounts AS (
    SELECT student.id student_id,student.full_name student_name,sc.class_code,o.id organization_id,
           a.academic_year,advisor.id advisor_id,advisor.full_name advisor_name,advisor.email advisor_email,
           pdt.id pdt_id,staff.id staff_id
    FROM users student
    JOIN academic_student_accounts link ON link.user_id=student.id
    JOIN academic_students sc ON sc.student_code=link.student_code AND (sc.is_demo OR sc.class_code='K71-DEMO')
    JOIN academic_class_advisors a ON a.class_code=sc.class_code AND a.academic_year='2026-2027'
    JOIN academic_teachers t ON t.teacher_key=a.teacher_key
    JOIN users advisor ON lower(advisor.email)=lower(t.email) AND advisor.role='ADVISOR' AND advisor.active
    JOIN organizations o ON o.approver_id=advisor.id AND o.active AND o.type='CLASS' AND o.class_code=sc.class_code
    JOIN users pdt ON pdt.user_code='PDT-DEMO-01' AND pdt.role='PDT' AND pdt.active
    JOIN users staff ON staff.user_code='NVPCG-DEMO-01' AND staff.role='LECTURE_STAFF' AND staff.active
    WHERE student.user_code='SV-DEMO-01' AND student.role='STUDENT' AND student.active
)
SELECT sc.sample,sc.purpose,sc.attendees,b.id request_id,b.code,s.id session_id,c.id calendar_id,r.id room_id,
       ac.*,
       (date '2026-11-24'+sc.start_time) AT TIME ZONE 'Asia/Ho_Chi_Minh' starts_at,
       (date '2026-11-24'+sc.end_time) AT TIME ZONE 'Asia/Ho_Chi_Minh' ends_at,
       (date '2026-11-24'+sc.end_time+CASE WHEN sample='extension' THEN interval '20 minutes' ELSE interval '0' END)
           AT TIME ZONE 'Asia/Ho_Chi_Minh' effective_end,
       (date '2026-11-24'+sc.submitted) AT TIME ZONE 'Asia/Ho_Chi_Minh' submitted_at,
       (date '2026-11-24'+sc.checked) AT TIME ZONE 'Asia/Ho_Chi_Minh' checked_at,
       (date '2026-11-24'+sc.confirmed) AT TIME ZONE 'Asia/Ho_Chi_Minh' completed_at,
       timestamptz '2026-11-20 08:00:00+07' created_at,
       CASE WHEN NOT c.active AND b.purpose=sc.purpose AND b.room_id=r.id AND
                 (b.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date=date '2026-11-24'
            THEN hrec.inspection->'equipment' ELSE (
               SELECT jsonb_agg(jsonb_build_object('name',t.name,'quantity',e.standard_count,'condition','Tốt') ORDER BY t.sort_order)
               FROM room_equipment e JOIN equipment_types t ON t.code=e.type_code
               WHERE e.room_id=r.id AND e.standard_count>0) END equipment
FROM scenarios sc JOIN booking_requests b ON b.illustration_key='studenthub-p4-illustration-v1-'||sc.sample
JOIN booking_sessions s ON s.request_id=b.id
JOIN room_use_sessions p ON p.session_id=s.id AND p.status='COMPLETED'
JOIN booking_handovers h ON h.session_id=p.handover_id AND h.session_id=s.id
JOIN handover_records hrec ON hrec.session_id=h.session_id
JOIN room_calendar c ON c.id=p.calendar_id AND c.request_id=b.id AND c.kind='BOOKING'
JOIN room_use_returns ret ON ret.session_id=s.id
JOIN room_return_inspections ri ON ri.session_id=s.id AND ri.completed_at IS NOT NULL
JOIN booking_request_completions done ON done.request_id=b.id
JOIN rooms r ON upper(r.name)='107-A' AND r.listed AND r.loan_authorized
CROSS JOIN accounts ac
LEFT JOIN room_return_workflows w ON w.session_id=s.id
WHERE b.status='APPROVED' AND b.process_instance_key IS NULL AND h.process_key IS NULL
  AND p.process_key IS NULL AND w.process_key IS NULL
  AND NOT EXISTS (SELECT FROM notifications n WHERE n.request_id=b.id)
  AND NOT EXISTS (SELECT FROM email_outbox m WHERE m.request_id=b.id);

DO $$
BEGIN
    IF current_database()<>(SELECT db_name FROM sample_options) THEN
        RAISE EXCEPTION 'Wrong database';
    END IF;
    IF (SELECT count(*) FROM sample_plan)<>3
        OR (SELECT count(DISTINCT sample) FROM sample_plan)<>3
        OR EXISTS (SELECT FROM sample_plan WHERE coalesce(jsonb_array_length(equipment),0)=0)
        OR NOT EXISTS (SELECT FROM sample_plan p CROSS JOIN LATERAL jsonb_array_elements(p.equipment) e
                       WHERE p.sample='incident' AND lower(e->>'name') IN ('micro','mic'))
    THEN RAISE EXCEPTION 'Expected three existing sample records and a 107-A catalog including micro'; END IF;
    IF NOT EXISTS (SELECT FROM room_use_incidents WHERE session_id=(SELECT session_id FROM sample_plan WHERE sample='incident'))
        OR NOT EXISTS (SELECT FROM room_use_events WHERE kind='EXTEND' AND
                session_id=(SELECT session_id FROM sample_plan WHERE sample='extension'))
    THEN RAISE EXCEPTION 'The existing sample incident or extension is missing'; END IF;
    IF EXISTS (SELECT FROM sample_options WHERE media_type IS NOT NULL AND
        (length(bytes) NOT BETWEEN 12 AND 5242880 OR length(trim(photo_source))=0
           OR NOT (media_type='image/png' AND substring(bytes from 1 for 8)=decode('89504e470d0a1a0a','hex')
                OR media_type='image/jpeg' AND substring(bytes from 1 for 3)=decode('ffd8ff','hex'))))
    THEN RAISE EXCEPTION 'Supply a valid PNG/JPEG up to 5 MB and a permitted source'; END IF;
END $$;

SELECT code,purpose,attendees,starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh' vietnam_start,
       effective_end AT TIME ZONE 'Asia/Ho_Chi_Minh' vietnam_end,
       completed_at AT TIME ZONE 'Asia/Ho_Chi_Minh' vietnam_complete,jsonb_array_length(equipment) devices,
       CASE WHEN media_type IS NULL THEN 'KEEP_EXISTING_PHOTO' ELSE 'REPLACE_PRIMARY_PHOTO' END photo_action
FROM sample_plan CROSS JOIN sample_options ORDER BY code;

\if :apply
UPDATE booking_requests b SET student_id=p.student_id,organization_id=p.organization_id,approver_id=p.advisor_id,
    room_id=p.room_id,purpose=p.purpose,attendees=p.attendees,start_at=p.starts_at,end_at=p.ends_at,
    created_at=p.created_at,confirmed_at=p.created_at+interval '15 minutes',
    review_started_at=p.created_at+interval '15 minutes',pdt_remind_at=p.created_at+interval '3 hours 15 minutes',
    pdt_overdue_at=p.created_at+interval '6 hours 15 minutes'
FROM sample_plan p WHERE b.id=p.request_id;

UPDATE booking_representatives b SET kind='CLASS',unit_name=p.class_code,academic_year=p.academic_year,
    signer_name=p.advisor_name,signer_email=p.advisor_email,signer_role='GVCN'
FROM sample_plan p WHERE b.request_id=p.request_id;

UPDATE booking_approvals a SET actor_id=CASE a.level WHEN 1 THEN p.advisor_id ELSE p.pdt_id END,
    approved=true,reason=null,created_at=p.created_at+CASE a.level WHEN 1 THEN interval '15 minutes' ELSE interval '1 hour' END
FROM sample_plan p WHERE a.request_id=p.request_id;

UPDATE booking_sessions s SET start_at=p.starts_at,end_at=p.ends_at FROM sample_plan p WHERE s.id=p.session_id;

UPDATE room_calendar c SET room_id=p.room_id,start_at=p.starts_at,end_at=p.effective_end,booking_end_at=p.ends_at,
    occupied_until=p.effective_end+interval '15 minutes',occupancy_start_at=null,active=false,title=p.code||' · '||p.purpose
FROM sample_plan p WHERE c.id=p.calendar_id;

UPDATE booking_handovers h SET original_room_id=p.room_id,opens_at=p.starts_at-interval '30 minutes',
    deadline_at=p.starts_at+interval '30 minutes',ended_at=p.starts_at
FROM sample_plan p WHERE h.session_id=p.session_id;

UPDATE handover_records h SET staff_id=p.staff_id,recipient_user_id=p.student_id,recipient_name=p.student_name,
    actual_room_id=p.room_id,handed_over_at=p.starts_at,
    inspection=jsonb_build_object('identityVerified',true,'roomEmpty',true,'roomSafe',true,'equipmentReady',true,
                                 'roomCondition','Phòng sẵn sàng bàn giao','equipment',p.equipment)
FROM sample_plan p WHERE h.session_id=p.session_id;

UPDATE room_use_sessions u SET room_id=p.room_id,started_at=p.starts_at,ended_at=p.submitted_at
FROM sample_plan p WHERE u.session_id=p.session_id;

UPDATE room_use_events e SET actor_id=p.student_id,occurred_at=p.starts_at+interval '45 minutes',
    details=jsonb_build_object('message','Đã gia hạn đến 11:20','previousEndAt',p.ends_at,'requestedEndAt',p.effective_end)
FROM sample_plan p WHERE e.session_id=p.session_id AND p.sample='extension' AND e.kind='EXTEND';

UPDATE room_use_incidents i SET room_id=p.room_id,reported_by=p.student_id,reported_at=p.starts_at+interval '15 minutes',
    report='14:15 · Micro không hoạt động',status='RESOLVED',
    inspection='14:18 · Nhân viên tiếp nhận và kiểm tra micro',
    response='14:25 · Đã thay micro hỏng bằng micro dự phòng',
    equipment_condition='Micro dự phòng hoạt động tốt'
FROM sample_plan p WHERE i.session_id=p.session_id AND p.sample='incident';

UPDATE room_use_returns r SET room_id=p.room_id,actor_id=p.student_id,submitted_at=p.submitted_at,
    actual_end_at=p.submitted_at,effective_end_at=p.effective_end,
    evidence_note=CASE WHEN o.media_type IS NOT NULL
        THEN 'Nguồn ảnh: '||o.photo_source||'. Ảnh tham chiếu phòng học, chưa xác minh là phòng 107-A.'
        WHEN r.evidence_note LIKE 'Nguồn ảnh:%' THEN r.evidence_note
        ELSE 'Ảnh sơ đồ đã có trong hồ sơ mẫu. Chưa có ảnh chụp phòng học được phép sử dụng.' END
FROM sample_plan p CROSS JOIN sample_options o WHERE r.session_id=p.session_id;

INSERT INTO room_use_return_photos (session_id,position,media_type,photo)
SELECT p.session_id,1,o.media_type,o.bytes FROM sample_plan p CROSS JOIN sample_options o WHERE o.media_type IS NOT NULL
ON CONFLICT (session_id,position) DO UPDATE SET media_type=excluded.media_type,photo=excluded.photo;

UPDATE room_return_inspections i SET checked_by=p.staff_id,checked_at=p.checked_at,room_safe=true,
    room_condition='Đã kiểm tra và tiếp nhận lại phòng',
    equipment=(SELECT jsonb_agg(jsonb_build_object('name',e->>'name','quantity',(e->>'quantity')::int,'condition','OK',
        'note',CASE WHEN p.sample='incident' AND lower(e->>'name') IN ('micro','mic') THEN 'Micro dự phòng đã được kiểm tra' END))
        FROM jsonb_array_elements(p.equipment) e),
    abnormality=CASE WHEN p.sample='incident' THEN 'Micro bị hỏng trong ca sử dụng' END,
    follow_up=CASE WHEN p.sample='incident' THEN 'Đã thay micro dự phòng và kiểm tra hoạt động' END,
    confirmed_by=p.staff_id,confirmed_at=p.completed_at,completed_at=p.completed_at
FROM sample_plan p WHERE i.session_id=p.session_id;

UPDATE handover_prior_checks c SET staff_id=p.staff_id,checked_at=p.checked_at,note='Đã kiểm tra trả phòng'
FROM sample_plan p WHERE c.calendar_id=p.calendar_id;

UPDATE booking_request_completions c SET completed_at=p.completed_at
FROM sample_plan p WHERE c.request_id=p.request_id;
\endif

\if :verify
DO $$
BEGIN
    IF EXISTS (
        SELECT FROM sample_plan p
        JOIN booking_requests b ON b.id=p.request_id
        JOIN room_calendar c ON c.id=p.calendar_id
        JOIN room_use_returns r ON r.session_id=p.session_id
        JOIN room_return_inspections i ON i.session_id=p.session_id
        JOIN booking_representatives rep ON rep.request_id=p.request_id
        JOIN handover_records h ON h.session_id=p.session_id
        WHERE (b.purpose,b.attendees,b.room_id,b.start_at,b.end_at,rep.unit_name,r.submitted_at,i.completed_at) IS DISTINCT FROM
            (p.purpose,p.attendees,p.room_id,p.starts_at,p.ends_at,p.class_code,p.submitted_at,p.completed_at)
            OR c.active OR jsonb_array_length(i.equipment)<>jsonb_array_length(p.equipment)
            OR jsonb_array_length(h.inspection->'equipment')<>jsonb_array_length(p.equipment)
            OR NOT EXISTS (SELECT FROM room_use_return_photos f CROSS JOIN sample_options o
                WHERE f.session_id=p.session_id AND f.position=1
                  AND (o.media_type IS NULL OR (f.media_type=o.media_type AND f.photo=o.bytes AND
                    r.evidence_note LIKE 'Nguồn ảnh: '||o.photo_source||'%')))
            OR (SELECT count(*) FROM booking_approvals a WHERE a.request_id=p.request_id AND a.approved
                AND ((a.level=1 AND a.actor_id=p.advisor_id) OR (a.level=2 AND a.actor_id=p.pdt_id)))<>2
            OR (p.sample='incident' AND NOT EXISTS (SELECT FROM room_use_incidents x
                WHERE x.session_id=p.session_id AND x.status='RESOLVED' AND x.report LIKE '%Micro%'
                  AND x.reported_at=p.starts_at+interval '15 minutes'))
            OR (p.sample='extension' AND NOT EXISTS (SELECT FROM room_use_events ev
                WHERE ev.session_id=p.session_id AND ev.kind='EXTEND' AND ev.outcome='ACCEPTED'
                  AND (ev.details->>'requestedEndAt')::timestamptz=p.effective_end))
    ) OR (SELECT count(*) FROM sample_plan p JOIN booking_representatives r ON r.request_id=p.request_id)<>3
    THEN RAISE EXCEPTION 'Sample data verification failed'; END IF;
END $$;
SELECT 'VERIFIED' result;
\endif
\if :apply
COMMIT;
\else
ROLLBACK;
\endif
