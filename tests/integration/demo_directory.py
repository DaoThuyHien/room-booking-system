"""Verify 2D on an isolated Compose project with synthetic data only."""
import argparse
import csv
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from urllib.parse import urlencode
from uuid import uuid4

from api_p1 import Suite

ROOT = Path(__file__).resolve().parents[2]
STAFF_EMAIL = "staff.demo@example.invalid"


def run(args):
    compose = ["docker", "compose", "-f", args.compose_file]
    config = json.loads(subprocess.check_output(compose + ["config", "--format", "json"]))
    assert config["name"] == "studenthub-2d-qa", "Requires the dedicated 2D QA project"

    def sql(statement):
        return subprocess.run(compose + ["exec", "-T", "postgres", "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
                                         "-U", "studenthub", "-d", "studenthub"], input=statement, text=True,
                              encoding="utf-8", capture_output=True, check=True).stdout.strip()

    assert sql("select count(*) from academic_students") == "0", "Requires a fresh synthetic database"
    assert sql("select count(*) from rooms") == "0"
    sql("""
        INSERT INTO academic_faculties(code,name,source_line) VALUES ('QA','Khoa tổng hợp thử',2);
        INSERT INTO academic_majors(code,faculty_code,name,source_line) VALUES ('QA','QA','Ngành thử',2);
        INSERT INTO academic_teachers(teacher_key,full_name,email,source_line)
        SELECT 'QA-'||n,'Giảng viên thử '||n,'qa-'||n||'@example.invalid',2 FROM generate_series(1,251) n;
        INSERT INTO academic_classes(code,major_code,cohort,source_line)
        SELECT 'K'||k||'-QA-'||n,'QA','K'||k,2 FROM generate_series(68,71) k CROSS JOIN generate_series(1,55) n;
        INSERT INTO academic_class_advisors(class_code,academic_year,teacher_key,source_line)
        SELECT code,'2026-2027','QA-1',2 FROM academic_classes;
        INSERT INTO rooms(id,name,building,capacity,status,floor_no,catalog_source,loan_authorized)
        SELECT 21000+n,'Phòng thử '||n,'QA',75,'AVAILABLE',n%5+1,'CSV',n<=83 FROM generate_series(1,105) n;
        INSERT INTO academic_occurrences(room_id,start_at,end_at,title)
        SELECT 21001+(n-1)%83, '2025-01-06 07:00+07'::timestamptz + (n/83)*interval '1 day',
               '2025-01-06 08:00+07'::timestamptz + (n/83)*interval '1 day','Học phần thử'
        FROM generate_series(1,21376) n;
        """)
    catalogue_query = """
        select count(*) filter(where listed),count(*) filter(where listed and loan_authorized),
          md5(string_agg(to_jsonb(r)::text,',' order by id)),
          (select count(*) from academic_occurrences),
          (select md5(string_agg(to_jsonb(o)::text,',' order by id)) from academic_occurrences o)
        from rooms r
        """
    original_rooms = sql(catalogue_query)
    suite = Suite(args)
    suite.login_all()
    staff = suite.call("POST", "/api/auth/login", {"email": STAFF_EMAIL, "password": "Demo@123456"}, role=None)
    suite.tokens["staff"] = staff["token"]
    assert suite.call("GET", "/api/auth/me", role="staff")["role"] == "LECTURE_STAFF"
    assert len(suite.call("GET", "/api/rooms", role="staff")) == 105
    assert suite.call("GET", "/api/calendar?roomId=21001", role="staff")
    for method, route in [("GET","/api/requests"),("POST","/api/requests"),("GET","/api/outbox"),
                          ("GET","/api/academic/students/me"),("GET","/api/academic/clubs"),
                          ("POST","/api/requests/1/review"),("POST","/api/requests/1/confirm"),
                          ("POST","/api/timetable-sync")]:
        suite.reject(method, route, role="staff", statuses=(403,))
    print("PASS five demo logins plus existing negative-control account and staff authorization", flush=True)

    setup = (ROOT / "tools/demo/sql/setup_directory.sql").read_text(encoding="utf-8")
    with tempfile.TemporaryDirectory() as temp:
        data = Path(temp)
        rows = [("student_code","full_name","class_code")]
        rows += [(f"{k-45}{i:06}","Sinh viên giả lập",f"K{k}-QA-1")
                 for k,n in {68:1753,69:2912,70:3970,71:4129}.items() for i in range(1,n+1)]
        for file, records in {
            "students_final_v5.csv": rows,
            "clubs.csv": [("organization_id","organization_name")] +
                         [(i,f"Câu lạc bộ kiểm thử {i}") for i in range(1,24)]
        }.items():
            with (data / file).open("w", encoding="utf-8-sig", newline="") as stream:
                csv.writer(stream).writerows(records)

        def sync(dataset, *options):
            result = subprocess.check_output([sys.executable, "tools/academic_directory/sync_snapshot.py", dataset,
                                              "--data-dir", temp, *options], cwd=ROOT,
                                             env={**os.environ, "COMPOSE_FILE":args.compose_file})
            return json.loads(result)

        preview = sync("students", "--dry-run")
        sync("students", "--apply", "--reviewed-plan", preview["plan_id"])
        assert sync("clubs","--apply")["inserted"] == 23
        first = sql(setup)
        assert first == sql(setup)
        assert first.splitlines() == [
            "students_in_scope|12764|1","classes|220|1","teachers|251|1","advisors_2026_2027|220|1","clubs|23|1"
        ], first
        assert sync("students", "--apply")["unchanged"] == 12764
        assert sync("clubs", "--apply")["unchanged"] == 23
        assert first == sql(setup)
        assert original_rooms == sql(catalogue_query)
    print("PASS repeated setup and real-directory sync with 12,764 and 23 synthetic source rows, unchanged room/timetable checksums", flush=True)

    profile = suite.call("GET","/api/academic/students/me")
    assert (profile["studentCode"],profile["classCode"],profile["advisorName"]) == ("SH-DEMO-SV01","K71-DEMO","Cố vấn Demo")
    assert suite.call("GET","/api/academic/clubs?q=cau+lac+bo+demo") == [
        {"organizationId":900001,"organizationName":"CLB Demo"}]
    assert suite.call("GET","/api/academic/clubs?q=cau+lac+bo+demo",role="member") == []
    assert suite.call("GET","/api/time-policy")["reviewAllowedNow"], "Run full P1 checks during PĐT working hours"
    sql("update users set notification_email='cvht-test@example.invalid' where user_code='CVHT-DEMO-01'")
    try:
        for rep, role in [
            (dict(type="CLASS"),"advisor"),
            (dict(type="CLUB",clubId=900001,signerName="Chủ nhiệm CLB Demo",signerEmail="clb.demo@vnu.edu.vn"),"club"),
            (dict(type="OTHER",groupName="Nhóm học tập Demo",signerRole="Phụ trách nhóm",
                  signerName="Cố vấn Demo",signerEmail="cvht.demo@vnu.edu.vn"),"advisor"),
        ]:
            start,end = suite.slot()
            search = urlencode(dict(recommend="true",startAt=start.isoformat(),endAt=end.isoformat(),attendees=30))
            rooms = suite.call("GET","/api/rooms?"+search)
            assert len(rooms)==83 and all(r["loanAuthorized"] and r["recommended"] for r in rooms)
            row = suite.create(dict(representative=rep,roomId=rooms[0]["id"],purpose="Trình diễn P1 ở website chính",
                                    startAt=start.isoformat(),endAt=end.isoformat(),attendees=30,idempotencyKey=str(uuid4())))
            rid = row["id"]
            suite.wait_status(rid,"PENDING_CONFIRMATION")
            mail = suite.confirmation(rid,role)
            assert mail["toEmail"] == ("cvht-test@example.invalid" if role=="advisor" else "clb.demo@vnu.edu.vn")
            wrong = "club" if role=="advisor" else "advisor"
            for unauthorized in [wrong,"staff","student"]:
                suite.reject("POST",f"/api/requests/{rid}/confirm",
                             dict(approved=True,token=mail["confirmationToken"]),role=unauthorized,statuses=(403,))
            suite.confirm(rid,role=role,token=mail["confirmationToken"])
            suite.approve(rid)
            assert len(suite.active_calendar(rid))==1
            suite.cancellation(rid)
            print(f"PASS {rep['type']} with scoped outbox, confirmation and PĐT approval", flush=True)
    finally:
        suite.cleanup()
        sql("update users set notification_email=null where user_code='CVHT-DEMO-01'")
    assert original_rooms == sql(catalogue_query)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compose-file", required=True)
    parser.add_argument("--base-url", default="http://localhost:8080")
    parser.add_argument("--timeout", type=float, default=60)
    run(parser.parse_args())
