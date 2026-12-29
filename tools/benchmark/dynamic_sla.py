"""Compare the normal P1 time rules of two pinned commits on paired synthetic cases."""
import argparse
from dataclasses import asdict, dataclass
from datetime import date, datetime, time, timedelta, timezone
from hashlib import sha256
from pathlib import Path
import random

from best_fit import ratio, run, write_csv

VERSIONS = {
    "V26": "d87d77064050c3df6f6cc2a01ae3628f78c28f3b",
    "V27": "4838917b249d9e1bb2340daf2c4667831d49d7db",
}
JAVA = "backend/src/main/java/vn/edu/uet/booking/"
VN = timezone(timedelta(hours=7), "ICT")
DAY = timedelta(days=1)
HOUR = timedelta(hours=1)
MINIMUM = timedelta(minutes=30)
ORIGIN = date(2026, 12, 7)
HOLIDAYS = {date(2026, 12, 24), date(2026, 12, 25),
            date(2027, 1, 1), date(2027, 1, 2), date(2027, 1, 4)}


def at(day, hour, minute=0):
    return datetime.combine(day, time(hour, minute), VN)


def working_day(day):
    return day.weekday() != 6 and day not in HOLIDAYS


def working(moment):
    return working_day(moment.date()) and at(moment.date(), 7) <= moment < at(moment.date(), 17)


def review_cutoff(use):
    day = use.date()
    while not (working_day(day) and use > at(day, 7)):
        day -= DAY
    return min(use, at(day, 17))


def work_shift(moment, elapsed, backward=False):
    if not elapsed:
        return moment
    day = moment.date()
    while True:
        if working_day(day):
            opening, closing = at(day, 7), at(day, 17)
            begin, end = (opening, min(moment, closing)) if backward else (max(moment, opening), closing)
            available = max(timedelta(), end - begin)
            if available >= elapsed:
                return end - elapsed if backward else begin + elapsed
            elapsed -= available
        day += -DAY if backward else DAY


def working_seconds(start, end):
    day, total = start.date(), timedelta()
    while start < end and day <= end.date():
        if working_day(day):
            total += max(timedelta(), min(end, at(day, 17)) - max(start, at(day, 7)))
        day += DAY
    return int(total.total_seconds())


def next_open(instant):
    if working(instant):
        return instant
    day = instant.date()
    while not (working_day(day) and instant <= at(day, 7)):
        day += DAY
    return at(day, 7)


@dataclass(frozen=True)
class Case:
    scenario: int
    group: str
    registered_at: datetime
    use_at: datetime
    email_delay_seconds: int
    response_seconds: int
    transfer_delay_seconds: int
    reviewer_work_seconds: int


@dataclass(frozen=True)
class Result:
    outcome: str
    warning: bool = False
    confirmation_deadline: datetime | None = None
    transfer_at: datetime | None = None
    working_seconds_at_transfer: int | None = None
    review_deadline: datetime | None = None
    review_attempt_at: datetime | None = None


def generate(seed, count):
    randomizer = random.Random(seed)
    monday_times = ((7, 0), (7, 15), (7, 29), (7, 30), (8, 0))
    for i in range(count):
        group = ("Tổng hợp", "Sáng thứ Hai", "Quanh ngày nghỉ", "Biên 30 phút")[i % 4]
        email_lag = randomizer.choice((0, 900, 4500, 14400))
        transfer_lag = randomizer.choice((0, 1, 120, 600))
        reviewer_lag = randomizer.choice((900, 1800, 3600, 10800, 21599, 21600, 25200, 32400, 35999, 36000))
        if i % 4 in (1, 3):
            day = ORIGIN + DAY * (7 * randomizer.randrange(6))
            hour, minute = randomizer.choice(monday_times[:3] if i % 4 == 3 else monday_times)
        else:
            day = (ORIGIN + DAY * randomizer.randrange(49) if i % 4 == 0 else
                   randomizer.choice(sorted(HOLIDAYS)) + DAY * randomizer.randint(-1, 3))
            if day.weekday() == 6:
                day += DAY
            hour, minute = randomizer.randrange(7, 19), randomizer.choice((0, 15, 30))
        use = at(day, hour, minute)
        registered = use - timedelta(hours=48, minutes=randomizer.choice((0, 1, 15, 120, 480, 960, 1440, 2880)))
        if i % 4 == 3:
            safe = work_shift(use, MINIMUM, backward=True)
            transfer = safe + timedelta(seconds=randomizer.choice((-900, -1, 0, 1, 900)))
            confirm = transfer - timedelta(seconds=transfer_lag)
            registered = min(use - 48 * HOUR, confirm - 22 * HOUR - timedelta(seconds=email_lag))
            response = int((confirm - registered).total_seconds()) - email_lag
        else:
            response = randomizer.choice((300, 1800, 10800, 28799, 28800, 43200, 57599,
                                          57600, 75600, 86399, 86400, 90000))
        yield Case(i + 1, group, registered, use, email_lag, response, transfer_lag, reviewer_lag)


