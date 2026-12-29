LOCK TABLE academic_students, academic_classes, academic_class_advisors IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE academic_teachers, academic_majors IN SHARE MODE;

CREATE TEMP TABLE source_classes ON COMMIT DROP AS
SELECT c.* FROM payload CROSS JOIN LATERAL
    jsonb_to_recordset(convert_from(decode(data,'base64'),'UTF8')::jsonb->'classes')
    AS c(class_code text, cohort text, major_code_candidate text, source_line int);
CREATE TEMP TABLE source_advisors ON COMMIT DROP AS
SELECT a.* FROM payload CROSS JOIN LATERAL
    jsonb_to_recordset(convert_from(decode(data,'base64'),'UTF8')::jsonb->'advisors')
    AS a(class_code text, advisor_name text, advisor_email text, academic_year text, source_ref text, source_line int);
CREATE TEMP TABLE source_students ON COMMIT DROP AS
SELECT s.* FROM payload CROSS JOIN LATERAL
    jsonb_to_recordset(convert_from(decode(data,'base64'),'UTF8')::jsonb->'students')
    AS s(student_code text, full_name text, class_code text, source_line int);

CREATE UNIQUE INDEX ON source_classes(class_code);
CREATE UNIQUE INDEX ON source_advisors(class_code);
CREATE UNIQUE INDEX ON source_students(student_code);

CREATE TEMP TABLE target_classes ON COMMIT DROP AS
SELECT source.*,a.academic_year,a.source_ref,a.source_line advisor_line,t.teacher_key,
       CASE WHEN c.is_demo THEN 'DEMO_CLASS_COLLISION'
            WHEN m.code IS NULL THEN 'MAJOR_NOT_FOUND'
            WHEN c.code IS NOT NULL AND (c.major_code,c.cohort) IS DISTINCT FROM (m.code,source.cohort)
              THEN 'EXISTING_CLASS_MISMATCH'
            WHEN t.matches<>1 THEN 'ADVISOR_EMAIL_MISSING_OR_AMBIGUOUS'
            WHEN lower(normalize(regexp_replace(trim(t.full_name),'[[:space:]]+',' ','g'))) IS DISTINCT FROM
                 lower(normalize(regexp_replace(trim(a.advisor_name),'[[:space:]]+',' ','g')))
              THEN 'ADVISOR_NAME_MISMATCH'
            WHEN assignment.teacher_key IS NOT NULL AND assignment.teacher_key IS DISTINCT FROM t.teacher_key
              THEN 'EXISTING_ADVISOR_MISMATCH' END issue
FROM source_classes source JOIN source_advisors a USING(class_code)
LEFT JOIN academic_classes c ON c.code=source.class_code
LEFT JOIN academic_majors m ON m.code=source.major_code_candidate AND NOT m.is_demo
LEFT JOIN academic_class_advisors assignment ON assignment.class_code=source.class_code
    AND assignment.academic_year=a.academic_year
LEFT JOIN LATERAL (
    SELECT count(*) matches,min(teacher_key) teacher_key,min(full_name) full_name
    FROM academic_teachers WHERE lower(trim(email))=lower(trim(a.advisor_email)) AND NOT is_demo
) t ON true;

CREATE TEMP TABLE target_students ON COMMIT DROP AS
SELECT source.*,c.cohort,c.major_code_candidate major_code,
       exists(SELECT FROM academic_students old WHERE old.student_code=source.student_code AND old.is_demo) collision
FROM source_students source JOIN target_classes c USING(class_code);

