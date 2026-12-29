"""Validate and import the local StudentHub v2 academic directory."""
import argparse
import base64
from collections import Counter
import csv
import json
from pathlib import Path
import re
import subprocess
import unicodedata

ROOT = Path(__file__).resolve().parents[2]
ADVISOR_YEAR = "2026-2027"
EXPECTED_COHORTS = {"K67": 695, "K68": 1753, "K69": 2912, "K70": 3976, "K71": 0}
EXPECTED_CONTACTS = 15
CODE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}")
EMAIL = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]+")
# Filenames, database identifiers, and column names interpolated into SQL are constants.
# (key columns, required values, optional values, expected source rows)
SPECS = {
    "faculties.csv": ("academic_faculties", ("code",), ("code", "name"), (), 8),
    "majors.csv": ("academic_majors", ("code",), ("code", "faculty_code", "name"), ("english_name",), 20),
    "classes.csv": ("academic_classes", ("code",), ("code", "major_code", "cohort"), ("source_group",), 220),
    "teachers_final.csv": ("academic_teachers", ("teacher_key",), ("teacher_key", "full_name"),
        ("official_code", "email", "academic_title", "academic_degree", "faculty_code", "source_status", "source_ref"), 251),
    "students_final.csv": ("academic_students", ("student_code",), ("student_code", "full_name"),
        ("cohort", "major_code", "class_code", "email", "source_group", "source_ref"), 9336),
    "class_advisors_2026_2027.csv": ("academic_class_advisors", ("class_code", "academic_year"), ("class_code",),
        ("academic_year", "teacher_key", "source_ref"), 220),
}
ALIASES = {
    "code": (),
    "name": (),
    "faculty_code": ("faculty_id", "faculty", "ma_khoa", "ma_khoa_vien"),
    "major_code": ("major_id", "major", "program_code", "ma_nganh"),
    "class_code": ("class_id", "class", "course_class_code", "ma_lop", "ma_lop_khoa_hoc"),
    "english_name": ("name_en", "major_name_en", "major_name_english", "ten_tieng_anh"),
    "full_name": ("student_name", "teacher_name", "lecturer_name", "name", "ho_ten", "ho_va_ten"),
    "cohort": ("cohort_code", "intake", "intake_code", "khoa", "khoa_tuyen_sinh"),
    "student_code": ("student_id", "student_number", "mssv", "ma_sinh_vien"),
    "teacher_key": ("internal_key", "internal_id", "teacher_uid", "teacher_id", "teacher_code", "lecturer_id", "advisor_key", "advisor_id", "ma_noi_bo"),
    "official_code": ("official_teacher_code", "teacher_code_original", "original_teacher_code", "lecturer_code", "ma_giang_vien"),
    "email": ("teacher_email", "student_email", "dia_chi_email"),
    "academic_title": ("title", "academic_rank", "academic_rank_degree", "hoc_ham"),
    "academic_degree": ("degree", "qualification", "hoc_vi"),
    "source_status": ("status", "original_status", "trang_thai"),
    "source_group": ("raw_group", "original_group", "source_major_group", "major_group", "nhom_nguon"),
    "source_ref": ("source_file", "source", "nguon"),
    "academic_year": ("school_year", "year", "nam_hoc"),
}
CODE_FIELDS = {"code", "faculty_code", "major_code", "class_code", "student_code", "teacher_key", "official_code"}
UPPERCASE_FIELDS = {"code", "faculty_code", "major_code", "class_code"}
MAX_ERRORS = 100


def normalize_header(value):
    value = unicodedata.normalize("NFKD", value.casefold()).replace("đ", "d")
    return re.sub("[^a-z0-9]+", "_", "".join(c for c in value if not unicodedata.combining(c))).strip("_")


def column_map(filename, fields, headers, overrides):
    normalized = [normalize_header(h) for h in headers]
    if not normalized or "" in normalized or len(set(normalized)) != len(normalized):
        raise ValueError("header trống hoặc trùng tên cột")
    if set(overrides) - set(fields):
        raise ValueError("bản ánh xạ có trường ngoài schema")
    prefix = {"faculties.csv": "faculty", "majors.csv": "major", "classes.csv": "class"}.get(filename)
    mapping = {}
    for field in fields:
        aliases = ALIASES[field]
        if field == "code":
            aliases = (f"{prefix}_code", f"{prefix}_id", {"faculty": "ma_khoa", "major": "ma_nganh", "class": "ma_lop"}[prefix])
        if field == "name":
            aliases = (f"{prefix}_name", f"{prefix}_name_vi", {"faculty": "ten_khoa", "major": "ten_nganh"}[prefix])
        if filename == "class_advisors_2026_2027.csv" and field == "teacher_key":
            aliases += ("advisor_teacher_key", "gvcn_key", "advisor_teacher_id", "teacher_code", "ma_giang_vien")
        if field in overrides:
            exact = overrides[field]
            if not isinstance(exact, str) or exact not in headers:
                raise ValueError(f"không tìm thấy cột được ánh xạ cho {field}")
            indices = [headers.index(exact)]
        elif field in normalized and headers[normalized.index(field)] not in overrides.values():
            indices = [normalized.index(field)]
        else:
            indices = [i for i, header in enumerate(normalized) if header in aliases and headers[i] not in overrides.values()]
        if len(indices) > 1:
            raise ValueError(f"nhiều cột có thể là {field}; dùng --columns")
        if indices:
            mapping[field] = indices[0]
    if len(set(mapping.values())) != len(mapping):
        raise ValueError("một cột nguồn được ánh xạ vào nhiều trường")
    return mapping


