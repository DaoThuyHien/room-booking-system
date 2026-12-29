"""Đồng bộ snapshot v6 tại máy giữ dữ liệu. Không in dòng CSV hoặc dữ liệu cá nhân."""
import argparse
from collections import Counter
import csv
import json
from pathlib import Path
import re
import subprocess
import sys

from sync_snapshot import ROOT, read_rows, transaction

COHORTS = {"K67": (668, 12), "K68": (1796, 28), "K69": (2977, 54), "K70": (4244, 70)}
FIELDS = {
    "advisors": ("class_advisors_2026_2027_source.csv",
                 ("class_code", "advisor_name", "advisor_email", "academic_year", "source_ref")),
    "classes": ("class_reconciliation.csv",
                ("class_code", "cohort", "major_code_candidate", "student_count", "advisor_status")),
}


def read_snapshot(folder):
    students, issues = read_rows(folder / "students_final_v6.csv", ("student_code", "full_name", "class_code"))
    if issues:
        raise ValueError(f"CSV sinh viên có {len(issues)} dòng lỗi. Dòng đầu lỗi: {issues[0]['line']}.")
    data = {"students": students}
    for key, (filename, fields) in FIELDS.items():
        with (folder / filename).open(encoding="utf-8-sig", newline="") as source:
            rows = csv.DictReader(source, strict=True)
            if not set(fields).issubset(rows.fieldnames or []):
                raise ValueError(f"Thiếu cột yêu cầu trong {filename}.")
            data[key] = []
            for row in rows:
                if None in row or any(not (row.get(f) or "").strip() for f in fields):
                    raise ValueError(f"{filename}: thiếu dữ liệu ở dòng {rows.line_num}.")
                record = {field: row[field].strip() for field in fields}
                if any(re.search(r"[\x00-\x1f\x7f]", value) for value in record.values()):
                    raise ValueError(f"{filename}: ký tự điều khiển ở dòng {rows.line_num}.")
                data[key].append(dict(record, source_line=rows.line_num))
    classes = {row["class_code"]: row for row in data["classes"]}
    advisors = {row["class_code"]: row for row in data["advisors"]}
    if len(classes) != len(data["classes"]) or len(advisors) != len(data["advisors"]) or set(classes) != set(advisors):
        raise ValueError("Mã lớp trong đối soát và phân công phải duy nhất và trùng khớp.")
    numbers = Counter(row["class_code"] for row in students)
    by_cohort = Counter()
    class_counts = Counter()
    if set(numbers) != set(classes):
        raise ValueError("Danh sách lớp của sinh viên không khớp đối soát.")
    for code, item in classes.items():
        cohort = item["cohort"]
        if cohort not in COHORTS or not code.startswith(cohort) or len(code) > 64:
            raise ValueError(f"Mã lớp hoặc khóa sai ở dòng đối soát {item['source_line']}.")
        if not item["student_count"].isdigit() or int(item["student_count"]) != numbers[code]:
            raise ValueError(f"Số sinh viên lớp không khớp ở dòng đối soát {item['source_line']}.")
        by_cohort[cohort] += numbers[code]
        class_counts[cohort] += 1
    if {k: (by_cohort[k], class_counts[k]) for k in COHORTS} != COHORTS:
        raise ValueError("Số sinh viên hoặc số lớp theo khóa không khớp snapshot v6.")
    for row in students:
        expected = str(int(classes[row["class_code"]]["cohort"][1:]) - 45)
        if not row["student_code"].startswith(expected):
            raise ValueError(f"Tiền tố MSSV không khớp khóa ở dòng {row['source_line']}.")
    for row in advisors.values():
        if (row["academic_year"] != "2026-2027" or len(row["advisor_name"]) > 250
                or len(row["source_ref"]) > 250 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", row["advisor_email"])):
            raise ValueError(f"Phân công GVCN sai năm, tên, nguồn hoặc email ở dòng {row['source_line']}.")
    if len({row["advisor_email"].lower() for row in advisors.values()}) != 15:
        raise ValueError("Snapshot phải có đúng 15 email GVCN khác nhau.")
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=ROOT / ".data/studenthub_academic_k67_k70")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--preview", action="store_true")
    group.add_argument("--apply", action="store_true")
    group.add_argument("--verify", action="store_true")
    parser.add_argument("--reviewed-plan")
    args = parser.parse_args()
    if args.apply != bool(args.reviewed_plan):
        parser.error("Chỉ dùng --apply cùng --reviewed-plan từ Preview.")
    try:
        snapshot = read_snapshot(args.data_dir)
        variables, script = transaction("v6", snapshot, args.apply, args.reviewed_plan)
        process = subprocess.run(["docker", "compose", "-p", "studenthub-p1", "exec", "-T", "-e",
            "PGCLIENTENCODING=UTF8", "postgres", "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
            "-U", "studenthub", "-d", "studenthub", *variables], cwd=ROOT, input=script, capture_output=True)
        if process.returncode:
            raise ValueError("Giao dịch thất bại và đã rollback. Kiểm tra project, Flyway V23 và liên kết danh mục.")
        report_line, status = process.stdout.decode("utf-8").splitlines()
        report = json.loads(report_line)
        verified = args.verify and report["valid"] and report["changes"] == 0
        print(json.dumps({**report, "status": "verified" if verified else status}, ensure_ascii=False, indent=2))
        return int(not report["valid"] or (args.apply and status != "committed") or (args.verify and not verified))
    except (OSError, UnicodeError, csv.Error):
        print("Không đọc được snapshot CSV UTF-8 hoặc không chạy được Compose.", file=sys.stderr)
        return 1
    except ValueError as error:
        print(str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
