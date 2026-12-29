"""Đối chiếu bản CSV v6 và loại bỏ dữ liệu dư không có liên kết."""
import argparse
import csv
import json
from pathlib import Path
import re
import subprocess
import sys

from sync_snapshot import HERE, ROOT, transaction
from sync_v6 import read_snapshot


def cleanup_transaction(snapshot, apply=False, reviewed_plan=None):
    source = (HERE / "sync_v6.sql").read_text(encoding="utf-8")
    prefix = "DO $$ BEGIN PERFORM pg_advisory_xact_lock(71001001); END $$;\n"
    prefix += source.split("CREATE TEMP VIEW snapshot_report", 1)[0]
    cleanup = (HERE / "cleanup_v6.sql").read_text(encoding="utf-8")
    return transaction("v6", snapshot, apply, reviewed_plan, sql=prefix + cleanup)


def verify_backup(compose, backup, *, database="studenthub"):
    if not backup.is_file() or backup.stat().st_size == 0:
        raise ValueError("Cần bản sao lưu PostgreSQL dạng custom của database chính.")
    with backup.open("rb") as stream:
        toc = subprocess.run(compose + ["pg_restore", "--list"], stdin=stream, capture_output=True)
    listing = toc.stdout.decode("utf-8", errors="replace")
    required = ("academic_students", "academic_classes", "academic_class_advisors", "academic_teachers",
                "academic_student_accounts", "academic_teacher_accounts", "users", "organizations",
                "booking_requests", "booking_representatives", "booking_audit", "flyway_schema_history")
    if (toc.returncode or not re.search(rf"^;[ \t]+dbname:[ \t]+{re.escape(database)}[ \t]*$", listing, re.MULTILINE)
            or any(f" TABLE DATA public {table} " not in listing for table in required)):
        raise ValueError("Bản sao lưu thiếu database hoặc các bảng bắt buộc của V25.")
    with backup.open("rb") as stream:
        check = subprocess.run(compose + ["pg_restore", "--file=/dev/null"], stdin=stream, capture_output=True)
    if check.returncode:
        raise ValueError("Không đọc được toàn bộ bản sao lưu. Tạo lại bản sao lưu trước khi Apply.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("Preview", "Apply", "Verify"))
    parser.add_argument("--data-dir", type=Path, default=ROOT / ".data/studenthub_academic_k67_k70")
    parser.add_argument("--reviewed-plan")
    parser.add_argument("--backup", type=Path)
    args = parser.parse_args()
    apply = args.mode == "Apply"
    if (apply and not (args.backup and args.reviewed_plan)) or (not apply and (args.backup or args.reviewed_plan)):
        parser.error("Apply yêu cầu --backup và --reviewed-plan. Preview và Verify chỉ đọc.")
    compose = ["docker", "compose", "-p", "studenthub-p1", "exec", "-T",
               "-e", "PGCLIENTENCODING=UTF8", "postgres"]
    try:
        config = subprocess.check_output(["docker", "compose", "-p", "studenthub-p1",
                                          "config", "--format", "json"], cwd=ROOT)
        spec = json.loads(config)
        if (spec["services"]["postgres"]["environment"]["POSTGRES_DB"] != "studenthub"
                or spec["volumes"]["postgres_data"]["name"] != "studenthub-p1_postgres_data"):
            raise ValueError("Sai database hoặc volume PostgreSQL của project studenthub-p1.")
        service = subprocess.check_output(["docker", "compose", "-p", "studenthub-p1",
                                           "ps", "-q", "postgres"], cwd=ROOT, text=True).strip()
        mounted = subprocess.check_output(["docker", "inspect", "--format",
            '{{range .Mounts}}{{println .Name}}{{end}}', service], text=True).splitlines()
        if "studenthub-p1_postgres_data" not in mounted:
            raise ValueError("PostgreSQL đang chạy với volume khác.")
        snapshot = read_snapshot(args.data_dir)
        variables, sql = cleanup_transaction(snapshot, apply, args.reviewed_plan)
        if apply:
            verify_backup(compose, args.backup)
        result = subprocess.run(compose + ["psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
            "-U", "studenthub", "-d", "studenthub", *variables], cwd=ROOT, input=sql, capture_output=True)
        if result.returncode:
            raise ValueError("Giao dịch đã rollback. Kiểm tra kết nối, Flyway V25 và các khóa ngoại danh mục.")
        report_line, status = result.stdout.decode("utf-8").splitlines()
        report = json.loads(report_line)
        verified = args.mode == "Verify" and report["valid"] and report["changes"] == 0
        print(json.dumps({**report, "status": "verified" if verified else status}, ensure_ascii=False, indent=2))
        if apply and status != "committed":
            print("Preview không hợp lệ hoặc plan_id đã thay đổi. Chưa xóa dữ liệu.", file=sys.stderr)
        return int(not report["valid"] or (apply and status != "committed")
                   or (args.mode == "Verify" and not verified))
    except (OSError, UnicodeError, csv.Error, subprocess.CalledProcessError, KeyError, json.JSONDecodeError):
        print("Không đọc được dữ liệu, bản sao lưu hoặc cấu hình Compose.", file=sys.stderr)
        return 1
    except ValueError as error:
        print(str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
