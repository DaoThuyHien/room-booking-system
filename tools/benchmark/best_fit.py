"""Run the V26/V27 StudentHub room recommendation benchmark in disposable containers."""
import argparse
import base64
import csv
from datetime import date, timedelta
import hashlib
import io
import json
import math
import os
from pathlib import Path
import platform
import re
import secrets
import statistics
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
PROJECTIONS = {
    "rooms": "rooms", "calendar": "p1_calendar", "coverage": "academic_timetable_coverage",
    "return_blocks": "room_return_safety_blocks", "holds": "room_use_safety_holds",
    "transfers": "room_use_transfers", "late_returns": "room_use_returns",
}


def run(*command, input=None, env=None):
    result = subprocess.run(command, cwd=ROOT, input=input, env=env, capture_output=True)
    if result.returncode:
        raise RuntimeError(f"{command[0]} {command[1]} failed: {result.stderr.decode(errors='replace').strip()}")
    return result.stdout


def snapshot(args):
    if args.snapshot:
        return json.loads(args.snapshot.read_text(encoding="utf-8"))
    if args.start_date is None:
        raise ValueError("Specify --start-date when capturing a source snapshot.")
    container = args.source_container or run("docker", "compose", "-p", "studenthub-p1", "ps", "-q", "postgres").decode().strip()
    if not container:
        raise ValueError("Production PostgreSQL is not running under project studenthub-p1.")
    if args.source_db != "studenthub" and not args.source_container:
        raise ValueError("Specify the QA container explicitly when using a QA database.")
    sql = (HERE / "best_fit_snapshot.sql").read_bytes()
    result = run("docker", "exec", "-i", "-e", "PGCLIENTENCODING=UTF8", container, "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
                 "-v", f"first_day={args.start_date}", "-v", f"days={args.days}", "-U", "studenthub",
                 "-d", args.source_db, input=sql)
    data = json.loads(result)
    data["source_kind"] = "QA / nguồn chỉ định" if args.source_container else "Windows / studenthub-p1"
    data["postgres_image"] = run("docker", "inspect", "--format", "{{.Image}}", container).decode().strip()
    if not args.source_container:
        first = date.fromisoformat(data["first_day"])
        last = first + timedelta(days=data["days"] - 1)
        if not any(date.fromisoformat(window["first_day"]) <= first
                   and date.fromisoformat(window["last_day"]) >= last for window in data["coverage"]):
            raise ValueError("Kỳ đo Windows phải nằm hoàn toàn trong một khoảng phủ thời khóa biểu đã nhập.")
        if not data["timetable_present"]:
            raise ValueError("Kỳ đo Windows cần ít nhất một lịch học chính thức trong snapshot.")
    return data


def load_sql(data):
    v23 = (ROOT / "backend/src/main/resources/db/migration/V23__room_scope_resources_and_continuity.sql").read_text(encoding="utf-8")
    function = re.search(r"CREATE OR REPLACE FUNCTION p1_room_reason\b.*?^\$\$;", v23, re.S | re.M)[0]
    body = function.split("AS $$", 1)[1].rsplit("$$;", 1)[0].strip()
    if data["version"] not in {"26", "27"}:
        raise ValueError("Benchmark supports Flyway V26 and V27 source snapshots.")
    # V27 adds P1 deadlines on booking_requests. The projected tables and the
    # deployed availability function must still satisfy the benchmark contract.
    if data["availability_body"].strip() != body:
        raise ValueError("Deployed room availability function does not match the benchmark implementation.")
    projection = {key: data[key] for key in PROJECTIONS}
    payload = base64.b64encode(json.dumps(projection, ensure_ascii=False).encode()).decode()
    load = "\n".join(f"INSERT INTO {table} SELECT j.* FROM payload CROSS JOIN LATERAL "
                     f"jsonb_populate_recordset(NULL::{table},convert_from(decode(line,'base64'),'UTF8')::jsonb->'{key}') j;"
                     for key, table in PROJECTIONS.items())
    prelude = (HERE / "best_fit_projection.sql").read_text(encoding="utf-8")
    return (f"BEGIN;\n{prelude}\nCOPY payload FROM STDIN;\n{payload}\n\\.\n{load}\n{function}\n"
            "CREATE INDEX ON p1_calendar(room_id,kind,start_at,occupied_until);\nANALYZE;\nCOMMIT;\n").encode()


