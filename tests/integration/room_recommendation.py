"""Black-box room recommendations on the isolated demo with the 2C fixture."""
import argparse
from datetime import datetime, timedelta
from urllib.parse import urlencode

from api_p1 import Suite, VN

PREFIX = "ZZ-2C-"


def run(suite):
    suite.login_all()
    calendar = suite.call("GET", "/api/calendar")
    start = max(datetime.fromisoformat(row["startAt"]).astimezone(VN)
                for row in calendar if row["title"] == "Kiểm thử 2C · ZZ-2C-BUSY")
    params = dict(startAt=start.isoformat(), endAt=(start + timedelta(hours=1)).isoformat(),
                  attendees=30, bookingMode="SINGLE_DAY")

    def lookup(recommend=True, **patch):
        query = dict(params, **patch)
        if recommend:
            query["recommend"] = "true"
        return suite.call("GET", "/api/rooms?" + urlencode(query))

    def expect(rows, suggested):
        assert all(row["available"] and isinstance(row["recommended"], bool) for row in rows)
        recommended = [row["name"] for row in rows if row["recommended"]]
        assert recommended == [PREFIX + name for name in suggested], recommended
        assert [row["name"] for row in rows[:len(suggested)]] == recommended

    baseline = lookup()
    expect(baseline, ["35A", "35B", "35C", "35D", "35E"])
    assert [row["name"][len(PREFIX):] for row in baseline if row["name"].startswith(PREFIX)] == [
        "35A", "35B", "35C", "35D", "35E", "75", "60", "310A", "310B", "45", "80",
    ], baseline
    raw = lookup(False)
    assert {row["id"] for row in baseline} == {row["id"] for row in raw if row["available"]}
    assert all("recommended" not in row for row in raw)
    unavailable = {row["name"] for row in raw if not row["available"]}
    assert {PREFIX + x for x in ["SMALL", "BUSY", "LOCKED", "MAINTENANCE"]} <= unavailable
    # Standard bookings cannot see academic-only rooms, even without ranking.
    hidden = {PREFIX + "NO-LOAN", PREFIX + "UNLISTED"}
    for rows in (raw, baseline, lookup(False, representativeType="CLUB")):
        assert hidden.isdisjoint(row["name"] for row in rows)
    research = lookup(False, representativeType="OTHER")
    assert all(row["name"] != PREFIX + "UNLISTED" for row in research)
    academic = next((row for row in research if row["name"] == PREFIX + "NO-LOAN"), None)
    assert academic and academic["roomScope"] == "ACADEMIC_ONLY"
    assert academic["available"] and not academic["loanAuthorized"]
    suite.reject("GET", "/api/rooms?" + urlencode(dict(params, representativeType="OTHER")),
                 role="member", statuses=(403,))
    print("PASS tied minimum, lower floors first, building/room tie-breakers, unknown floors and room scope")

    expect(lookup(attendees=36), ["45"])
    expect(lookup(startAt=(start + timedelta(hours=1, minutes=14)).isoformat(),
                  endAt=(start + timedelta(hours=2)).isoformat()), ["35A", "35B", "35C", "35D", "35E"])
    expect(lookup(startAt=(start + timedelta(hours=1, minutes=15)).isoformat(),
                  endAt=(start + timedelta(hours=2)).isoformat()), ["BUSY"])
    print("PASS unique minimum after changing attendance or time, including exact 15-minute boundary")

    same = lookup(attendees=301)
    expect(same, ["310A", "310B"])
    assert len(same) == 2
    assert lookup(attendees=5000) == []
    print("PASS all eligible rooms tied and empty result")

    for mode in ["CONSECUTIVE_DAYS", "DAILY_WINDOW"]:
        rows = lookup(bookingMode=mode, endAt=(start + timedelta(days=1, hours=1)).isoformat())
        expect(rows, ["35B", "35C", "35D", "35E"])
        assert PREFIX + "35A" not in [row["name"] for row in rows]
    suite.reject("GET", "/api/rooms?recommend=true", statuses=(400,))
    print("PASS both multi-day modes exclude a conflict on the last session")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://localhost:28081")
    run(Suite(parser.parse_args()))
