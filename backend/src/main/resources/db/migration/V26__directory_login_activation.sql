ALTER TABLE users
    ADD COLUMN directory_login_enabled boolean NOT NULL DEFAULT true,
    ADD COLUMN login_failed_count smallint NOT NULL DEFAULT 0 CHECK (login_failed_count BETWEEN 0 AND 5),
    ADD COLUMN login_failure_window_started_at timestamptz;

-- Source accounts are linked by the provisioning identifiers. Demo accounts
-- and legacy accounts merely linked to a student's profile retain their login.
CREATE VIEW source_directory_accounts AS
SELECT u.id user_id,s.student_code,null::varchar(64) teacher_key
FROM academic_student_accounts a JOIN academic_students s USING(student_code)
JOIN users u ON u.id=a.user_id
WHERE NOT s.is_demo AND u.role='STUDENT' AND u.user_code=s.student_code
  AND lower(u.email)=lower(s.student_code)||'.demo@vnu.edu.vn'
UNION ALL
SELECT u.id,null::varchar(64),t.teacher_key
FROM academic_teacher_accounts a JOIN academic_teachers t USING(teacher_key)
JOIN users u ON u.id=a.user_id
WHERE NOT t.is_demo AND u.role='ADVISOR' AND u.user_code='GV-'||t.teacher_key;

WITH locked AS (
    UPDATE users u
    SET directory_login_enabled=false,
        password_hash='$2a$12$Vua0NlvLs3yVnkb66jY07OXYCaPy4D/ep53KaMiEv4K2FWH.jA3S2',
        controlled_directory_password=false
    FROM source_directory_accounts a WHERE a.user_id=u.id
    RETURNING u.id
)
DELETE FROM auth_sessions s USING locked a WHERE s.user_id=a.id;
