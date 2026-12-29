-- Load in the isolated studenthub-2b-demo project after representative_fixture.sql.
BEGIN;
DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM academic_student_accounts a JOIN users u ON u.id=a.user_id
                   WHERE u.user_code='SV-DEMO-01' AND a.student_code='DEMO-2B-01')
       OR EXISTS (SELECT FROM academic_students WHERE student_code<>'DEMO-2B-01')
       OR EXISTS (SELECT FROM rooms WHERE catalog_source='CSV' AND name NOT LIKE 'ZZ-2C-%')
    THEN RAISE EXCEPTION 'Requires the isolated 2B synthetic demo'; END IF;
END $$;

INSERT INTO rooms(id,name,building,floor_no,capacity,status,catalog_source,loan_authorized,listed) VALUES
    (20001,'ZZ-2C-SMALL','E3',1,29,'AVAILABLE','CSV',true,true),
    (20002,'ZZ-2C-BUSY','G2',1,32,'AVAILABLE','CSV',true,true),
    (20003,'ZZ-2C-35A','E3',4,35,'AVAILABLE','CSV',true,true),
    (20004,'ZZ-2C-35B','E3',4,35,'AVAILABLE','CSV',true,true),
    (20005,'ZZ-2C-35C','G2',4,35,'AVAILABLE','CSV',true,true),
    (20006,'ZZ-2C-35D','E5',5,35,'AVAILABLE','CSV',true,true),
    (20007,'ZZ-2C-35E','E3',NULL,35,'AVAILABLE','CSV',true,true),
    (20008,'ZZ-2C-45','G2',3,45,'AVAILABLE','CSV',true,true),
    (20009,'ZZ-2C-60','G2',1,60,'AVAILABLE','CSV',true,true),
    (20010,'ZZ-2C-75','E3',1,75,'AVAILABLE','CSV',true,true),
    (20011,'ZZ-2C-80','E3',NULL,80,'AVAILABLE','CSV',true,true),
    (20012,'ZZ-2C-310A','E3',2,310,'AVAILABLE','CSV',true,true),
    (20013,'ZZ-2C-310B','G2',3,310,'AVAILABLE','CSV',true,true),
    (20014,'ZZ-2C-NO-LOAN','G2',1,30,'AVAILABLE','CSV',false,true),
    (20015,'ZZ-2C-LOCKED','G2',1,30,'LOCKED','CSV',true,true),
    (20016,'ZZ-2C-MAINTENANCE','G2',1,30,'MAINTENANCE','CSV',true,true),
    (20017,'ZZ-2C-UNLISTED','G2',1,30,'AVAILABLE','CSV',true,false)
ON CONFLICT (name) DO NOTHING;

-- Use a Monday at least two weeks ahead, plus a lesson in one recommended room
-- on Tuesday to verify checking every session. Same-week reruns reuse both rows.
WITH week AS (
    SELECT date_trunc('week', CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh') + interval '3 weeks' monday
), lessons AS (
    SELECT r.id, 'Kiểm thử 2C · ' || r.name AS title,
           (week.monday + offsets.day_offset + interval '9 hours') AT TIME ZONE 'Asia/Ho_Chi_Minh' AS start_at
    FROM (VALUES ('ZZ-2C-BUSY',interval '0 day'), ('ZZ-2C-35A',interval '1 day')) offsets(name,day_offset)
    JOIN rooms r ON r.name=offsets.name CROSS JOIN week
)
INSERT INTO room_calendar(room_id,kind,title,start_at,end_at,occupied_until)
SELECT id,'TEACHING',title,start_at,start_at + interval '1 hour',start_at + interval '75 minutes'
FROM lessons
ON CONFLICT DO NOTHING;

COMMIT;
SELECT r.name AS phong_khong_ranh, c.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh' AS gio_viet_nam
FROM room_calendar c JOIN rooms r ON r.id=c.room_id
WHERE c.title='Kiểm thử 2C · ' || r.name AND c.start_at > CURRENT_TIMESTAMP
ORDER BY c.start_at;
