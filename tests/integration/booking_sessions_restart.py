"""Exercise durable daily sessions on a dedicated P1 fixture stack during PĐT office hours."""
import argparse
import json
import subprocess
import time
import urllib.error
import urllib.request

from api_p1 import Suite


def wait_for_health(base):
    deadline = time.monotonic() + 150
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(base.rstrip("/") + "/actuator/health", timeout=5) as response:
                if json.load(response)["status"] == "UP":
                    return
        except (OSError, urllib.error.URLError):
            pass
        time.sleep(2)
    raise AssertionError("Backend/Camunda did not recover after restart")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", required=True, help="Backend URL of the fixture stack")
    parser.add_argument("--compose-file", required=True, help="Compose file of the same fixture stack")
    parser.add_argument("--timeout", type=int, default=60)
    args = parser.parse_args()
    suite = Suite(args)
    suite.login_all()
    suite.init_data()
    assert suite.call("GET", "/api/time-policy")["reviewAllowedNow"], "Run during PĐT office hours"
    snapshots = []
    try:
        for mode in ("DAILY_WINDOW", "CONSECUTIVE_DAYS"):
            rid = suite.create(suite.multi_form(mode))["id"]
            suite.confirm(rid)
            if mode == "CONSECUTIVE_DAYS":
                suite.approve(rid)
            detail = suite.detail(rid)
            snapshots.append({key: detail[key] for key in (
                "id", "sessions", "status", "bookingMode", "processInstanceKey",
                "pdtRemindAt", "pdtOverdueAt", "approvals")})
        subprocess.run(["docker", "compose", "-f", args.compose_file, "restart",
                        "postgres", "camunda", "backend"], check=True)
        wait_for_health(args.base_url)
        for snapshot in snapshots:
            rid = snapshot["id"]
            detail = suite.detail(rid)
            assert all(detail[k] == v for k, v in snapshot.items()), f"Changed plan or workflow for {rid}"
            if detail["status"] == "PENDING_REVIEW":
                assert not suite.active_calendar(rid)
                suite.approve(rid)
            assert len(suite.active_calendar(rid)) == len(snapshot["sessions"]) == 3
    finally:
        suite.cleanup()
    print("PASS restart: persisted sessions, decisions, workflow IDs, SLA and complete approved calendars")


if __name__ == "__main__":
    main()
