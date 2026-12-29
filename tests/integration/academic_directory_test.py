"""Synthetic-only directory checks. Run with plain Python, optionally against an isolated Docker stack."""
import csv
from copy import deepcopy
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from tools.academic_directory.import_data import Report, SPECS, check_references, read_table, sql_transaction
from api_p1 import Suite

COMPOSE_FILE = os.getenv("DIRECTORY_TEST_COMPOSE")
BASE_URL = os.getenv("DIRECTORY_TEST_URL", "http://localhost:18080")
FIXTURE = {
    "faculties.csv": [
        ["Mã khoa", "Tên khoa"], ["QA", "Khoa kiểm thử"],
    ],
    "majors.csv": [
        ["major_code", "major_name", "faculty_code", "name_en"],
        ["E-CE", "Ngành mẫu E", "QA", ""],
        ["C-CE", "Ngành mẫu C", "QA", ""],
    ],
    "classes.csv": [
        ["class_code", "major_code", "cohort"],
        ["K69E-CE1", "E-CE", 69], ["K70E-CE1", "E-CE", "K70"],
        ["K70C-CE1", "C-CE", "K70"], ["K69C-CE1", "C-CE", "K69"],
    ],
    "teachers_final.csv": [
        ["teacher_key", "official_code", "full_name", "email", "faculty_code", "source_status"],
        ["test-001", "000501", "Giảng viên Mẫu", "advisor@example.invalid", "QA", "0"],
        ["test-002", "", "Giảng viên Mẫu", "", "QA", "1"],
    ],
    "students_final.csv": [
        ["MSSV", "Họ và tên", "cohort", "major_code", "class_code", "email", "source_group"],
        ["0000671", "Sinh viên Mẫu 1", "K67", "E-CE", "", "", "I-IT20"],
        ["0000701", "Sinh viên Mẫu 2", "K70", "C-CE", "K70C-CE1", "", ""],
    ],
    "class_advisors_2026_2027.csv": [
        ["class_code", "academic_year", "teacher_key"],
        ["K69E-CE1", "2026-2027", "000501"],
        ["K70E-CE1", "2026-2027", "test-002"],
        ["K70C-CE1", "", "test-001"],
        ["K69C-CE1", "", ""],
    ],
}


class AcademicDirectoryTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.fixture = deepcopy(FIXTURE)

    def write(self):
        for filename, rows in self.fixture.items():
            with (self.folder / filename).open("w", encoding="utf-8-sig", newline="") as stream:
                csv.writer(stream).writerows(rows)

    def read(self, overrides=None):
        self.write()
        report = Report()
        tables = {file: read_table(self.folder, file, spec, (overrides or {}).get(file, {}), report)
                  for file, spec in SPECS.items()}
        return tables, report, check_references(tables, report)

    def test_bom_relationships_and_expected_counts(self):
        tables, report, counts = self.read()
        self.assertFalse(report.failed, report.errors)
        self.assertIsNone(tables["students_final.csv"][("0000671",)]["class_code"])
        self.assertIsNone(tables["teachers_final.csv"][("test-002",)]["official_code"])
        self.assertEqual(tables["teachers_final.csv"][("test-001",)]["source_status"], "0")
        self.assertEqual(tables["class_advisors_2026_2027.csv"][("K69E-CE1", "2026-2027")]["teacher_key"], "test-001")
        self.assertEqual(counts["advisors_with_name_and_email"]["actual"], 1)
        self.assertEqual(report.files["students_final.csv"]["difference"], 2 - 9336)

    def test_required_header_and_shape(self):
        self.fixture["students_final.csv"][0][1] = "Other student name"
        self.fixture["teachers_final.csv"][1].append("Extra field")
        _, report, _ = self.read()
        self.assertTrue(report.failed)
        self.assertEqual(report.files["students_final.csv"]["errors"], 1)
        self.assertEqual(report.files["teachers_final.csv"]["errors"], 1)
        _, mapped, _ = self.read({"students_final.csv": {"full_name": "Other student name"}})
        self.assertEqual(mapped.files["students_final.csv"]["errors"], 0)

    def test_generic_teacher_code_does_not_become_official(self):
        self.fixture["teachers_final.csv"][0] = ["teacher_code", "full_name"]
        self.fixture["teachers_final.csv"][1:] = [
            ["000501", "Giảng viên Mẫu"], ["test-002", "Giảng viên Mẫu"],
        ]
        self.fixture["class_advisors_2026_2027.csv"][3][2] = "000501"
        tables, report, _ = self.read()
        self.assertFalse(report.failed, report.errors)
        self.assertIsNone(tables["teachers_final.csv"][("test-002",)]["official_code"])
        mapped, report, _ = self.read({"teachers_final.csv": {"official_code": "teacher_code"}})
        self.assertFalse(report.failed, report.errors)
        self.assertEqual(mapped["teachers_final.csv"][("000501",)]["official_code"], "000501")

    def test_fk_codes_and_conflicting_assignment(self):
        self.fixture["classes.csv"][1][1] = "BAD-MAJOR"
        self.fixture["students_final.csv"][2][4] = "BAD-CLASS"
        self.fixture["class_advisors_2026_2027.csv"].append(["K69E-CE1", "2026-2027", "test-002"])
        _, report, _ = self.read()
        self.assertTrue(report.failed)
        self.assertTrue(all(report.files[file]["errors"] for file in
                            ["classes.csv", "students_final.csv", "class_advisors_2026_2027.csv"]))
        self.assertNotIn("BAD-MAJOR", json.dumps(report.errors))

    def test_identical_duplicate_skips_and_ambiguous_teacher_code_fails(self):
        self.fixture["students_final.csv"].append(self.fixture["students_final.csv"][1][:])
        self.fixture["teachers_final.csv"][2][1] = "000501"
        _, report, _ = self.read()
        self.assertEqual(report.files["students_final.csv"]["skipped"], 1)
        self.assertEqual(report.files["teachers_final.csv"]["errors"], 1)

    @unittest.skipUnless(COMPOSE_FILE, "Set DIRECTORY_TEST_COMPOSE to a dedicated fixture stack with V10")
    def test_postgres_api_and_restart(self):
        compose = ["docker", "compose", "-f", COMPOSE_FILE]
        def sql(text, check=True):
            return subprocess.run(compose+["exec", "-T", "postgres", "psql", "-XqAt", "-v",
                                           "ON_ERROR_STOP=1", "-U", "studenthub", "-d", "studenthub"],
                                  input=text if isinstance(text, bytes) else text.encode(),
                                  capture_output=True, check=check)
        def scalar(text):
            return sql(text).stdout.strip()
        self.assertEqual(scalar("select count(*) from academic_term where term not like '%TEST%'"), b"0")
        core_counts = ("select (select count(*) from rooms),(select count(*) from academic_occurrences),"
                       "(select count(*) from booking_requests),(select count(*) from room_calendar),"
                       "(select count(*) from booking_approvals),(select count(*) from users)")
        before = scalar(core_counts)
        tables, report, _ = self.read()
        self.assertFalse(report.failed)
        existing = int(scalar("select count(*) from academic_students where student_code in ('0000671','0000701')"))
        initial = json.loads(sql(sql_transaction(tables)).stdout)
        self.assertEqual(initial.get("academic_students", {}).get("inserted", 0), 2-existing)
        self.assertEqual(json.loads(sql(sql_transaction(tables)).stdout), {})

        self.fixture["teachers_final.csv"][1][3] = ""
        self.fixture["majors.csv"][1][2] = "QA"
        self.fixture["majors.csv"][1][1] = "Tên ngành mẫu cập nhật"
        changed, _, _ = self.read()
        self.assertEqual(json.loads(sql(sql_transaction(changed)).stdout)["academic_majors"]["updated"], 1)
        self.assertEqual(scalar("select email from academic_teachers where teacher_key='test-001'"), b"advisor@example.invalid")

        broken = deepcopy(changed)
        broken["faculties.csv"][("BAD-ROLLBACK",)] = dict(code="BAD-ROLLBACK", name="Rollback", source_line=3)
        broken["classes.csv"][("K69E-CE1",)]["major_code"] = "MISSING"
        self.assertNotEqual(sql(sql_transaction(broken), check=False).returncode, 0)
        self.assertEqual(scalar("select count(*) from academic_faculties where code='BAD-ROLLBACK'"), b"0")
        self.assertEqual(scalar(core_counts), before)

        suite = Suite(SimpleNamespace(base_url=BASE_URL))
        suite.login_all()
        base = "/api/academic"
        suite.reject("GET", base+"/faculties", role=None, statuses=(401,))
        self.assertTrue(suite.call("GET", base+"/faculties"))
        self.assertEqual(len(suite.call("GET", base+"/faculties/QA/majors")), 2)
        self.assertEqual([c["classCode"] for c in suite.call("GET", base+"/classes?major=E-CE&cohort=K70")], ["K70E-CE1"])
        suite.reject("GET", base+"/classes?size=101", statuses=(400,))
        suite.reject("GET", base+"/classes/NOT-FOUND", statuses=(404,))
        suite.reject("GET", base+"/students/0000671", statuses=(403,))
        suite.reject("GET", base+"/teachers?q=Giang", statuses=(403,))
        suffix = "/advisor?academicYear=2026-2027"
        suite.reject("GET", base+"/classes/K69E-CE1"+suffix, statuses=(403,))
        student = suite.call("GET", base+"/students/0000671", role="pdt")
        self.assertEqual(student["studentCode"], "0000671")
        self.assertIsNone(student["classCode"])
        teachers = suite.call("GET", base+"/teachers?q=vi%C3%AAn", role="pdt")
        self.assertEqual(len(teachers), 2)
        for code, status, email in [
            ("K69E-CE1", "ASSIGNED", "advisor@example.invalid"),
            ("K70E-CE1", "EMAIL_MISSING", None),
            ("K70C-CE1", "ASSIGNED", "advisor@example.invalid"),
            ("K69C-CE1", "NO_ASSIGNMENT", None),
        ]:
            advisor = suite.call("GET", base+"/classes/"+code+suffix, role="pdt")
            self.assertEqual((advisor["advisorStatus"], advisor["advisorEmail"]), (status, email))
        suite.reject("GET", base+"/classes/K69E-CE1/advisor?academicYear=2026-2029", statuses=(400,), role="pdt")

        subprocess.run(compose+["restart", "postgres"], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(60):
            ready = sql("select 1", check=False)
            if ready.returncode == 0:
                break
            time.sleep(0.5)
        else:
            self.fail("PostgreSQL did not restart")
        self.assertEqual(scalar("select count(*) from academic_class_advisors where class_code like '%-CE1'"), b"4")
        self.assertEqual(scalar(core_counts), before)


if __name__ == "__main__":
    unittest.main()