def outcome(case, dynamic):
    sent = case.registered_at + timedelta(seconds=case.email_delay_seconds)
    confirmed = sent + timedelta(seconds=case.response_seconds)
    # V26's first token was issued at workflow start. Issuance at submission is
    # a controlled assumption shared by both versions. SMTP arrival is separate.
    confirmation_deadline = case.registered_at + DAY
    warning = False
    if dynamic:
        safe = work_shift(case.use_at, MINIMUM, backward=True)
        if case.registered_at >= safe:
            return Result("registration_blocked")
        warning = case.registered_at + DAY > safe
        confirmation_deadline = min(sent + DAY, safe)
    if confirmed >= confirmation_deadline:
        return Result("confirmation_expired", warning, confirmation_deadline)

    transfer = confirmed + timedelta(seconds=case.transfer_delay_seconds)
    budget = working_seconds(transfer, case.use_at)
    if dynamic and budget < 1800:
        # V27 labels this REVIEW_EXPIRED, but it never entered the PDT queue.
        return Result("transfer_blocked", warning, confirmation_deadline)

    review_deadline = work_shift(transfer, (10 if dynamic else 6) * HOUR)
    if dynamic:
        review_deadline = min(review_deadline, review_cutoff(case.use_at))
    review_attempt = next_open(work_shift(transfer, timedelta(seconds=case.reviewer_work_seconds)))
    final = "approved" if review_attempt < min(review_deadline, case.use_at) else "review_expired"
    return Result(final, warning, confirmation_deadline, transfer, budget, review_deadline, review_attempt)


def summarize(cases):
    details, summaries = [], []
    paired = [(case, outcome(case, False), outcome(case, True)) for case in cases]
    for case, old, new in paired:
        detail = asdict(case)
        for label, result in (("v26", old), ("v27", new)):
            detail.update({f"{label}_{key}": value for key, value in asdict(result).items()})
        details.append(detail)
    for index, (version, commit) in enumerate(VERSIONS.items(), 1):
        results = [row[index] for row in paired]
        transferred = [r for r in results if r.transfer_at is not None]
        short = sum(r.working_seconds_at_transfer < 1800 for r in transferred)
        counts = {k: sum(r.outcome == k for r in results) for k in (
            "registration_blocked", "confirmation_expired", "transfer_blocked", "review_expired", "approved")}
        assert sum(counts.values()) == len(paired)
        assert counts["review_expired"] + counts["approved"] == len(transferred)
        summaries.append(dict(version=version, commit=commit, scenarios=len(paired),
            warned=sum(r.warning for r in results), transferred=len(transferred),
            transferred_under_30min=short, pct_under_30min_of_transferred=ratio(100 * short, len(transferred)),
            pct_under_30min_of_scenarios=ratio(100 * short, len(paired)),
            transferred_no_work_time=sum(r.working_seconds_at_transfer == 0 for r in transferred),
            transferred_eligible=len(transferred)-short, **counts,
            approval_pct_of_scenarios=ratio(100 * counts["approved"], len(paired))))
    return details, summaries


def source_review():
    """Pin and fingerprint the source contracts used by the model."""
    checks = {
        "V26": ("initial.plus(frozenDuration.multipliedBy(reminder+1L))",
                "calendar.addWorkingHours(started,6)", 'transition(r,"PENDING_REVIEW"'),
        "V27": ("current.plus(Duration.ofHours(24)).isAfter(safe)", "delivered.plus(window.multipliedBy(3))",
                "transferred.isAfter(calendar.beforeWorking", "calendar.addWorkingHours(started,10)",
                "calendar.reviewCutoff", 'reviewReminder(request,current,next,"pdtRemindNineAt"'),
    }
    return {version: source_hash(commit, checks[version]) for version, commit in VERSIONS.items()}


