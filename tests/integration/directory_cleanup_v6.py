"""Exercise V6 cleanup on the isolated studenthub-cleanup-v6-qa Compose project."""
import argparse
import csv
import json
from pathlib import Path
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools/academic_directory"))
from cleanup_v6 import cleanup_transaction, verify_backup
from sync_v6 import COHORTS, read_snapshot


def populate(folder):
    cohorts = {}
    classes, students, advisors = [], [], []
    for cohort, (size, count) in COHORTS.items():
        split, remainder = divmod(size, count)
        offset = 0
        for i in range(count):
            code = f"{cohort}-QA-{i + 1:02d}"
            slots = split + (i < remainder)
            teacher = len(classes) % 15 + 1
            classes.append([code, cohort, "QA6", slots, "MATCHED"])
            advisors.append([code, f"Giảng viên QA {teacher}", f"qa.teacher{teacher}@example.invalid", "2026-2027", "QA"])
            for j in range(slots):
                students.append([f"{int(cohort[1:])-45}{offset+j:06d}", f"Sinh viên QA {offset+j}", code])
            offset += slots
        cohorts[cohort] = code
    for filename, fields, rows in (
        ("students_final_v6.csv", "student_code full_name class_code", students),
        ("class_reconciliation.csv", "class_code cohort major_code_candidate student_count advisor_status", classes),
        ("class_advisors_2026_2027_source.csv", "class_code advisor_name advisor_email academic_year source_ref", advisors),
    ):
        with (folder / filename).open("w", newline="", encoding="utf8") as f:
            writer = csv.writer(f)
            writer.writerow(fields.split())
            writer.writerows(rows)
    return cohorts


