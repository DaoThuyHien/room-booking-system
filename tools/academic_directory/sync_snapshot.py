"""Đồng bộ riêng danh mục sinh viên v5 hoặc CLB với PostgreSQL."""
import argparse
import base64
import csv
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import unicodedata

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
FILES = {
    "students": ("students_final_v5.csv", ("student_code", "full_name", "class_code")),
    "clubs": ("clubs.csv", ("organization_id", "organization_name")),
}


def read_rows(path, fields):
    rows, issues, seen = [], [], {}
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, strict=True)
        if sorted(reader.fieldnames or []) != sorted(fields):
            raise ValueError("Các cột CSV phải gồm đúng " + ", ".join(fields))
        for record in reader:
            line = reader.line_num
            error = None
            if None in record or not all(record.get(f) and record[f].strip() for f in fields):
                error = "Sai số cột hoặc thiếu giá trị"
            elif any(unicodedata.category(c) == "Cc" for value in record.values() for c in value):
                error = "Có ký tự điều khiển"
            elif "student_code" in record:
                if not re.fullmatch(r"[0-9]{2,64}", record["student_code"]):
                    error = "MSSV sai định dạng"
                elif len(record["full_name"]) > 250 or len(record["class_code"]) > 64:
                    error = "Tên sinh viên hoặc mã lớp quá dài"
            elif not re.fullmatch(r"(?:[1-9]|1[0-9]|2[0-3])", record["organization_id"]):
                error = "Mã CLB phải thuộc dải 1–23"
            if not error:
                key = record[fields[0]]
                if key in seen:
                    error = f"Trùng khóa với dòng {seen[key]}"
                else:
                    seen[key] = line
            if error:
                issues.append({"line": line, "error": error})
            else:
                rows.append(dict(record, source_line=line))
    return rows, issues


def transaction(dataset, rows, apply=False, reviewed_plan=None, *, sql=None):
    raw = json.dumps(rows, ensure_ascii=False, separators=(",", ":")).encode()
    encoded = base64.b64encode(raw).decode("ascii")
    # Only booleans, hex digests and a base64 COPY body enter the script.
    if reviewed_plan and not re.fullmatch("[a-f0-9]{64}", reviewed_plan):
        raise ValueError("Mã --reviewed-plan phải lấy từ dry-run hiện tại")
    schema_sql = sql if sql is not None else (HERE / f"sync_{dataset}.sql").read_text(encoding="utf-8")
    plan_sql, write_sql = schema_sql.split("-- APPLY SNAPSHOT")
    script = [
        "BEGIN;", "SET LOCAL log_error_verbosity=terse;", "SET LOCAL log_min_error_statement='panic';",
        "SET LOCAL log_statement='none';", "DO $$ BEGIN PERFORM pg_advisory_xact_lock(71001010); END $$;",
        "CREATE TEMP TABLE payload(data text) ON COMMIT DROP;", "COPY payload FROM STDIN;", encoded, r"\.",
        plan_sql,
        # Bind a review to this exact source, database delta and report. The digest exposes no student identifiers.
        """CREATE TEMP TABLE review AS SELECT report,
           encode(sha256(convert_to(:'source_hash' || report::text || state_hash,'UTF8')),'hex') AS plan_id
           FROM snapshot_report;""",
        r"""SELECT report || jsonb_build_object('plan_id',plan_id) FROM review;
           SELECT (:'apply'::boolean AND (report->>'valid')::boolean AND
                   ((report->>'expected_delta')::boolean OR plan_id=:'reviewed')) AS do_apply FROM review \gset""",
        r"\if :do_apply", write_sql, "COMMIT;", "SELECT 'committed';",
        r"\else", "ROLLBACK;", "SELECT 'preview';", r"\endif",
    ]
    return ["-v", "apply=" + str(apply).lower(), "-v", "reviewed=" + (reviewed_plan or ""),
            "-v", "source_hash=" + hashlib.sha256(raw).hexdigest()], "\n".join(script).encode() + b"\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", choices=FILES)
    parser.add_argument("--data-dir", type=Path, default=ROOT / ".data/studenthub_academic_data_v2")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="Đối chiếu với database, chỉ báo cáo (mặc định)")
    mode.add_argument("--apply", action="store_true")
    parser.add_argument("--reviewed-plan", help="Chấp nhận chênh lệch sau khi đối chiếu plan_id của dry-run")
    args = parser.parse_args()
    filename, fields = FILES[args.dataset]
    try:
        rows, issues = read_rows(args.data_dir / filename, fields)
        if issues:
            print(json.dumps(dict(file=filename, errors=len(issues), issues=issues[:100])))
            return 1
        variables, script = transaction(args.dataset, rows, args.apply, args.reviewed_plan)
        result = subprocess.run(["docker", "compose", "exec", "-T", "-e", "PGCLIENTENCODING=UTF8", "postgres",
                                 "psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", "studenthub", "-d", "studenthub",
                                 *variables], cwd=ROOT, input=script, capture_output=True)
        if result.returncode:
            raise RuntimeError("Kiểm tra kết nối PostgreSQL, Flyway V13 và ràng buộc. Chạy dry-run để đối chiếu lại.")
        report_line, status = result.stdout.decode("utf-8").splitlines()
        report = json.loads(report_line)
        print(json.dumps(dict(file=filename, status=status, **report), indent=2))
        return int(not report["valid"] or (args.apply and status != "committed"))
    except (OSError, UnicodeError, csv.Error, RuntimeError, ValueError) as error:
        # Parse and database exceptions may include private source values.
        message = str(error) if type(error) in (RuntimeError, ValueError) else "Không đọc được CSV UTF-8 hoặc không chạy được công cụ."
        print(message, file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
