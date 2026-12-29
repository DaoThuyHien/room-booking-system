-- Run explicitly for the primary local website after Flyway V13 and DemoSeeder.
BEGIN;
DO $setup$
DECLARE
    student_id bigint;
    advisor_id bigint;
    manager_id bigint;
BEGIN
    -- Serialize with the directory import and with concurrent setup attempts.
    PERFORM pg_advisory_xact_lock(71001010);

    SELECT id INTO STRICT student_id FROM users WHERE user_code='SV-DEMO-01' AND email='demo@vnu.edu.vn'
        AND full_name='Sinh viên Demo' AND role='STUDENT' AND active;
    SELECT id INTO STRICT advisor_id FROM users WHERE user_code='CVHT-DEMO-01' AND email='cvht.demo@vnu.edu.vn'
        AND full_name='Cố vấn Demo' AND role='ADVISOR' AND active;
    SELECT id INTO STRICT manager_id FROM users WHERE user_code='CLB-DEMO-01' AND email='clb.demo@vnu.edu.vn'
        AND full_name='Chủ nhiệm CLB Demo' AND role='CLUB_MANAGER' AND active;
    IF NOT EXISTS (SELECT FROM users WHERE user_code='PDT-DEMO-01' AND email='pdt.demo@vnu.edu.vn' AND role='PDT' AND active)
        OR NOT EXISTS (SELECT FROM users WHERE user_code='NVPCG-DEMO-01' AND email='staff.demo@example.invalid' AND role='LECTURE_STAFF' AND active) THEN
        RAISE EXCEPTION 'Start the V13 backend with APP_DEMO=true before setting up the directory';
    END IF;

    INSERT INTO academic_faculties(code,name,source_line,is_demo)
        VALUES ('SH-DEMO','Khoa Demo',2,true) ON CONFLICT (code) DO NOTHING;
    INSERT INTO academic_majors(code,faculty_code,name,source_line,is_demo)
        VALUES ('SH-DEMO','SH-DEMO','Ngành Demo',2,true) ON CONFLICT (code) DO NOTHING;
    INSERT INTO academic_classes(code,major_code,cohort,source_line,is_demo)
        VALUES ('K71-DEMO','SH-DEMO','K71',2,true) ON CONFLICT (code) DO NOTHING;
    INSERT INTO academic_teachers(teacher_key,full_name,email,faculty_code,source_line,is_demo)
        VALUES ('SH-DEMO-GVCN','Cố vấn Demo','cvht.demo@vnu.edu.vn','SH-DEMO',2,true)
        ON CONFLICT (teacher_key) DO NOTHING;
    INSERT INTO academic_students(student_code,full_name,cohort,major_code,class_code,source_line,
                                  source_academic_year,source_semester,directory_scope,is_demo)
        VALUES ('SH-DEMO-SV01','Sinh viên Demo','K71','SH-DEMO','K71-DEMO',2,NULL,NULL,'IN_SCOPE',true)
        ON CONFLICT (student_code) DO NOTHING;
    INSERT INTO academic_clubs(organization_id,organization_name,is_demo)
        VALUES (900001,'CLB Demo',true) ON CONFLICT (organization_id) DO NOTHING;

    IF NOT EXISTS (SELECT FROM academic_faculties WHERE code='SH-DEMO' AND is_demo)
        OR NOT EXISTS (SELECT FROM academic_majors WHERE code='SH-DEMO' AND faculty_code='SH-DEMO' AND is_demo)
        OR NOT EXISTS (SELECT FROM academic_classes WHERE code='K71-DEMO' AND major_code='SH-DEMO' AND cohort='K71' AND is_demo)
        OR NOT EXISTS (SELECT FROM academic_teachers WHERE teacher_key='SH-DEMO-GVCN' AND faculty_code='SH-DEMO'
                       AND email='cvht.demo@vnu.edu.vn' AND full_name='Cố vấn Demo' AND is_demo)
        OR NOT EXISTS (SELECT FROM academic_students WHERE student_code='SH-DEMO-SV01' AND class_code='K71-DEMO'
                       AND cohort='K71' AND directory_scope='IN_SCOPE' AND is_demo)
        OR NOT EXISTS (SELECT FROM academic_clubs WHERE organization_id=900001 AND organization_name IN ('CLB Demo','Câu lạc bộ Demo') AND is_demo) THEN
        RAISE EXCEPTION 'A reserved directory identifier is occupied or has a different configuration';
    END IF;

    UPDATE academic_clubs SET organization_name='CLB Demo'
        WHERE organization_id=900001 AND is_demo AND organization_name='Câu lạc bộ Demo';

    INSERT INTO academic_class_advisors(class_code,academic_year,teacher_key,source_line)
        VALUES ('K71-DEMO','2026-2027','SH-DEMO-GVCN',2) ON CONFLICT (class_code,academic_year) DO NOTHING;
    INSERT INTO academic_student_accounts(user_id,student_code)
        VALUES (student_id,'SH-DEMO-SV01') ON CONFLICT DO NOTHING;

    IF NOT EXISTS (SELECT FROM academic_class_advisors WHERE class_code='K71-DEMO' AND academic_year='2026-2027'
                   AND teacher_key='SH-DEMO-GVCN')
        OR NOT EXISTS (SELECT FROM academic_student_accounts WHERE user_id=student_id AND student_code='SH-DEMO-SV01') THEN
        RAISE EXCEPTION 'The demo student or advisor already has a different assignment';
    END IF;

    -- Reserve stable IDs without rewriting the two legacy demo organizations or their past bookings.
    INSERT INTO organizations(id,name,type,approver_id,class_code,club_id,confirmer_role) VALUES
        (900001,'Lớp K71-DEMO','CLASS',advisor_id,'K71-DEMO',NULL,NULL),
        (900002,'CLB Demo','CLUB',manager_id,NULL,900001,NULL),
        (900003,'Nhóm học tập Demo','OTHER',advisor_id,NULL,NULL,'Phụ trách nhóm')
    ON CONFLICT DO NOTHING;
    IF NOT EXISTS (SELECT FROM organizations WHERE id=900001 AND type='CLASS' AND active
                   AND class_code='K71-DEMO' AND approver_id=advisor_id)
        OR NOT EXISTS (SELECT FROM organizations WHERE id=900002 AND type='CLUB' AND active
                       AND club_id=900001 AND approver_id=manager_id)
        OR NOT EXISTS (SELECT FROM organizations WHERE id=900003 AND type='OTHER' AND active
                       AND name='Nhóm học tập Demo' AND confirmer_role='Phụ trách nhóm' AND approver_id=advisor_id) THEN
        RAISE EXCEPTION 'The demo organizations already have a different assignment';
    END IF;

    INSERT INTO organization_members(organization_id,user_id,can_book)
        VALUES (900001,student_id,true),(900002,student_id,true),(900003,student_id,true)
    ON CONFLICT (organization_id,user_id) DO NOTHING;
    IF (SELECT count(*) FROM organization_members
        WHERE organization_id IN (900001,900002,900003) AND user_id=student_id AND can_book) <> 3 THEN
        RAISE EXCEPTION 'A demo representation permission was withdrawn. Review it before re-running setup';
    END IF;
END $setup$;
COMMIT;

SELECT dataset, real_rows, demo_rows FROM (
    SELECT 'students_in_scope' dataset,count(*) FILTER (WHERE NOT is_demo) real_rows,
           count(*) FILTER (WHERE is_demo) demo_rows FROM academic_students WHERE directory_scope='IN_SCOPE'
    UNION ALL SELECT 'classes',count(*) FILTER (WHERE NOT is_demo),count(*) FILTER (WHERE is_demo) FROM academic_classes
    UNION ALL SELECT 'teachers',count(*) FILTER (WHERE NOT is_demo),count(*) FILTER (WHERE is_demo) FROM academic_teachers
    UNION ALL SELECT 'advisors_2026_2027',count(*) FILTER (WHERE NOT c.is_demo),count(*) FILTER (WHERE c.is_demo)
        FROM academic_class_advisors a JOIN academic_classes c ON c.code=a.class_code WHERE a.academic_year='2026-2027'
    UNION ALL SELECT 'clubs',count(*) FILTER (WHERE NOT is_demo),count(*) FILTER (WHERE is_demo) FROM academic_clubs
) AS counts;