def run(wrapper):
    config = json.loads(subprocess.check_output([wrapper, "config", "--format", "json"], text=True))
    assert config["name"] == "studenthub-cleanup-v6-qa"
    assert config["services"]["postgres"]["environment"]["POSTGRES_DB"] == "studenthub_quick_demo"
    root = Path(__file__).resolve().parents[2]
    psql = [wrapper,"exec","-T","-e","PGCLIENTENCODING=UTF8","postgres","psql","-XqAt","-v","ON_ERROR_STOP=1",
            "-U","studenthub","-d","studenthub_quick_demo"]

    def sql(query, *args):
        return subprocess.check_output(psql + list(args), input=query.encode() if isinstance(query,str) else query).decode().strip()

    sql((root / "tools/demo/sql/setup_directory.sql").read_bytes())
    sql((root / "tools/demo/sql/setup_research.sql").read_bytes(), "-v", "mode=Apply")
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        cohorts = populate(folder)
        snapshot = read_snapshot(folder)
        sql("""
        insert into academic_faculties(code,name,source_line) values ('QA6','Khoa QA',2);
        insert into academic_majors(code,faculty_code,name,source_line) values ('QA6','QA6','Ngành QA',2);
        insert into academic_teachers(teacher_key,full_name,email,source_line)
        select 'QA-T-'||n,'Giảng viên QA '||n,
          case when n<=139 then 'qa.teacher'||n||'@example.invalid' end,n+1
        from generate_series(1,251) n;
        """)
        from sync_snapshot import transaction
        args, script = transaction("v6",snapshot)
        report = json.loads(sql(script,*args).splitlines()[0])
        args, script = transaction("v6",snapshot,True,report["plan_id"])
        assert sql(script,*args).endswith("committed")
        sql(f"""
        insert into academic_classes(code,major_code,cohort,source_line,directory_scope)
        select 'K71-OUT-'||n,'QA6','K71',n+1,case when n=56 then 'LEGACY' else 'OUT_OF_SCOPE' end from generate_series(1,56) n;
        insert into academic_class_advisors(class_code,academic_year,teacher_key,source_line)
        select code,'2026-2027','QA-T-1',2 from academic_classes where code like 'K71-OUT-%';
        insert into academic_students(student_code,full_name,class_code,major_code,cohort,source_line,directory_scope)
        select '9'||lpad(n::text,7,'0'),'Sinh viên ngoài QA',
            case when n<=226 then '{cohorts["K67"]}' when n<=232 then '{cohorts["K70"]}'
                 else 'K71-OUT-'||((n-233)%56+1) end,'QA6',
            case when n<=226 then 'K67' when n<=232 then 'K70' else 'K71' end,n+1,'OUT_OF_SCOPE'
        from generate_series(1,4361) n;
        """)
        def plan(apply=False, reviewed=None):
            args, script = cleanup_transaction(snapshot,apply,reviewed)
            report, status = sql(script,*args).splitlines()
            return json.loads(report),status

        tally = "select (select count(*) from academic_students where not is_demo),(select count(*) from academic_classes where not is_demo),(select count(*) from users);"
        assert sql(tally)=="14046|220|7"
        archive=folder/"qa.dump"
        pg=[wrapper,"exec","-T","postgres"]
        with archive.open("wb") as output:
            subprocess.run(pg+["pg_dump","-U","studenthub","-d","studenthub_quick_demo","-Fc"],stdout=output,check=True)
        verify_backup(pg,archive,database="studenthub_quick_demo")
        truncated=folder/"truncated.dump"
        truncated.write_bytes(archive.read_bytes()[:archive.stat().st_size//2])
        try:
            verify_backup(pg,truncated,database="studenthub_quick_demo")
        except ValueError:
            pass
        else:
            raise AssertionError("Truncated archive was accepted")
        expected,status=plan()
        assert status=="preview" and expected["valid"]
        assert (expected["students_to_delete"],expected["classes_to_delete"],expected["assignments_to_delete"])==(4361,56,56)
        assert plan(True,"0"*64)[1]=="preview" and sql(tally)=="14046|220|7"
        args, script=cleanup_transaction(snapshot,True,expected["plan_id"])
        failed=subprocess.run(psql+args,input=script.replace(b"COMMIT;",b"SELECT 1/0;\nCOMMIT;"),capture_output=True)
        assert failed.returncode and sql(tally)=="14046|220|7"
        # Prove that an unknown FK cannot cascade into history, even if its table is empty.
        sql("create table qa_unknown_reference(code varchar(64) references academic_students on delete cascade);")
        assert subprocess.run(psql+args,input=script,capture_output=True).returncode
        sql("drop table qa_unknown_reference;")
        assert plan(True,expected["plan_id"])[1]=="committed"
        assert sql(tally)=="9685|164|7"
        report,status=plan()
        assert report["valid"] and report["changes"]==0 and status=="preview"
        assert plan(True,report["plan_id"])[1]=="committed"
        # Model a retired class with an account link and an actual historical booking.
        sql("""
        insert into academic_classes(code,major_code,cohort,source_line,directory_scope)
            values ('K71-QA-HISTORY','QA6','K71',2,'OUT_OF_SCOPE');
        insert into academic_class_advisors(class_code,academic_year,teacher_key,source_line)
            values ('K71-QA-HISTORY','2026-2027','QA-T-1',2);
        insert into academic_students(student_code,full_name,class_code,major_code,cohort,source_line,directory_scope)
            values ('99990001','Sinh viên lịch sử QA','K71-QA-HISTORY','QA6','K71',2,'OUT_OF_SCOPE');
        insert into academic_student_accounts(user_id,student_code)
            select id,'99990001' from users where role='STUDENT' and user_code<>'SV-DEMO-01' limit 1;
        insert into organizations(id,name,type,approver_id,class_code,active)
            select 900005,'Lớp lịch sử QA','CLASS',id,'K71-QA-HISTORY',false from users where user_code='CVHT-DEMO-01';
        insert into rooms(id,name,building,capacity) values(990005,'QA lịch sử','QA',50);
        insert into booking_requests(code,student_id,organization_id,approver_id,room_id,purpose,start_at,end_at,
                                     attendees,status,idempotency_key,payload_hash)
        select 'QA6-HISTORY',s.id,o.id,o.approver_id,990005,'Lịch sử QA',now()-interval '2 days',now()-interval '2 days'+interval '1 hour',
            10,'CANCELLED','qa6-history','fixture'
        from organizations o cross join users s
        where o.id=900005 and s.id=(select user_id from academic_student_accounts where student_code='99990001');
        """)
        digest="select md5(row_to_json(b)::text) from booking_requests b where code='QA6-HISTORY';"
        history=sql(digest)
        held,status=plan()
        assert history and held["valid"] and held["changes"]==0
        assert (held["students_retained"],held["classes_retained"],held["assignments_retained"])==(1,1,1)
        assert plan(True,held["plan_id"])[1]=="committed" and sql(digest)==history
        print("PASS cleanup 4361 students, 56 classes and 56 assignments; stale plan, rollback, unexpected FK and historical retention",flush=True)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compose-wrapper",required=True)
    run(parser.parse_args().compose_wrapper)
