ALTER TABLE users DROP CONSTRAINT users_role_check,
    ADD CHECK (role IN ('STUDENT','ADVISOR','CLUB_MANAGER','PDT','LECTURE_STAFF')),
    ADD COLUMN notification_email varchar(150)
        CHECK (notification_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$');

ALTER TABLE academic_faculties ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE academic_majors ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE academic_classes ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE academic_students ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE academic_teachers ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE academic_clubs ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
