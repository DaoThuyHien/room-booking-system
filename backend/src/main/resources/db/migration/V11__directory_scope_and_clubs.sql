ALTER TABLE academic_students
    ADD COLUMN directory_scope text NOT NULL DEFAULT 'LEGACY'
        CHECK (directory_scope IN ('LEGACY', 'IN_SCOPE', 'OUT_OF_SCOPE')),
    ALTER COLUMN source_academic_year DROP NOT NULL,
    ALTER COLUMN source_semester DROP NOT NULL,
    ADD CONSTRAINT scoped_student_has_class CHECK (directory_scope <> 'IN_SCOPE' OR
        (class_code IS NOT NULL AND cohort IS NOT NULL AND cohort IN ('K68','K69','K70','K71')));

-- Only an explicit administrative link associates a signed-in identity with a directory entry.
CREATE TABLE academic_student_accounts (
    user_id bigint PRIMARY KEY REFERENCES users(id),
    student_code varchar(64) NOT NULL UNIQUE REFERENCES academic_students(student_code)
);

-- organizations holds operational P1 representatives and requires an authenticated approver.
CREATE TABLE academic_clubs (
    organization_id integer PRIMARY KEY CHECK (organization_id > 0),
    organization_name text NOT NULL CHECK (btrim(organization_name) <> '')
);
CREATE EXTENSION IF NOT EXISTS unaccent;
