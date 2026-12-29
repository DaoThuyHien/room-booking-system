"""2A snapshot checks. Integration requires a fresh, dedicated Compose project named studenthub-2a-qa*."""
import csv
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from types import SimpleNamespace
from urllib.parse import quote

from api_p1 import Suite

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from tools.academic_directory.sync_snapshot import FILES, read_rows

COMPOSE = os.getenv("SNAPSHOT_TEST_COMPOSE")
CLI = ROOT / "tools/academic_directory/sync_snapshot.py"
TARGET = {68: 1753, 69: 2912, 70: 3970, 71: 4129}


class SnapshotTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)

    def write(self, dataset, rows):
        filename, fields = FILES[dataset]
        with (self.folder / filename).open("w", encoding="utf-8-sig", newline="") as stream:
            writer = csv.writer(stream)
            writer.writerow(fields)
            writer.writerows(rows)
        return self.folder / filename

    def test_csv_duplicates_missing_cells_and_ids(self):
        for dataset, rows in [
            ("students", [["24000001","Mẫu","K69-X"], ["24000001","Mẫu","K69-X"], ["","","K70"]]),
            ("clubs", [[1,"Tên, có dấu"], [1,"Tên khác"], [24,"Ngoài dải"]]),
        ]:
            path = self.write(dataset, rows)
            accepted, issues = read_rows(path, FILES[dataset][1])
            self.assertEqual(len(accepted), 1)
            self.assertEqual([i["line"] for i in issues], [3,4])
            self.assertTrue(path.read_bytes().startswith(b"\xef\xbb\xbf"))

    def test_invalid_csv_header_encoding_and_quotes(self):
        for bad in [b"x,y\na,b", b'organization_id,organization_name\n1,"unclosed', b"\xff"]:
            path = self.folder / "clubs.csv"
            path.write_bytes(bad)
            with self.assertRaises((ValueError, csv.Error)):
                read_rows(path, FILES["clubs"][1])

    @unittest.skipUnless(COMPOSE, "Requires an isolated, fresh Docker stack")
    def test_postgres_and_authenticated_api(self):
        compose = ["docker","compose","-f",COMPOSE]
        config = json.loads(subprocess.check_output(compose + ["config","--format","json"]))
        self.assertTrue(config["name"].startswith("studenthub-2a-qa"))
        def sql(statement):
            return subprocess.run(compose + ["exec","-T","postgres","psql","-XqAt","-v","ON_ERROR_STOP=1",
                                              "-U","studenthub"], input=statement.encode(), capture_output=True,
                                  check=True).stdout.decode().strip()

        def cli(dataset, *options, success=True):
            result = subprocess.run([sys.executable, str(CLI), dataset, "--data-dir", str(self.folder), *options],
                                    env={**os.environ, "COMPOSE_FILE": COMPOSE}, capture_output=True)
            self.assertEqual(result.returncode == 0, success, (result.stdout, result.stderr))
            return json.loads(result.stdout) if result.stdout else {}

        self.assertEqual(sql("select count(*) from academic_students"), "0", "Use a fresh QA volume")
        api = Suite(SimpleNamespace(base_url=os.getenv("SNAPSHOT_TEST_URL", "http://localhost:28080"),timeout=60))
        api.login_all()
        api.class_org = next(o for o in api.call("GET","/api/organizations") if o["type"]=="CLASS")
        sql("""insert into rooms(name,building,capacity) values ('2A-QA','QA',75);
               insert into academic_faculties values ('QA','Khoa thử',2);
               insert into academic_majors(code,faculty_code,name,source_line) values ('QA','QA','Ngành thử',2);
               insert into academic_teachers(teacher_key,full_name,email,source_line)
                 values ('QA','GVCN thử','qa@example.invalid',2);
               insert into academic_classes(code,major_code,cohort,source_line)
                 select 'K'||k||'-QA','QA','K'||k,2 from generate_series(67,71) k;
               insert into academic_class_advisors(class_code,academic_year,teacher_key,source_line)
                 select code,'2026-2027','QA',2 from academic_classes;
               insert into academic_students(student_code,full_name,cohort,source_line)
                 select (k-45)::text || lpad(i::text,6,'0'),'Tên cũ','K'||k,i+1
                 from (values(67,695),(68,1753),(69,2912),(70,3976)) as old(k,n)
                 cross join lateral generate_series(1,n) i;""")
        # Historical pre-V12 rows carry their original organization/account and no representative snapshot.
        hist = int(sql("""insert into booking_requests(code,student_id,organization_id,approver_id,room_id,purpose,
            start_at,end_at,attendees,status,idempotency_key,payload_hash)
            select 'OLD-2A',u.id,o.id,o.approver_id,r.id,'Đơn mẫu lịch sử',now()+interval '4 days',
            now()+interval '4 days 1 hour',10,'CANCELLED','old-2a','fixture'
            from users u,organizations o,rooms r where u.user_code='SV-DEMO-01' and o.id=1 and r.name='2A-QA'
            returning id"""))
        path = "/api/academic/students/me"
        api.reject("GET",path,role=None,statuses=(401,))
        self.assertEqual(api.reject("GET",path,statuses=(404,))["code"],"STUDENT_NOT_LINKED")
        sql("""insert into academic_student_accounts
               select id,case user_code when 'SV-DEMO-01' then '22000001' else '23000001' end
               from users where user_code in ('SV-DEMO-01','SV-DEMO-02');""")
        def snapshot():
            return sql("""select count(*),md5(string_agg(to_jsonb(s)::text,',' order by student_code))
                          from academic_students s""")

        before = snapshot()
        rows = [[f"{k-45}{i:06}",f"Sinh viên thử {i}",f"K{k}-QA"]
                for k,n in TARGET.items() for i in range(1,n+1)]
        self.write("students", rows)
        report = cli("students","--dry-run")
        self.assertTrue(report["valid"] and report["expected_delta"],report)
        self.assertEqual((report["inserted"],report["updated"],report["removed"]), (4129,8635,701))
        self.assertEqual(report["physical_after"],13465)
        self.assertEqual(snapshot(),before)
        # The complete dataset must validate even for an explicitly reviewed plan.
        for change, reason in [("UNKNOWN","CLASS_NOT_FOUND"),("K69-QA","COHORT_MISMATCH")]:
            self.write("students",[[*rows[0][:2],change],*rows[1:]])
            result = cli("students","--apply","--reviewed-plan",report["plan_id"],success=False)
            self.assertEqual(result["issues"][0]["issue"],reason)
        self.write("students", rows[1:])
        self.assertFalse(cli("students","--apply",success=False)["valid"])
        self.write("students",rows)
        for assignment, reason in [(None,"ADVISOR_MISSING"), ("","ADVISOR_EMAIL_MISSING_OR_INVALID")]:
            if assignment is None:
                sql("update academic_class_advisors set teacher_key=null where class_code='K68-QA'")
            else:
                sql("update academic_class_advisors set teacher_key='QA'; update academic_teachers set email=null")
            self.assertEqual(cli("students","--apply",success=False)["issues"][0]["issue"],reason)
        sql("update academic_teachers set email='qa@example.invalid'")
        self.assertEqual(snapshot(),before)

        # Fail after old records would have been deactivated and verify a complete rollback.
        sql("""create function qa_failure() returns trigger language plpgsql as $$
               begin raise exception 'QA rollback'; end $$;
               create trigger qa_failure before insert on academic_students for each statement execute function qa_failure();""")
        cli("students","--apply",success=False)
        self.assertEqual(snapshot(),before)
        sql("drop trigger qa_failure on academic_students; drop function qa_failure()")
        self.assertEqual(cli("students","--apply")["status"],"committed")
        self.assertEqual(sql("select count(*) from academic_students where directory_scope='IN_SCOPE'"),"12764")
        again = cli("students","--apply")
        self.assertEqual((again["unchanged"],again["removed"],again["physical_before"]), (12764,0,13465))
        self.assertEqual(api.detail(hist)["status"],"CANCELLED")
        self.assertEqual(api.reject("GET",path,statuses=(403,))["code"],"STUDENT_OUT_OF_SCOPE")
        self.assertEqual(api.reject("POST","/api/requests",api.form(),statuses=(403,))["code"],"STUDENT_OUT_OF_SCOPE")
        me = api.call("GET",path+"?studentCode=22000001",role="member")
        self.assertEqual(me,dict(studentCode="23000001",fullName="Sinh viên thử 1",classCode="K68-QA",
                                 academicYear="2026-2027",advisorName="GVCN thử",advisorEmail="qa@example.invalid"))
        api.reject("GET","/api/academic/students/22000001",role="member",statuses=(403,))
        api.reject("GET",path,role="advisor",statuses=(403,))
        sql("update academic_teachers set email=null")
        self.assertEqual(api.reject("GET",path,role="member",statuses=(409,))["code"],"ADVISOR_EMAIL_MISSING")
        sql("update academic_class_advisors set teacher_key=null where class_code='K68-QA'")
        self.assertEqual(api.reject("GET",path,role="member",statuses=(409,))["code"],"ADVISOR_MISSING")

        sql("update academic_class_advisors set teacher_key='QA'; update academic_teachers set email='qa@example.invalid'")
        rows[0][1] = "Tên mới thử nghiệm"
        self.write("students",rows)
        review = cli("students","--dry-run")
        self.assertFalse(review["expected_delta"])
        self.assertEqual(cli("students","--apply","--reviewed-plan",report["plan_id"],success=False)["status"],"preview")
        self.assertEqual(cli("students","--apply","--reviewed-plan",review["plan_id"])["updated"],1)

        clubs = [[1,"Câu lạc bộ Đồ họa"], *[[i,f"CLB thử {i}"] for i in range(2,24)]]
        self.write("clubs",clubs[:-1])
        self.assertFalse(cli("clubs","--apply",success=False)["valid"])
        self.write("clubs",clubs)
        self.assertEqual(cli("clubs","--dry-run")["inserted"],23)
        self.assertEqual(sql("select count(*) from academic_clubs"),"0")
        self.assertEqual(cli("clubs","--apply")["inserted"],23)
        self.assertEqual(cli("clubs","--apply")["unchanged"],23)
        club_path = "/api/academic/clubs"
        api.reject("GET",club_path,role=None,statuses=(401,))
        self.assertEqual(len(api.call("GET",club_path)),23)
        for query in ["c BỘ đỒ","C BO DO","đồ họa","DO HOA"]:
            self.assertEqual(api.call("GET",club_path+"?q="+quote(query)),
                             [dict(organizationId=1,organizationName=clubs[0][1])])
        for query in ["không tồn tại","%","_"]:
            self.assertEqual(api.call("GET",club_path+"?q="+quote(query)),[])


if __name__ == "__main__":
    unittest.main()
