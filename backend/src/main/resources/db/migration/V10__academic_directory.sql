-- Academic directory records do not provision accounts or grant P1 privileges.
CREATE TABLE academic_faculties (
    code varchar(64) PRIMARY KEY,
    name varchar(250) NOT NULL,
    source_line integer NOT NULL CHECK (source_line > 1)
);

CREATE TABLE academic_majors (
    code varchar(64) PRIMARY KEY,
    faculty_code varchar(64) NOT NULL REFERENCES academic_faculties(code),
    name varchar(250) NOT NULL,
    english_name varchar(250),
    source_line integer NOT NULL CHECK (source_line > 1)
);
CREATE INDEX academic_majors_faculty ON academic_majors(faculty_code, code);

CREATE TABLE academic_classes (
    code varchar(64) PRIMARY KEY,
    major_code varchar(64) NOT NULL REFERENCES academic_majors(code),
    cohort varchar(16) NOT NULL CHECK (cohort ~ '^K[0-9]+$'),
    source_group varchar(250),
    source_line integer NOT NULL CHECK (source_line > 1),
    UNIQUE (code, major_code)
);
CREATE INDEX academic_classes_major_cohort ON academic_classes(major_code, cohort, code);
CREATE INDEX academic_classes_cohort ON academic_classes(cohort, code);

CREATE TABLE academic_students (
    student_code varchar(64) PRIMARY KEY,
    full_name varchar(250) NOT NULL,
    cohort varchar(16) CHECK (cohort ~ '^K[0-9]+$'),
    major_code varchar(64) REFERENCES academic_majors(code),
    class_code varchar(64),
    email varchar(254),
    source_group varchar(250),
    source_ref varchar(250),
    source_academic_year varchar(9) NOT NULL DEFAULT '2025-2026',
    source_semester smallint NOT NULL DEFAULT 2,
    verification_status text NOT NULL DEFAULT 'SOURCE_ONLY' CHECK (verification_status = 'SOURCE_ONLY'),
    source_line integer NOT NULL CHECK (source_line > 1),
    CHECK (class_code IS NULL OR major_code IS NOT NULL),
    FOREIGN KEY (class_code, major_code) REFERENCES academic_classes(code, major_code)
);
CREATE INDEX academic_students_major ON academic_students(major_code);
CREATE INDEX academic_students_class ON academic_students(class_code);

CREATE TABLE academic_teachers (
    teacher_key varchar(64) PRIMARY KEY,
    official_code varchar(64) UNIQUE,
    full_name varchar(250) NOT NULL,
    email varchar(254),
    academic_title varchar(250),
    academic_degree varchar(250),
    faculty_code varchar(64) REFERENCES academic_faculties(code),
    source_status varchar(64),
    source_ref varchar(250),
    source_line integer NOT NULL CHECK (source_line > 1)
);
CREATE INDEX academic_teachers_faculty ON academic_teachers(faculty_code);

CREATE TABLE academic_class_advisors (
    class_code varchar(64) NOT NULL REFERENCES academic_classes(code),
    academic_year varchar(9) NOT NULL CHECK (academic_year ~ '^[0-9]{4}-[0-9]{4}$'),
    teacher_key varchar(64) REFERENCES academic_teachers(teacher_key),
    source_ref varchar(250),
    source_line integer NOT NULL CHECK (source_line > 1),
    PRIMARY KEY (class_code, academic_year)
);
CREATE INDEX academic_class_advisors_teacher ON academic_class_advisors(teacher_key);