def validate_value(field, value):
    if any(unicodedata.category(c) == "Cc" for c in value):
        raise ValueError(f"{field} có ký tự điều khiển")
    if not value:
        return None
    if field in CODE_FIELDS:
        if not CODE.fullmatch(value):
            raise ValueError(f"{field} sai định dạng mã")
        return value.upper() if field in UPPERCASE_FIELDS else value
    if field == "cohort":
        cohort = value.upper()
        if cohort.isascii() and cohort.isdigit():
            cohort = "K" + cohort
        if not re.fullmatch(r"K[0-9]{1,10}", cohort):
            raise ValueError("cohort cần có dạng K và số")
        return cohort
    if field == "academic_year":
        if not re.fullmatch(r"[0-9]{4}-[0-9]{4}", value) or int(value[5:]) != int(value[:4]) + 1:
            raise ValueError("academic_year cần có dạng 2026-2027")
        return value
    if field == "email":
        if len(value) > 254 or not EMAIL.fullmatch(value):
            raise ValueError("email sai định dạng")
    elif len(value) > (64 if field == "source_status" else 250):
        raise ValueError(f"{field} vượt chiều dài cho phép")
    return value


class Report:
    def __init__(self):
        self.files = {}
        self.errors = []

    def error(self, filename, line, message):
        self.files[filename]["errors"] += 1
        if len(self.errors) < MAX_ERRORS:
            self.errors.append(dict(file=filename, line=line, issue=message))

    @property
    def failed(self):
        return any(counts["errors"] for counts in self.files.values())


def read_table(folder, filename, spec, overrides, report):
    _, keys, required, optional, expected = spec
    counts = dict(expected=expected, read=0, valid=0, skipped=0, errors=0)
    report.files[filename] = counts
    rows = {}
    try:
        with (folder / filename).open(encoding="utf-8-sig", newline="") as stream:
            reader = csv.reader(stream, strict=True)
            headers = next(reader, None)
            mapping = column_map(filename, required + optional, headers or [], overrides)
            missing = set(required) - mapping.keys()
            if filename == "teachers_final.csv" and "official_code" in mapping:
                missing.discard("teacher_key")
            if filename == "class_advisors_2026_2027.csv" and "teacher_key" not in mapping:
                missing.add("teacher_key")
            if missing:
                raise ValueError("thiếu header " + ", ".join(sorted(missing)))
            counts["unmapped_headers"] = len(headers) - len(mapping)
            counts["unmapped_fields"] = sorted(set(required + optional) - mapping.keys())
            while True:
                line = reader.line_num + 1
                values = next(reader, None)
                if values is None:
                    break
                if not values or not any(v.strip() for v in values):
                    continue
                counts["read"] += 1
                try:
                    if len(values) != len(headers):
                        raise ValueError("số ô khác số cột header")
                    row = {field: validate_value(field, values[mapping[field]].strip()) if field in mapping else None
                           for field in required + optional}
                    if filename == "teachers_final.csv" and not row["teacher_key"] and row["official_code"]:
                        row["teacher_key"] = row["official_code"]
                    if filename == "class_advisors_2026_2027.csv":
                        if row["academic_year"] and row["academic_year"] != ADVISOR_YEAR:
                            raise ValueError("năm học khác phạm vi của tệp phân công")
                        row["academic_year"] = ADVISOR_YEAR
                    empty = [f for f in required if row[f] is None]
                    if empty:
                        raise ValueError("thiếu giá trị " + ", ".join(empty))
                    key = tuple(row[field] for field in keys)
                    previous = rows.get(key)
                    if previous is not None:
                        if all(previous[field] == value for field, value in row.items()):
                            counts["skipped"] += 1
                            continue
                        raise ValueError(f"trùng khóa với dòng {previous['source_line']}, nội dung mâu thuẫn")
                    rows[key] = dict(row, source_line=line)
                except ValueError as error:
                    report.error(filename, line, str(error))
    except (OSError, UnicodeError, csv.Error):
        report.error(filename, None, "không đọc được CSV UTF-8 hoặc cấu trúc CSV sai")
    except ValueError as error:
        report.error(filename, 1, str(error))
    counts["valid"] = len(rows)
    counts["difference"] = len(rows) - expected
    counts["missing"] = {field: sum(row[field] is None for row in rows.values()) for field in optional}
    return rows


