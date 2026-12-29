-- The snapshot comparison prefix has already locked the directory.
LOCK TABLE academic_student_accounts, organizations, booking_requests, booking_representatives IN SHARE MODE;

-- Fail closed if another schema version adds references that this plan has not reviewed.
DO $$ BEGIN
    IF EXISTS (
        SELECT FROM pg_constraint fk
        WHERE fk.contype='f' AND fk.confrelid IN ('academic_students'::regclass,
             'academic_classes'::regclass,'academic_class_advisors'::regclass)
          AND (fk.conrelid,pg_get_constraintdef(fk.oid)) NOT IN (
              ('academic_student_accounts'::regclass,'FOREIGN KEY (student_code) REFERENCES academic_students(student_code)'),
              ('academic_students'::regclass,'FOREIGN KEY (class_code, major_code) REFERENCES academic_classes(code, major_code)'),
              ('academic_class_advisors'::regclass,'FOREIGN KEY (class_code) REFERENCES academic_classes(code)'),
              ('organizations'::regclass,'FOREIGN KEY (class_code) REFERENCES academic_classes(code)')
          )
    ) THEN RAISE EXCEPTION 'Unexpected directory foreign key'; END IF;
END $$;

CREATE TEMP TABLE cleanup_students ON COMMIT DROP AS
SELECT s.student_code, EXISTS(SELECT FROM academic_student_accounts a WHERE a.student_code=s.student_code) held
FROM academic_students s
WHERE NOT s.is_demo AND s.directory_scope='OUT_OF_SCOPE'
  AND NOT EXISTS(SELECT FROM target_students t WHERE t.student_code=s.student_code);

CREATE TEMP TABLE cleanup_classes ON COMMIT DROP AS
SELECT c.code,c.directory_scope, (EXISTS(SELECT FROM organizations o WHERE o.class_code=c.code)
    OR EXISTS(SELECT FROM booking_representatives b WHERE b.kind='CLASS' AND b.unit_name=c.code)
    OR EXISTS(SELECT FROM academic_students s LEFT JOIN cleanup_students d USING(student_code)
              WHERE s.class_code=c.code AND (d.student_code IS NULL OR d.held))) held
FROM academic_classes c
WHERE NOT c.is_demo AND c.directory_scope<>'IN_SCOPE'
  AND NOT EXISTS(SELECT FROM target_classes t WHERE t.class_code=c.code);

CREATE TEMP TABLE cleanup_assignments ON COMMIT DROP AS
SELECT a.class_code,a.academic_year,(coalesce(d.held,false)
    OR EXISTS(SELECT FROM booking_representatives b
              WHERE b.kind='CLASS' AND b.unit_name=a.class_code AND b.academic_year=a.academic_year)
    OR EXISTS(SELECT FROM booking_requests b JOIN organizations o ON o.id=b.organization_id
              WHERE o.class_code=a.class_code
                AND NOT EXISTS(SELECT FROM booking_representatives rep WHERE rep.request_id=b.id))) held
FROM academic_class_advisors a JOIN academic_classes c ON c.code=a.class_code
LEFT JOIN cleanup_classes d ON d.code=c.code
WHERE NOT c.is_demo
  AND NOT EXISTS(SELECT FROM target_classes t WHERE (t.class_code,t.academic_year)=(a.class_code,a.academic_year));