def source_hash(commit, checks):
    service = run("git", "show", f"{commit}:{JAVA}BookingService.java")
    calendar = run("git", "show", f"{commit}:{JAVA}BusinessCalendar.java")
    if any(fragment.encode() not in service for fragment in checks):
        raise ValueError(f"Source contract does not match the model: {commit}")
    return sha256(service + calendar).hexdigest()


def chart(output, rows):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    plt.rcParams.update({"svg.fonttype": "none", "svg.hashsalt": "studenthub-sla"})
    fig, axes = plt.subplots(1, 2, figsize=(12, 5.3), layout="constrained")
    fig.suptitle("Dynamic SLA StudentHub", x=.055, ha="left", fontsize=23, fontweight="bold")
    fig.supxlabel(f"{rows[0]['scenarios']:,} kịch bản ghép cặp · Dữ liệu mô phỏng".replace(",", "."),
                  fontsize=12, color="#475569")
    for axis, key, label in zip(axes, ("transferred_under_30min", "approved"),
                                ("Chuyển PĐT khi còn dưới 30 phút", "Xét duyệt thành công")):
        counts = [r[key] for r in rows]
        bars = axis.bar(list(VERSIONS), counts, width=.5, color=["#64748b", "#087f73"])
        axis.set_title(label, loc="left", fontsize=15)
        axis.set_ylim(0, max(1, max(counts) * 1.22))
        axis.bar_label(bars, labels=[str(v) for v in counts], padding=5, fontsize=14)
        axis.spines[["top", "right"]].set_visible(False)
        axis.grid(axis="y", color="#e2e8f0")
        axis.set_axisbelow(True)
    for ext in ("png", "svg"):
        file = output / f"dynamic-sla.{ext}"
        fig.savefig(file, dpi=180, facecolor="white", metadata={"Date": None} if ext == "svg" else None)
        if ext == "svg":
            file.write_text("\n".join(line.rstrip() for line in file.read_text(encoding="utf-8").splitlines())+"\n",
                            encoding="utf-8")
    plt.close(fig)


