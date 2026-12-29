"""Run on the isolated fixture stack during PĐT office hours, before December 16, 2026."""
import argparse
from datetime import datetime, timedelta
from urllib.parse import urlencode
from uuid import uuid4

from api_p1 import Suite, VN

ROOM = "ZZ-TEST-COVERAGE"


def lookup(suite, start, end, mode):
    query = urlencode(dict(startAt=start, endAt=end, bookingMode=mode, attendees=20))
    return next(room for room in suite.call("GET", "/api/rooms?" + query) if room["name"] == ROOM)


def check(suite):
    policy = suite.call("GET", "/api/time-policy")
    assert policy["academicWindow"]["lastDay"] == "2026-12-20"
    assert policy["reviewAllowedNow"]
    cases = [
        ("SINGLE_DAY", "2026-12-18", "2026-12-18", True, 1),
        ("SINGLE_DAY", "2026-12-21", "2026-12-21", False, 1),
        ("CONSECUTIVE_DAYS", "2026-12-29", "2026-12-31", False, 3),
        ("DAILY_WINDOW", "2027-01-04", "2027-01-06", False, 3),
    ]
    for mode, first, last, covered, sessions in cases:
        start, end = first + "T09:00:00+07:00", last + "T10:00:00+07:00"
        room = lookup(suite, start, end, mode)
        assert room["available"] and room["timetableCovered"] == covered, room
        form = dict(
            bookingMode=mode, representative={"type":"CLASS"}, roomId=room["id"],
            purpose="Kiểm thử độ phủ thời khóa biểu", startAt=start, endAt=end,
            attendees=20, idempotencyKey=str(uuid4()),
        )
        request = suite.create(form)
        suite.confirm(request["id"])
        suite.approve(request["id"])
        assert len(suite.active_calendar(request["id"])) == sessions
        if not covered:
            # Check conflict on the last session, plus the exact 15-minute boundary.
            assert not lookup(suite, last + "T10:14:00+07:00", last + "T11:00:00+07:00", "SINGLE_DAY")["available"]
            assert lookup(suite, last + "T10:15:00+07:00", last + "T11:00:00+07:00", "SINGLE_DAY")["available"]
            suite.reject("POST", "/api/requests", dict(form, idempotencyKey=str(uuid4())), statuses=(409,))
        suite.cancellation(request["id"])
        print(f"PASS {mode} {first} to {last}, timetableCovered={covered}")

    busy = lookup(suite, "2026-12-22T09:00:00+07:00", "2026-12-22T10:00:00+07:00", "SINGLE_DAY")
    assert not busy["available"] and not busy["timetableCovered"] and "Trùng lịch học" in busy["reason"]
    invalid = [
        ("2026-12-19T09:00:00+07:00", "2026-12-21T10:00:00+07:00", "DAILY_WINDOW"),
        ("2027-01-03T09:00:00+07:00", "2027-01-03T10:00:00+07:00", "SINGLE_DAY"),
    ]
    for start, end, mode in invalid:
        suite.reject("GET", "/api/rooms?" + urlencode(dict(startAt=start, endAt=end, bookingMode=mode)), statuses=(400,))

    print("PASS known class outside coverage and Sunday guard")


def check_notice_outside_coverage(suite):
    policy = suite.call("GET", "/api/time-policy")
    server_now = datetime.fromisoformat(policy["serverTime"]).astimezone(VN)
    tomorrow = (server_now + timedelta(days=1)).replace(hour=10, minute=0, second=0, microsecond=0)
    assert tomorrow.date().isoformat() > policy["academicWindow"]["lastDay"]
    response = suite.reject("GET", "/api/rooms?" + urlencode({
        "startAt": tomorrow.isoformat(), "endAt": (tomorrow+timedelta(hours=1)).isoformat(),
    }), statuses=(400,))
    assert response["code"] == "MINIMUM_48_HOURS"
    print("PASS 48-hour guard outside timetable coverage")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--timeout", default=60, type=float)
    parser.add_argument("--check-48h-outside", action="store_true", help="Run with the test clock after December 20, 2026")
    suite = Suite(parser.parse_args())
    suite.login_all()
    suite.init_data()
    try:
        if suite.args.check_48h_outside:
            check_notice_outside_coverage(suite)
        else:
            check(suite)
    finally:
        suite.cleanup()


if __name__ == "__main__":
    main()