CREATE TEMP VIEW snapshot_report AS
WITH counts AS (
    SELECT (SELECT count(*) FROM target_students) students,
           (SELECT count(*) FROM target_classes) classes,
           (SELECT count(teacher_key) FROM target_classes) assignments,
           (SELECT count(*) FROM cleanup_students WHERE NOT held) students_to_delete,
           (SELECT count(*) FROM cleanup_classes WHERE NOT held) classes_to_delete,
           (SELECT count(*) FROM cleanup_assignments WHERE NOT held) assignments_to_delete,
           (SELECT count(*) FROM cleanup_students WHERE held) students_retained,
           (SELECT count(*) FROM cleanup_classes WHERE held) classes_retained,
           (SELECT count(*) FROM cleanup_classes WHERE held AND directory_scope='LEGACY') retained_classes_to_mark,
           (SELECT count(*) FROM cleanup_assignments WHERE held) assignments_retained,
           (SELECT count(*) FROM target_students t LEFT JOIN academic_students s USING(student_code)
            WHERE s.is_demo OR (s.full_name,s.class_code,s.cohort,s.major_code,s.directory_scope) IS DISTINCT FROM
                    (t.full_name,t.class_code,t.cohort,t.major_code,'IN_SCOPE')) student_mismatches,
           (SELECT count(*) FROM target_classes t LEFT JOIN academic_classes c ON c.code=t.class_code
            LEFT JOIN academic_class_advisors a ON (a.class_code,a.academic_year)=(t.class_code,t.academic_year)
            WHERE t.issue IS NOT NULL OR t.teacher_key IS NULL OR c.is_demo
              OR (c.major_code,c.cohort,c.directory_scope,a.teacher_key) IS DISTINCT FROM
                 (t.major_code_candidate,t.cohort,'IN_SCOPE',t.teacher_key)) class_mismatches,
           (SELECT count(*) FROM academic_students s WHERE NOT s.is_demo AND s.directory_scope<>'OUT_OF_SCOPE'
              AND NOT EXISTS(SELECT FROM target_students t WHERE t.student_code=s.student_code)) unclassified_students,
           (SELECT count(*) FROM academic_classes c WHERE NOT c.is_demo AND c.directory_scope='IN_SCOPE'
              AND NOT EXISTS(SELECT FROM target_classes t WHERE t.class_code=c.code)) unclassified_classes
)
SELECT to_jsonb(counts) || jsonb_build_object('valid', students=9685 AND classes=164 AND assignments=164
        AND student_mismatches=0 AND class_mismatches=0 AND unclassified_students=0 AND unclassified_classes=0,
        'expected_delta',false,'changes',students_to_delete+classes_to_delete+assignments_to_delete+retained_classes_to_mark) report,
    (SELECT md5(coalesce(string_agg(v,'|' ORDER BY v),'')) FROM (
        SELECT 'S'||md5(row_to_json(s)::text||d.held) v FROM cleanup_students d JOIN academic_students s USING(student_code)
        UNION ALL SELECT 'C'||md5(row_to_json(c)::text||d.held) FROM cleanup_classes d JOIN academic_classes c USING(code)
        UNION ALL SELECT 'A'||md5(row_to_json(a)::text||d.held) FROM cleanup_assignments d
            JOIN academic_class_advisors a USING(class_code,academic_year)
    ) state) state_hash
FROM counts;

-- APPLY SNAPSHOT
DELETE FROM academic_students s USING cleanup_students d WHERE s.student_code=d.student_code AND NOT d.held;
DELETE FROM academic_class_advisors a USING cleanup_assignments d
WHERE (a.class_code,a.academic_year)=(d.class_code,d.academic_year) AND NOT d.held;
DELETE FROM academic_classes c USING cleanup_classes d WHERE c.code=d.code AND NOT d.held;
UPDATE academic_classes c SET directory_scope='OUT_OF_SCOPE'
FROM cleanup_classes d WHERE c.code=d.code AND d.held AND d.directory_scope='LEGACY';

DO $$ BEGIN
    IF EXISTS(SELECT FROM cleanup_students d JOIN academic_students s USING(student_code) WHERE NOT d.held)
       OR EXISTS(SELECT FROM cleanup_classes d JOIN academic_classes c ON c.code=d.code WHERE NOT d.held)
       OR EXISTS(SELECT FROM cleanup_assignments d JOIN academic_class_advisors a USING(class_code,academic_year) WHERE NOT d.held)
       OR (SELECT count(*) FROM academic_students WHERE NOT is_demo AND directory_scope='IN_SCOPE')<>9685
       OR (SELECT count(*) FROM academic_classes WHERE NOT is_demo AND directory_scope='IN_SCOPE')<>164
    THEN RAISE EXCEPTION 'Cleanup verification failed'; END IF;
END $$;