def check_references(tables, report):
    faculties = tables["faculties.csv"]
    majors = tables["majors.csv"]
    classes = tables["classes.csv"]
    teachers = tables["teachers_final.csv"]
    students = tables["students_final.csv"]
    advisors = tables["class_advisors_2026_2027.csv"]
    teacher_ids = {}
    for row in teachers.values():
        for value in {row["teacher_key"], row["official_code"]} - {None}:
            previous = teacher_ids.setdefault(value, row)
            if previous is not row:
                report.error("teachers_final.csv", row["source_line"], "mã giảng viên trùng hoặc mơ hồ")

    for filename, field, index in [
        ("majors.csv", "faculty_code", faculties),
        ("classes.csv", "major_code", majors),
        ("teachers_final.csv", "faculty_code", faculties),
        ("students_final.csv", "major_code", majors),
        ("students_final.csv", "class_code", classes),
        ("class_advisors_2026_2027.csv", "class_code", classes),
    ]:
        for row in tables[filename].values():
            if row[field] is not None and (row[field],) not in index:
                report.error(filename, row["source_line"], f"{field} không tồn tại trong danh mục nguồn")

    for s in students.values():
        c = classes.get((s["class_code"],))
        if c and (c["major_code"] != s["major_code"] or (s["cohort"] and c["cohort"] != s["cohort"])):
            report.error("students_final.csv", s["source_line"], "lớp không khớp ngành hoặc khóa đã cung cấp")
    contacts = set()
    for a in advisors.values():
        if a["teacher_key"] is None:
            continue
        t = teacher_ids.get(a["teacher_key"])
        if not t:
            report.error("class_advisors_2026_2027.csv", a["source_line"], "không tìm thấy mã giảng viên được phân công")
            continue
        a["teacher_key"] = t["teacher_key"]
        if t["email"]:
            contacts.add(t["teacher_key"])
    cohorts = Counter(s["cohort"] or "UNKNOWN" for s in students.values())
    return dict(
        cohorts={c: dict(expected=EXPECTED_COHORTS.get(c, 0), actual=cohorts[c],
                         difference=cohorts[c] - EXPECTED_COHORTS.get(c, 0))
                 for c in sorted(EXPECTED_COHORTS.keys() | cohorts.keys())},
        advisors_with_name_and_email=dict(expected=EXPECTED_CONTACTS, actual=len(contacts),
                                          difference=len(contacts) - EXPECTED_CONTACTS),
        classes_without_assigned_teacher=sum(
            not advisors.get((c["code"], ADVISOR_YEAR), {}).get("teacher_key") for c in classes.values()),
    )