def execute(args, data, sql):
    base = "bestfit-" + secrets.token_hex(5)
    db = base + "-db"
    password = secrets.token_urlsafe(24)
    env = os.environ | {"POSTGRES_PASSWORD": password, "BENCHMARK_PASSWORD": password}
    locale = data["locale"]
    if locale[0] != "c" or locale[1] != locale[2] or not re.fullmatch(r"[A-Za-z0-9_.@-]+", locale[1]):
        raise ValueError("Only a libc PostgreSQL database with matching LC_COLLATE and LC_CTYPE is supported.")
    pg = args.postgres_image or data["postgres_image"]
    run("docker", "network", "create", "--internal", base)
    try:
        run("docker", "run", "-d", "--name", db, "--network", base, "--network-alias", "snapshot",
            "-e", "POSTGRES_USER=bench", "-e", "POSTGRES_DB=bestfit", "-e", "POSTGRES_PASSWORD",
            "-e", f"POSTGRES_INITDB_ARGS=--locale={locale[1]}", "--tmpfs", "/var/lib/postgresql/data",
            pg, env=env)
        for _ in range(45):
            probe = subprocess.run(["docker", "exec", db, "pg_isready", "-h", "127.0.0.1", "-U", "bench", "-d", "bestfit"],
                                   capture_output=True)
            if probe.returncode == 0:
                break
            time.sleep(1)
        else:
            raise RuntimeError("Benchmark PostgreSQL did not become ready.")
        psql = ["docker", "exec", "-i", db, "psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", "bench", "-d", "bestfit"]
        actual = json.loads(run(*psql, input=b"""SELECT json_build_array(current_setting('server_version'),
            json_build_array(datlocprovider,datcollate,datctype,datlocale,daticurules,datcollversion))
            FROM pg_database WHERE datname=current_database();"""))
        if actual != [data["postgres"], locale]:
            raise ValueError("Benchmark PostgreSQL version/collation does not match the snapshot.")
        run(*psql, input=sql)
        command = ["docker", "run", "--rm", "--network", base, "-e", "BENCHMARK_PASSWORD", "--entrypoint", "java"]
        if args.jar:
            command.extend(["-v", f"{args.jar.resolve()}:/app/app.jar:ro"])
        command.extend([args.image, "-Dloader.main=vn.edu.uet.booking.BestFitExperiment", "-cp", "/app/app.jar",
                        "org.springframework.boot.loader.launch.PropertiesLauncher", str(args.seed), data["first_day"],
                        str(data["days"]), str(args.requests), str(args.rounds), str(args.warmup)])
        return run(*command, env=env).decode("utf-8")
    finally:
        subprocess.run(["docker", "rm", "-f", db], capture_output=True)
        subprocess.run(["docker", "network", "rm", base], capture_output=True)


def ratio(numerator, denominator):
    return numerator / denominator if denominator else None


def timing(values):
    values = sorted(values)
    return tuple(round(value / 1_000_000, 6) for value in
                 (statistics.mean(values), statistics.median(values), values[math.ceil(0.95 * len(values)) - 1]))


def summarize(raw, expected, rounds):
    data = list(csv.DictReader(io.StringIO(raw)))
    fixed = ["request_id", "start_at", "end_at", "attendees", "representative_type", "covered", "eligible",
             "first_id", "first_capacity", "best_id", "best_capacity"]
    groups = {}
    for row in data:
        groups.setdefault(int(row["request_id"]), []).append(row)
    if sorted(groups) != list(range(1, expected + 1)):
        raise ValueError("Measured request IDs differ from the experiment plan.")
    detail = []
    better = equal = worse = 0
    for request_id, observations in sorted(groups.items()):
        first = observations[0]
        if sorted(int(row["round"]) for row in observations) != list(range(1, rounds + 1)) or any(
                any(row[key] != first[key] for key in fixed) for row in observations):
            raise ValueError(f"Non-reproducible result across rounds for request {request_id}.")
        attendees = int(first["attendees"])
        found = bool(first["first_id"])
        slack_a = int(first["first_capacity"]) - attendees if found else None
        slack_b = int(first["best_capacity"]) - attendees if found else None
        if found:
            better += slack_b < slack_a
            equal += slack_b == slack_a
            worse += slack_b > slack_a
        detail.append({**{key: first[key] for key in fixed}, "found": found, "first_spare": slack_a, "best_spare": slack_b,
                       "valid_selection": True})
    served = [r for r in detail if r["found"]]
    people = sum(int(r["attendees"]) for r in served)
    first_spare = sum(r["first_spare"] for r in served)
    best_spare = sum(r["best_spare"] for r in served)
    reduction = ratio(100 * (first_spare - best_spare), first_spare)
    summaries = []
    for method, prefix, query, select in (
            ("First-Fit", "first", "filter_query_ns", "first_select_ns"),
            ("Best-Fit", "best", "recommend_query_ns", "best_select_ns")):
        seats = sum(int(r[f"{prefix}_capacity"]) for r in served)
        values = [int(r[query]) + int(r[select]) for r in data]
        scores = dict(method=method, requests=expected, found=len(served), not_found=expected-len(served),
                      covered_requests=sum(r["covered"]=="true" for r in detail),
                      total_attendees=people, total_capacity=seats, mean_spare=ratio(seats-people,len(served)),
                      utilization_pct=ratio(100*people,seats), valid_selected=len(served),
                      best_fit_spare_reduction_pct=reduction if prefix=="best" else None,
                      best_fit_better=better, best_fit_equal=equal, best_fit_worse=worse,
                      timing_observations=len(values))
        for phase, times in [("total", values), ("query", [int(r[query]) for r in data]),
                             ("select", [int(r[select]) for r in data]),
                             ("filter_reference", [int(r["filter_query_ns"]) for r in data])]:
            for stat, value in zip(("mean", "median", "p95"), timing(times)):
                scores[f"{phase}_{stat}_ms"] = value
        summaries.append(scores)
    return detail, summaries


