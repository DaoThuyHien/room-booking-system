LOCK TABLE academic_students IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE academic_classes, academic_class_advisors, academic_teachers IN SHARE MODE;
CREATE TEMP TABLE target ON COMMIT DROP AS
SELECT r.*, c.major_code,c.cohort,
    CASE WHEN c.code IS NULL OR c.is_demo THEN 'CLASS_NOT_FOUND'
         WHEN c.cohort IS DISTINCT FROM CASE left(r.student_code,2)
              WHEN '23' THEN 'K68' WHEN '24' THEN 'K69' WHEN '25' THEN 'K70' WHEN '26' THEN 'K71' END
              OR substring(r.class_code FROM '^K[0-9]+') IS DISTINCT FROM c.cohort THEN 'COHORT_MISMATCH'
         WHEN t.teacher_key IS NULL OR t.is_demo THEN 'ADVISOR_MISSING'
         WHEN nullif(btrim(t.full_name),'') IS NULL THEN 'ADVISOR_NAME_MISSING'
         WHEN t.email IS NULL OR t.email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
              THEN 'ADVISOR_EMAIL_MISSING_OR_INVALID'
    END AS issue
FROM payload, jsonb_to_recordset(convert_from(decode(data,'base64'),'UTF8')::jsonb)
    AS r(student_code text, full_name text, class_code text, source_line integer)
LEFT JOIN academic_classes c ON c.code=r.class_code
LEFT JOIN academic_class_advisors a ON a.class_code=c.code AND a.academic_year='2026-2027'
LEFT JOIN academic_teachers t ON t.teacher_key=a.teacher_key;

CREATE UNIQUE INDEX ON target(student_code);
CREATE TEMP TABLE delta ON COMMIT DROP AS
SELECT coalesce(t.student_code,s.student_code) student_code,coalesce(t.cohort,s.cohort,'UNKNOWN') cohort,
    CASE WHEN t.student_code IS NULL THEN CASE WHEN s.directory_scope<>'OUT_OF_SCOPE' THEN 'remove' ELSE 'historical' END
         WHEN s.student_code IS NULL THEN 'insert'
         WHEN (s.directory_scope,s.full_name,s.class_code,s.major_code,s.cohort,s.source_line)
              IS DISTINCT FROM ('IN_SCOPE',t.full_name,t.class_code,t.major_code,t.cohort,t.source_line) THEN 'update'
         ELSE 'unchanged' END action
FROM target t FULL JOIN (SELECT * FROM academic_students WHERE NOT is_demo) s USING(student_code);

CREATE TEMP VIEW snapshot_report AS
WITH counts AS (
    SELECT count(*) FILTER (WHERE action='insert') inserted, count(*) FILTER (WHERE action='update') updated,
           count(*) FILTER (WHERE action='unchanged') unchanged, count(*) FILTER (WHERE action='remove') removed,
           count(*) FILTER (WHERE action<>'insert') physical_before,count(*) physical_after FROM delta
), groups AS (
    SELECT action,jsonb_object_agg(cohort,n) by_cohort FROM
       (SELECT action,cohort,count(*) n FROM delta GROUP BY action,cohort) g GROUP BY action
), details AS (
    SELECT coalesce((SELECT jsonb_object_agg(cohort,n) FROM
        (SELECT coalesce(cohort,'UNKNOWN') cohort,count(*) n FROM target GROUP BY 1) g),'{}') cohorts,
        coalesce((SELECT by_cohort FROM groups WHERE action='insert'),'{}') added_by_cohort,
        coalesce((SELECT by_cohort FROM groups WHERE action='remove'),'{}') removed_by_cohort,
        (SELECT count(*) FROM target WHERE issue IS NOT NULL) invalid_rows,
        (SELECT coalesce(jsonb_agg(to_jsonb(i)),'[]') FROM
            (SELECT source_line,issue FROM target WHERE issue IS NOT NULL ORDER BY source_line LIMIT 100) i) issues
)
SELECT to_jsonb(counts) || to_jsonb(details) || jsonb_build_object(
    'expected_cohorts','{"K68":1753,"K69":2912,"K70":3970,"K71":4129}'::jsonb,
    'target_scope',(SELECT count(*) FROM target),
    'in_scope_before',(SELECT count(*) FROM academic_students WHERE directory_scope='IN_SCOPE' AND NOT is_demo),
    'valid',invalid_rows=0 AND NOT EXISTS (
        SELECT FROM target t JOIN academic_students s USING(student_code) WHERE s.is_demo
    ) AND cohorts='{"K68":1753,"K69":2912,"K70":3970,"K71":4129}'::jsonb,
    'expected_delta',(inserted=0 AND updated=0 AND removed=0) OR
       (added_by_cohort='{"K71":4129}'::jsonb AND removed_by_cohort='{"K67":695,"K70":6}'::jsonb
        AND updated+unchanged=8635)
) report, (SELECT md5(coalesce(string_agg(student_code || ':' || action,',' ORDER BY student_code),''))
           FROM delta) state_hash
FROM counts,details;

-- APPLY SNAPSHOT
UPDATE academic_students s SET directory_scope='OUT_OF_SCOPE'
FROM delta d WHERE d.action='remove' AND d.student_code=s.student_code;

INSERT INTO academic_students AS s (student_code, full_name, class_code, major_code, cohort, source_line,
    directory_scope,source_ref,source_academic_year,source_semester)
SELECT t.student_code,t.full_name,t.class_code,t.major_code,t.cohort,t.source_line,
    'IN_SCOPE','students_final_v5.csv',NULL,NULL
FROM target t JOIN delta d USING(student_code) WHERE d.action IN ('insert','update')
ON CONFLICT (student_code) DO UPDATE SET full_name=excluded.full_name,class_code=excluded.class_code,
    major_code=excluded.major_code,cohort=excluded.cohort,source_line=excluded.source_line,
    directory_scope=excluded.directory_scope,source_ref=excluded.source_ref,source_academic_year=NULL,source_semester=NULL
WHERE NOT s.is_demo;