CREATE TEMP VIEW snapshot_report AS
WITH tally AS (
    SELECT
      (SELECT count(*) FROM target_classes t LEFT JOIN academic_classes c ON c.code=t.class_code
         WHERE c.code IS NULL OR c.directory_scope<>'IN_SCOPE') classes_to_activate,
      (SELECT count(*) FROM academic_classes c WHERE NOT c.is_demo AND c.directory_scope<>'OUT_OF_SCOPE'
         AND NOT EXISTS(SELECT FROM target_classes WHERE class_code=c.code)) classes_to_retire,
      (SELECT count(*) FROM target_classes t LEFT JOIN academic_class_advisors a ON a.class_code=t.class_code
         AND a.academic_year=t.academic_year WHERE a.teacher_key IS NULL) assignments_to_link,
      (SELECT count(*) FROM target_students t LEFT JOIN academic_students s USING(student_code)
         WHERE (s.full_name,s.class_code,s.major_code,s.cohort,s.directory_scope)
               IS DISTINCT FROM (t.full_name,t.class_code,t.major_code,t.cohort,'IN_SCOPE')) students_to_sync,
      (SELECT count(*) FROM academic_students s WHERE NOT s.is_demo AND s.directory_scope<>'OUT_OF_SCOPE'
         AND NOT EXISTS(SELECT FROM target_students WHERE student_code=s.student_code)) students_to_retire
)
SELECT to_jsonb(tally) || jsonb_build_object(
    'students',(SELECT count(*) FROM target_students),
    'classes',(SELECT count(*) FROM target_classes),
    'assignments',(SELECT count(teacher_key) FROM target_classes),
    'advisors',(SELECT count(DISTINCT teacher_key) FROM target_classes),
    'students_by_cohort',(SELECT jsonb_object_agg(cohort,total) FROM (SELECT cohort,count(*) total FROM target_students GROUP BY cohort) q),
    'classes_by_cohort',(SELECT jsonb_object_agg(cohort,total) FROM (SELECT cohort,count(*) total FROM target_classes GROUP BY cohort) q),
    'issues',(SELECT coalesce(jsonb_agg(to_jsonb(i)),'[]') FROM
       (SELECT source_line,issue FROM target_classes WHERE issue IS NOT NULL
        UNION ALL SELECT source_line,'DEMO_STUDENT_COLLISION' FROM target_students WHERE collision LIMIT 60) i),
    'changes',classes_to_activate+classes_to_retire+assignments_to_link+students_to_sync+students_to_retire,
    'valid',(SELECT count(*)=9685 AND NOT bool_or(collision) FROM target_students)
       AND (SELECT count(*)=164 AND count(DISTINCT teacher_key)=15 AND count(issue)=0 FROM target_classes),
    'expected_delta',false) report,
    (SELECT md5(coalesce(string_agg(v,'|' ORDER BY v),'')) FROM (
        SELECT 'S'||md5(row_to_json(s)::text) v FROM academic_students s WHERE NOT s.is_demo
        UNION ALL SELECT 'C'||md5(row_to_json(c)::text) FROM academic_classes c WHERE NOT c.is_demo
        UNION ALL SELECT 'A'||md5(row_to_json(a)::text) FROM academic_class_advisors a
        UNION ALL SELECT 'T'||md5(row_to_json(t)::text) FROM academic_teachers t
    ) current_state) state_hash
FROM tally;

-- APPLY SNAPSHOT
UPDATE academic_students s SET directory_scope='OUT_OF_SCOPE'
WHERE NOT s.is_demo AND s.directory_scope<>'OUT_OF_SCOPE'
  AND NOT EXISTS(SELECT FROM target_students t WHERE t.student_code=s.student_code);
UPDATE academic_classes c SET directory_scope='OUT_OF_SCOPE'
WHERE NOT c.is_demo AND c.directory_scope<>'OUT_OF_SCOPE'
  AND NOT EXISTS(SELECT FROM target_classes t WHERE t.class_code=c.code);

INSERT INTO academic_classes AS existing(code,major_code,cohort,source_line,directory_scope)
SELECT class_code,major_code_candidate,cohort,source_line,'IN_SCOPE' FROM target_classes
ON CONFLICT (code) DO UPDATE SET directory_scope='IN_SCOPE'
WHERE existing.directory_scope IS DISTINCT FROM 'IN_SCOPE';

INSERT INTO academic_class_advisors AS existing(class_code,academic_year,teacher_key,source_ref,source_line)
SELECT class_code,academic_year,teacher_key,source_ref,advisor_line FROM target_classes
ON CONFLICT (class_code,academic_year) DO UPDATE SET
    teacher_key=excluded.teacher_key, source_ref=excluded.source_ref, source_line=excluded.source_line
WHERE existing.teacher_key IS NULL;

INSERT INTO academic_students AS existing(student_code,full_name,class_code,major_code,cohort,source_line,
    directory_scope,source_ref,source_academic_year,source_semester)
SELECT student_code,full_name,class_code,major_code,cohort,source_line,
    'IN_SCOPE','students_final_v6.csv',NULL,NULL FROM target_students
ON CONFLICT (student_code) DO UPDATE SET full_name=excluded.full_name, class_code=excluded.class_code,
    major_code=excluded.major_code,cohort=excluded.cohort,source_line=excluded.source_line,
    directory_scope=excluded.directory_scope,source_ref=excluded.source_ref,
    source_academic_year=NULL,source_semester=NULL
WHERE (existing.full_name,existing.class_code,existing.major_code,existing.cohort,existing.directory_scope)
    IS DISTINCT FROM (excluded.full_name,excluded.class_code,excluded.major_code,excluded.cohort,excluded.directory_scope);

DO $$ BEGIN
    IF (SELECT count(*) FROM academic_students WHERE NOT is_demo AND directory_scope='IN_SCOPE')<>9685
      OR (SELECT count(*) FROM academic_classes WHERE NOT is_demo AND directory_scope='IN_SCOPE')<>164
      OR (SELECT count(*) FROM academic_class_advisors a JOIN academic_classes c ON c.code=a.class_code
          WHERE NOT c.is_demo AND c.directory_scope='IN_SCOPE' AND a.academic_year='2026-2027'
          AND a.teacher_key IS NOT NULL)<>164
    THEN RAISE EXCEPTION 'V6 database verification failed'; END IF;
END $$;