def report(seed, rows, details, fingerprints):
    old, new = rows
    def pct(value):
        return "N/A" if value is None else f"{value:.2f}%"
    metrics = (
        ("Chuyển vào hàng đợi PĐT", "transferred"),
        ("Chuyển khi còn dưới 30 phút", "transferred_under_30min"),
        ("Chuyển khi không còn giờ làm việc", "transferred_no_work_time"),
        ("Chuyển với đủ ít nhất 30 phút", "transferred_eligible"),
        ("Bị chặn khi đăng ký", "registration_blocked"),
        ("Hết hạn xác nhận", "confirmation_expired"),
        ("Có xác nhận nhưng bị chặn trước PĐT", "transfer_blocked"),
        ("Hết hạn sau khi đã vào hàng đợi PĐT", "review_expired"),
        ("Được xét duyệt thành công trong mô phỏng", "approved"),
    )
    table = "\n".join(f"| {name} | {old[key]} | {new[key]} |" for name, key in metrics)
    gained = sum(row["v26_outcome"] != "approved" and row["v27_outcome"] == "approved" for row in details)
    lost = sum(row["v26_outcome"] == "approved" and row["v27_outcome"] != "approved" for row in details)
    return f"""# Thực nghiệm 02 · Dynamic SLA

Mô phỏng ghép cặp **{old['scenarios']} kịch bản**, seed **{seed}**. Mỗi kịch bản dùng cùng giờ gửi đơn, gửi email, phản hồi, độ trễ bàn giao workflow và thời gian phản hồi PĐT cho cả hai phiên bản. Đây là dữ liệu tổng hợp.

| Kết quả | V26 | V27 |
|---|---:|---:|
{table}
| Chuyển khi còn dưới 30 phút / số đã chuyển | {pct(old['pct_under_30min_of_transferred'])} ({old['transferred_under_30min']}/{old['transferred']}) | {pct(new['pct_under_30min_of_transferred'])} ({new['transferred_under_30min']}/{new['transferred']}) |
| Chuyển khi còn dưới 30 phút / toàn mẫu | {pct(old['pct_under_30min_of_scenarios'])} | {pct(new['pct_under_30min_of_scenarios'])} |
| Được xét duyệt / toàn mẫu | {pct(old['approval_pct_of_scenarios'])} ({old['approved']}/{old['scenarios']}) | {pct(new['approval_pct_of_scenarios'])} ({new['approved']}/{new['scenarios']}) |

V27 thay đổi **{new['transferred_under_30min']-old['transferred_under_30min']:+d} hồ sơ chuyển PĐT với dưới 30 phút** và **{new['approved']-old['approved']:+d} hồ sơ xét duyệt thành công**. Hết hạn xác nhận thay đổi {new['confirmation_expired']-old['confirmation_expired']:+d} hồ sơ. Trong từng cặp, {gained} hồ sơ chỉ thành công ở V27 và {lost} hồ sơ chỉ thành công ở V26. Tính riêng kết quả xử lý ở PĐT và kết quả chặn trước PĐT.

## Cách mô phỏng

- Bốn nhóm luân phiên gồm thời gian tổng hợp, sáng thứ Hai, sát các ngày nghỉ tổng hợp và quỹ xét duyệt quanh biên 30 phút. Lịch làm việc theo giờ Việt Nam, 07:00–17:00 (loại trừ 17:00), thứ Hai–thứ Bảy. Ngày nghỉ giả lập gồm {', '.join(map(str, sorted(HOLIDAYS)))}.
- Đăng ký ít nhất 48 giờ trước lượt đầu. Mỗi hồ sơ lấy một lượt, không trùng phòng và được phân công người xác nhận hợp lệ. Sinh viên chọn tiếp tục nếu gặp cảnh báo.
- V26 tính 24 giờ từ phát hành link đầu, giả định bắt đầu ngay sau đăng ký, rồi chuyển mọi quyết định hợp lệ đến PĐT. SLA 6 giờ làm việc. API PĐT vẫn yêu cầu quyết định trước giờ sử dụng và trong giờ làm việc.
- V27 tính 24 giờ từ gửi email đầu thành công và chặn tại hạn an toàn. Quyết định cấp 1 trước hạn có thể đến workflow trễ. Chuyển khi còn ít nhất 30 phút làm việc. SLA lấy mốc sớm hơn giữa 10 giờ làm việc và cơ hội cuối trước lượt sử dụng.
- Phản hồi cấp 1 đo từ giờ gửi thành công dự kiến, giả định dùng link mới nhất nếu đã tới mốc 8h hoặc 16h. PĐT phản hồi một lần sau thời lượng làm việc đã sinh, chuyển sang lần mở cửa tiếp theo nếu rơi đúng giờ đóng cửa. Hạn là mốc loại trừ. Hồ sơ có xác nhận hợp lệ nhưng không đủ quỹ khi chuyển được tính là chặn trước PĐT, dù backend V27 ghi trạng thái `REVIEW_EXPIRED`.
- Giờ dự kiến của email và các tác vụ đã được sinh sẵn. Không mô phỏng sự thay đổi hành vi do cảnh báo, nhắc hạn hoặc nhãn GẤP, việc từ chối chủ động, cạnh tranh FIFO, SMTP lỗi vĩnh viễn, tải thật và năng lực phòng. Kết quả thành công là kết quả có điều kiện theo các giả định trên.

## Mã nguồn đối chiếu

- V26 `{VERSIONS['V26']}`. SHA-256 của BookingService và BusinessCalendar: `{fingerprints['V26']}`.
- V27 `{VERSIONS['V27']}`. SHA-256 của BookingService và BusinessCalendar: `{fingerprints['V27']}`.

Đây là mô hình kiểm thử quy tắc nghiệp vụ từ hai commit, không phải phép đo tải HTTP hay dữ liệu vận hành. Tệp `requests.csv` chứa các đầu vào và đầu ra ghép cặp để kiểm tra lại.
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=20261202)
    parser.add_argument("--requests", type=int, default=1000)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.requests < 1 or args.out.exists():
        parser.error("Specify a positive case count and a new output directory.")
    fingerprints = source_review()
    details, summary = summarize(generate(args.seed, args.requests))
    args.out.mkdir(parents=True)
    write_csv(args.out / "requests.csv", details)
    write_csv(args.out / "summary.csv", summary)
    (args.out / "report.md").write_text(report(args.seed, summary, details, fingerprints), encoding="utf-8")
    chart(args.out, summary)
    print(f"{args.out}: {len(details)} paired scenarios")


if __name__ == "__main__":
    main()