def sql_transaction(tables):
    payload = base64.b64encode(json.dumps({SPECS[f][0]: list(rows.values()) for f, rows in tables.items()},
                                          ensure_ascii=False).encode("utf-8")).decode("ascii")
    commands = [
        "BEGIN;", "SET LOCAL log_error_verbosity = terse;", "SET LOCAL log_min_error_statement = 'panic';",
        "SET LOCAL log_statement = 'none';",
        "DO $$ BEGIN PERFORM pg_advisory_xact_lock(71001010); END $$;",
        """DO $$ BEGIN
            IF EXISTS (SELECT FROM academic_students s WHERE to_jsonb(s)->>'directory_scope' IN ('IN_SCOPE','OUT_OF_SCOPE')
                       AND NOT s.is_demo)
            THEN RAISE EXCEPTION 'Student v5 snapshot already installed'; END IF;
        END $$;""",
        "CREATE TEMP TABLE directory_stage(data text) ON COMMIT DROP;",
        "COPY directory_stage FROM STDIN;", payload, r"\.",
        "CREATE TEMP TABLE directory_changes(table_name text, action text) ON COMMIT DROP;",
    ]
    for table, keys, required, optional, _ in SPECS.values():
        fields = required + optional + ("source_line",)
        values = ", ".join(f"s.{field}" for field in fields)
        match = " AND ".join(f"d.{key}=s.{key}" for key in keys)
        updates = {f: f"coalesce(s.{f},d.{f})" if f in optional else f"s.{f}"
                   for f in fields if f not in keys and f != "source_line"}
        changed = " OR ".join([f"d.{f} IS DISTINCT FROM {expr}" for f, expr in updates.items()]
                              + ["d.source_line IS DISTINCT FROM s.source_line"])
        assignments = ", ".join(f"{f}={expr}" for f, expr in updates.items())
        codes = " OR ".join(
            f"EXISTS (SELECT FROM {SPECS[f][0]} ref WHERE ref.{SPECS[f][1][0]}=s.{column} AND ref.is_demo)"
            for column, f in {
                "faculty_code": "faculties.csv", "major_code": "majors.csv",
                "class_code": "classes.csv", "teacher_key": "teachers_final.csv",
            }.items() if column in fields)
        demo_row = f"EXISTS (SELECT FROM {table} d WHERE {match} AND d.is_demo)" if table != "academic_class_advisors" else "false"
        commands.append(f"""
DO $$ BEGIN
    IF EXISTS (
        SELECT FROM directory_stage v,
             jsonb_populate_recordset(NULL::{table}, convert_from(decode(v.data,'base64'),'UTF8')::jsonb->'{table}') s
        WHERE {demo_row} OR {codes or 'false'}
    ) THEN RAISE EXCEPTION 'CSV contains a reserved demo record'; END IF;
END $$;
WITH changes AS (
    MERGE INTO {table} d
    USING (
        SELECT data.*
        FROM directory_stage v,
             jsonb_populate_recordset(NULL::{table}, convert_from(decode(v.data,'base64'),'UTF8')::jsonb->'{table}') data
    ) AS s ON {match}
    WHEN MATCHED AND ({changed}) THEN UPDATE SET {assignments}, source_line=s.source_line
    WHEN NOT MATCHED THEN INSERT ({', '.join(fields)}) VALUES ({values})
    RETURNING merge_action() AS action
)
INSERT INTO directory_changes SELECT '{table}',action FROM changes;
""")
    commands += [
        """SELECT coalesce(jsonb_object_agg(table_name, counts), '{}'::jsonb) FROM (
            SELECT table_name, jsonb_build_object('inserted',count(*) FILTER (WHERE action='INSERT'),
                                                  'updated',count(*) FILTER (WHERE action='UPDATE')) counts
            FROM directory_changes GROUP BY table_name
        ) as totals;""",
        "COMMIT;",
    ]
    return ("\n".join(commands) + "\n").encode()


def apply(tables):
    result = subprocess.run(
        ["docker", "compose", "exec", "-T", "-e", "PGCLIENTENCODING=UTF8", "postgres", "psql",
         "-XqAt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=terse", "-U", "studenthub", "-d", "studenthub"],
        cwd=ROOT, input=sql_transaction(tables), capture_output=True,
    )
    if result.returncode:
        if b"Student v5 snapshot already installed" in result.stderr:
            raise RuntimeError("Danh mục v5 đã được áp dụng. Dùng sync_snapshot.py để cập nhật sinh viên hoặc CLB.")
        raise RuntimeError("PostgreSQL từ chối import hoặc kết nối bị gián đoạn. Kiểm tra Flyway V13 và khóa danh mục rồi chạy lại an toàn.")
    return json.loads(result.stdout)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--columns", type=Path, help="JSON: tên CSV -> trường chuẩn -> tên header thực tế")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="Kiểm tra CSV, không kết nối database (mặc định)")
    mode.add_argument("--apply", action="store_true", help="Ghi vào PostgreSQL sau khi cả bộ dữ liệu hợp lệ")
    args = parser.parse_args()
    overrides = {}
    if args.columns:
        try:
            overrides = json.loads(args.columns.read_text(encoding="utf-8-sig"))
            if (not isinstance(overrides, dict) or set(overrides) - SPECS.keys()
                    or any(not isinstance(v, dict) for v in overrides.values())):
                raise ValueError
        except (OSError, ValueError):
            parser.error("tệp --columns không hợp lệ")
    report = Report()
    tables = {f: read_table(args.data_dir, f, spec, overrides.get(f, {}), report) for f, spec in SPECS.items()}
    references = check_references(tables, report)
    result = dict(mode="apply" if args.apply else "dry-run", files=report.files, **references, issues=report.errors)
    if args.apply and not report.failed:
        try:
            stats = apply(tables)
        except RuntimeError as error:
            result["database_error"] = str(error)
        except OSError:
            result["database_error"] = "Không xác nhận được giao dịch PostgreSQL. Kiểm tra kết nối, Flyway V13 và ràng buộc danh mục. Có thể chạy lại an toàn."
        else:
            for f, (table, *_) in SPECS.items():
                inserted = stats.get(table, {}).get("inserted", 0)
                updated = stats.get(table, {}).get("updated", 0)
                report.files[f].update(inserted=inserted, updated=updated, unchanged=len(tables[f])-inserted-updated)
    print(json.dumps(result, indent=2))
    return int(report.failed or "database_error" in result)


if __name__ == "__main__":
    raise SystemExit(main())
