-- Install only on a separate, empty academic directory with demo accounts.
BEGIN;
DO $$ BEGIN
    IF EXISTS (SELECT FROM academic_students) OR EXISTS (SELECT FROM academic_classes)
       OR EXISTS (SELECT FROM academic_clubs) OR EXISTS (SELECT FROM rooms WHERE catalog_source='CSV')
       OR NOT EXISTS (SELECT FROM users WHERE user_code='SV-DEMO-01' AND role='STUDENT')
    THEN RAISE EXCEPTION 'Requires an isolated empty academic directory with demo users'; END IF;
END $$;
INSERT INTO academic_faculties VALUES ('QA','Khoa Demo',2);
INSERT INTO academic_majors(code,faculty_code,name,source_line) VALUES ('QA','QA','Ngành Demo',2);
INSERT INTO academic_classes(code,major_code,cohort,source_line) VALUES ('K71-DEMO','QA','K71',2);
INSERT INTO academic_students(student_code,full_name,class_code,major_code,cohort,source_line,directory_scope)
VALUES ('DEMO-2B-01','Sinh viên Demo','K71-DEMO','QA','K71',2,'IN_SCOPE');
INSERT INTO academic_student_accounts SELECT id,'DEMO-2B-01' FROM users WHERE user_code='SV-DEMO-01';
INSERT INTO academic_teachers(teacher_key,full_name,email,source_line)
SELECT 'QA-GVCN',full_name,email,2 FROM users WHERE user_code='CVHT-DEMO-01';
INSERT INTO academic_class_advisors(class_code,academic_year,teacher_key,source_line) VALUES ('K71-DEMO','2026-2027','QA-GVCN',2);
INSERT INTO academic_clubs VALUES (1,'Câu lạc bộ Đồ họa Demo'),(2,'Câu lạc bộ Âm nhạc Demo'),(3,'Câu lạc bộ Học thuật Demo');
UPDATE organizations SET class_code='K71-DEMO' WHERE id=1 AND type='CLASS';
UPDATE organizations SET club_id=1 WHERE id=2 AND type='CLUB';
INSERT INTO organizations(id,name,type,approver_id,confirmer_role)
SELECT 3,'Nhóm học tập Demo','OTHER',id,'Phụ trách nhóm' FROM users WHERE user_code='CVHT-DEMO-01';
INSERT INTO organization_members SELECT 3,id,true FROM users WHERE user_code='SV-DEMO-01';
COMMIT;