def write_csv(path, rows):
    with path.open("w", newline="", encoding="utf-8-sig") as file:
        writer = csv.DictWriter(file, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def chart(output, rows, data):
    os.environ.setdefault("MPLCONFIGDIR", tempfile.gettempdir())
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    plt.rcParams["svg.fonttype"] = "none"
    fig, axes = plt.subplots(1, 2, figsize=(12, 5.3), layout="constrained")
    reduction = rows[1]["best_fit_spare_reduction_pct"]
    title = "Gợi ý phòng StudentHub" if reduction is None else f"Best-Fit giảm {reduction:.1f}% ghế dư"
    fig.suptitle(title, fontsize=23, x=.055, ha="left", fontweight="bold")
    fig.supxlabel(f'{data["source_kind"]} · {rows[0]["found"]}/{rows[0]["requests"]} yêu cầu tìm được phòng',
                  fontsize=12, color="#475569")
    for ax, key, title, suffix in zip(axes, ("mean_spare", "utilization_pct"),
                                     ("Ghế dư trung bình", "Tỷ lệ sử dụng sức chứa"), (" ghế", "%")):
        ax.set_title(title, loc="left", fontsize=14)
        vals = [r[key] for r in rows]
        bars = ax.bar([r["method"] for r in rows], [v or 0 for v in vals], color=["#64748b", "#087f73"], width=.54)
        ax.set_ylim(0, 105 if suffix=="%" else max(1, 1.25*max([v or 0 for v in vals])))
        ax.spines[["top", "right"]].set_visible(False)
        ax.grid(axis="y", color="#e2e8f0")
        ax.set_axisbelow(True)
        ax.bar_label(bars, labels=[f"{v:.1f}{suffix}" if v is not None else "N/A" for v in vals], padding=5)
    for ext in ("png", "svg"):
        fig.savefig(output / f"best-fit.{ext}", dpi=180, facecolor="white")
    plt.close(fig)
    svg = output / "best-fit.svg"
    svg.write_text("\n".join(line.rstrip() for line in svg.read_text(encoding="utf-8").splitlines())+"\n", encoding="utf-8")


def report(args, data, rows, digest, head, build, code, docker_cpu):
    a, b = rows
    def fmt(x, suffix=""):
        return "N/A" if x is None else f"{x:.3f}{suffix}"
    header = f"""# Experiment 01 · Best-Fit StudentHub

Nguồn **{data['source_kind']}**, trích tại {data['captured_at']}. Kỳ yêu cầu bắt đầu {data['first_day']}, dài {data['days']} ngày. Snapshot SHA-256 `{digest}`. Git `{head}`, build `{build}`, SHA-256 mã đo `{code}`. Máy điều phối {platform.platform()}, Docker thấy {docker_cpu} CPU, runtime Java 25, PostgreSQL {data['postgres']}, collation {data['locale'][1]}. Dữ liệu gồm {len(data['rooms'])} phòng, {len(data['calendar'])} khoảng bận trong kỳ ({sum(r['kind']=='BOOKING' for r in data['calendar'])} lịch mượn), {a['covered_requests']}/{a['requests']} yêu cầu nằm trong kỳ có dữ liệu TKB.

## Phương pháp

BookingService chạy trực tiếp qua entry point JVM, đọc snapshot Flyway V{data['version']} bằng hàm PostgreSQL khớp mã nguồn. Best-Fit nhận phòng đầu tiên trong nhóm `recommended` từ `rooms(..., recommend=true)`. API chỉ đánh dấu nhóm sức chứa nhỏ nhất trong tập hợp lệ; thứ tự thực tế trong nhóm là tầng, tòa, mã và ID. First-Fit lấy đúng tập phòng khả dụng từ đường gọi `recommend=false` và chọn theo thứ tự tầng, tòa, mã, ID cố định của PostgreSQL, với NULL sau cùng. Mỗi lần đo đối chiếu toàn bộ ID hợp lệ của hai đường gọi và kiểm tra cờ gợi ý, sức chứa và tính hợp lệ của phòng chọn. Hai đường gọi dùng cùng loại đại diện, bộ lọc lịch học/lịch mượn, khoảng đệm 15 phút và điều kiện phòng.

Seed `{args.seed}`. Sinh {args.requests} yêu cầu độc lập một ngày, chọn đều ngày thứ Hai–thứ Bảy trong kỳ và mốc 30 phút hợp lệ trong 07:00–19:00. Độ dài chọn đều từ 1 đến 3 giờ theo bước 30 phút. Nhóm số người 10–30, 31–60, 61–100, 101–160 và 161–260 có xác suất 35%, 30%, 20%, 10%, 5%; số người chọn đều trong nhóm. Lớp, CLB và nhóm học thuật có xác suất 55%, 25%, 20%. Hai sinh viên tổng hợp đại diện cho quyền thông thường và quyền nhóm học thuật đã được xác nhận. Mốc nghiệp vụ cố định ở 00:00, ba ngày trước kỳ đo, để các yêu cầu đáp ứng quy tắc 48 giờ. Thời gian yêu cầu trong CSV lưu UTC.

Warm-up {args.warmup} yêu cầu riêng. Đo {args.rounds} vòng, xáo thứ tự yêu cầu theo seed và luân phiên đường gọi chạy trước. PostgreSQL cô lập giữ một snapshot đọc nhất quán; không giữ chỗ sau mỗi lần chọn. Các chỉ số phân bổ tính mỗi yêu cầu một lần; thời gian dùng toàn bộ {a['timing_observations']} quan sát cho mỗi phương pháp.

## Kết quả

| Chỉ số | First-Fit | Best-Fit |
|---|---:|---:|
"""
    lines = [
        ("Tìm được phòng", a["found"], b["found"]),
        ("Không tìm được phòng", a["not_found"], b["not_found"]),
        ("Ghế dư trung bình", fmt(a["mean_spare"]), fmt(b["mean_spare"])),
        ("Tỷ lệ sử dụng sức chứa", fmt(a["utilization_pct"], "%"), fmt(b["utilization_pct"], "%")),
        ("Thời gian tổng trung bình (ms)", fmt(a["total_mean_ms"]), fmt(b["total_mean_ms"])),
        ("Thời gian tổng median (ms)", fmt(a["total_median_ms"]), fmt(b["total_median_ms"])),
        ("Thời gian tổng P95 (ms)", fmt(a["total_p95_ms"]), fmt(b["total_p95_ms"])),
        ("Số lựa chọn hợp lệ", a["valid_selected"], b["valid_selected"]),
    ]
    table = "".join(f"| {label} | {x} | {y} |\n" for label, x, y in lines)
    return header + table + f"""
Best-Fit giảm **{fmt(b['best_fit_spare_reduction_pct'], '%')}** ghế dư; tốt hơn **{b['best_fit_better']}**, bằng **{b['best_fit_equal']}**, kém hơn **{b['best_fit_worse']}** yêu cầu trên tập cùng được đáp ứng.

## Công thức và giới hạn

Ghế dư = sức chứa − số người. Ghế dư trung bình chia cho số yêu cầu có phòng. Tỷ lệ sử dụng = tổng số người / tổng sức chứa trên tập đó. Giảm ghế dư = (tổng ghế dư First-Fit − tổng ghế dư Best-Fit) / tổng ghế dư First-Fit. Mẫu số bằng 0 được ghi N/A (ô trống trong CSV). Hai phương pháp phải có cùng tập đáp ứng; công cụ dừng nếu điều đó sai. Các yêu cầu không tìm được phòng và kết quả bằng/kém đều được giữ.

Thời gian tổng = thời gian đường gọi service/JDBC + thời gian chọn phía JVM. Median là trung vị; P95 dùng phần tử hạng ceil(0,95 × N). `filter_reference` đo đường không gợi ý có lọc chung, kèm sắp xếp mặc định theo tên, truyền và ánh xạ dữ liệu. `select` đo bước chọn từ danh sách đã trả về, bao gồm lập chỉ mục ứng viên của First-Fit. Phép đo Best-Fit bao gồm cả xếp hạng SQL; không suy ra thời gian xếp hạng thuần bằng hiệu hai đường gọi. Kết quả không gồm HTTP, xác thực hoặc trình duyệt; lịch chiếu từ view sang bảng trong PostgreSQL cô lập nên số đo không đại diện độ trễ website chính.

Thực nghiệm một ngày và không cạnh tranh giữ chỗ; mẫu xác suất giả lập không ước lượng hành vi sinh viên. Ngoài khoảng TKB đã nhập, chỉ đánh giá theo dữ liệu đang có. Nếu ghi nguồn QA, dùng kết quả để kiểm chứng công cụ; cần chạy snapshot Windows cho số liệu thuyết trình về hệ thống đang triển khai.
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start-date", type=date.fromisoformat)
    parser.add_argument("--days", type=int, default=14)
    parser.add_argument("--seed", type=int, default=20261202)
    parser.add_argument("--requests", type=int, default=1000)
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--warmup", type=int, default=100)
    parser.add_argument("--source-container")
    parser.add_argument("--source-db", default="studenthub")
    parser.add_argument("--snapshot", type=Path)
    parser.add_argument("--postgres-image")
    parser.add_argument("--image", default="studenthub-bestfit:v27")
    parser.add_argument("--jar", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if not (2 <= args.days <= 90 and 1 <= args.requests <= 10000 and 2 <= args.rounds <= 10 and args.warmup >= 1):
        parser.error("Use 2–90 days, 1–10000 requests, 2–10 rounds and at least one warm-up.")
    if args.snapshot and (args.start_date or args.source_container):
        parser.error("Replay uses the dates and provenance in --snapshot.")
    import importlib.util
    if importlib.util.find_spec("matplotlib") is None:
        parser.error("Install matplotlib before running the benchmark.")
    if args.out.exists():
        parser.error("Choose a new output directory.")
    if not -(2**63) <= args.seed < 2**63:
        parser.error("Seed must fit a signed Java long.")
    data = snapshot(args)
    sql = load_sql(data)
    if not data["rooms"]:
        raise ValueError("The room catalogue is empty.")
    head = run("git", "rev-parse", "HEAD").decode().strip()
    build = (hashlib.sha256(args.jar.read_bytes()).hexdigest() if args.jar else
             run("docker", "image", "inspect", "--format", "{{.Id}}", args.image).decode().strip())
    java = ROOT / "backend/src/main/java/vn/edu/uet/booking"
    inputs = [java / name for name in ("BestFitExperiment.java", "BookingService.java", "BookingRules.java",
               "BookingMode.java", "RepresentativeService.java")]
    inputs.extend(HERE / name for name in ("best_fit.py", "best_fit_snapshot.sql", "best_fit_projection.sql"))
    code = hashlib.sha256(b"".join(path.read_bytes() for path in inputs)).hexdigest()
    docker_cpu = run("docker", "info", "--format", "{{.NCPU}}").decode().strip()
    raw = execute(args, data, sql)
    detail, summary = summarize(raw, args.requests, args.rounds)
    encoded = json.dumps(data, sort_keys=True, ensure_ascii=False, indent=2).encode("utf-8")
    digest = hashlib.sha256(encoded).hexdigest()
    args.out.mkdir(parents=True, exist_ok=False)
    (args.out / "snapshot.json").write_bytes(encoded)
    (args.out / "timings.csv").write_text(raw, encoding="utf-8-sig")
    write_csv(args.out / "requests.csv", detail)
    write_csv(args.out / "summary.csv", summary)
    (args.out / "report.md").write_text(report(args,data,summary,digest,head,build,code,docker_cpu), encoding="utf-8")
    chart(args.out, summary, data)
    print(f"{args.out}: {len(detail)} requests, {summary[0]['found']} jointly served; source {data['source_kind']}")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, RuntimeError, OSError) as error:
        raise SystemExit(str(error))
