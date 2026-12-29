"""Verify review deadlines and recovery using synthetic requests in the QA stack."""
import argparse
from datetime import datetime, timedelta
import os
import shlex
import subprocess
import time
from urllib.error import URLError

from api_p1 import Suite

compose = shlex.split(os.environ.get("QA_COMPOSE", "docker compose"))
suite = Suite(argparse.Namespace(base_url=os.environ.get("API_BASE_URL", "http://localhost:8080"),
                                 timeout=90, verbose=True, report=None, timers=False))


def sql(query):
    return subprocess.check_output(compose + [
        "exec", "-T", "postgres", "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
        "-U", "studenthub", "-d", "studenthub", "-c", query,
    ], text=True).strip()


def eventually(check, message):
    deadline = time.monotonic() + suite.args.timeout
    while time.monotonic() < deadline:
        try:
            if result := check():
                return result
        except (URLError, TimeoutError):
            pass
        time.sleep(.25)
    raise AssertionError(message)


def start_review():
    rid = int(suite.create()["id"])
    # Install fixture deadlines before publishing to Camunda.
    sql(f"insert into pdt_sla_dispatch(request_id,published) values ({rid},true) on conflict do nothing")
    suite.confirm(rid)
    return rid


def assert_expired(rid):
    response = suite.reject("POST", f"/api/requests/{rid}/review", {"approved": True},
                            role="pdt", statuses=(409,))
    assert "quá hạn xét duyệt" in response["message"]
    eventually(lambda: sql(f"select status from booking_requests where id={rid}") == "REVIEW_EXPIRED",
               "Deadline was not persisted")
    row = suite.detail(rid)
    assert row["status"] == "REVIEW_EXPIRED" and not row["reviewAllowed"]
    assert any(a["level"] == 1 and a["approved"] for a in row["approvals"])
    assert not any(a["level"] == 2 for a in row["approvals"])
    assert sum(event["action"] == "REVIEW_EXPIRED" for event in row["history"]) == 1
    assert not suite.active_calendar(rid)
    assert not suite.call("GET", f"/api/handovers?requestId={rid}", role="pdt")
    assert not suite.outbox(rid, "pdt")
    assert sum("Quá hạn xét duyệt" in mail["subject"] for mail in suite.outbox(rid, "student")) == 1
    pdt = suite.call("GET", "/api/notifications", role="pdt")
    assert sum(n["requestId"] == rid and "đã quá hạn xét duyệt" in n["message"] for n in pdt) == 1
    return row


def main(restart_camunda):
    suite.login_all()
    suite.init_data()
    try:
        rid = start_review()
        original = suite.detail(rid)
        assert original["pdtRemindAt"] and original["pdtOverdueAt"]
        sql(f"""update booking_requests set pdt_remind_at=now()+interval '3 seconds',
              pdt_overdue_at=now()+interval '25 seconds' where id={rid};
              update pdt_sla_dispatch set published=false where request_id={rid}""")
        eventually(lambda: suite.detail(rid).get("pdtRemindedAt"), "Camunda did not send the reminder")
        if restart_camunda:
            subprocess.run(compose + ["restart", "camunda"], check=True, stdout=subprocess.DEVNULL)
        eventually(lambda: suite.detail(rid)["status"] == "REVIEW_EXPIRED", "Review deadline was missed")
        result = assert_expired(rid)
        assert sum(event["action"] == "PDT_REMINDER" for event in result["history"]) == 1

        legacy = start_review()
        # A 02D-era dispatch can be published and finished, with only a warning on record.
        sql(f"""update booking_requests set pdt_remind_at=now()-interval '4 hours',
            pdt_overdue_at=now()-interval '1 hour', pdt_warned_at=now()-interval '1 hour' where id={legacy}""")
        assert_expired(legacy)

        time.sleep(3)
        assert_expired(rid)
        assert_expired(legacy)
        print("PASS Camunda reminder, durable hard deadline, restart and historical reconciliation")
    finally:
        suite.cleanup()


def decision_before_deadline():
    suite.login_all()
    suite.init_data()
    policy = suite.call("GET", "/api/time-policy")
    assert policy["reviewAllowedNow"], "Run this case in PĐT office hours on QA"
    rid = start_review()
    broker_stopped = False
    try:
        subprocess.run(compose + ["stop", "-t", "1", "camunda"], check=True)
        broker_stopped = True
        now = datetime.fromisoformat(suite.call("GET", "/api/time-policy")["serverTime"])
        deadline = (now + timedelta(seconds=8)).isoformat()
        sql(f"update booking_requests set pdt_overdue_at='{deadline}' where id={rid}")
        result = suite.call("POST", f"/api/requests/{rid}/review", {"approved": True}, role="pdt")
        assert result["decisionPending"]
        time.sleep(10)
        assert sql(f"""select (a.created_at < b.pdt_overdue_at and b.status='PENDING_REVIEW')::text
                       from booking_requests b join booking_approvals a on a.request_id=b.id
                       where b.id={rid} and a.level=2""") == "true"
        subprocess.run(compose + ["start", "camunda"], check=True)
        broker_stopped = False
        suite.wait_status(rid, "APPROVED")
        assert len(suite.active_calendar(rid)) == 1
        assert not any(event["action"] == "REVIEW_EXPIRED" for event in suite.detail(rid)["history"])
        print("PASS an approval written before the deadline survived broker outage and late reconciliation")
    finally:
        if broker_stopped:
            subprocess.run(compose + ["start", "camunda"], check=True)
        suite.cleanup()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    scenario = parser.add_mutually_exclusive_group()
    scenario.add_argument("--restart-camunda", action="store_true")
    scenario.add_argument("--decision-before-deadline", action="store_true")
    args = parser.parse_args()
    if args.decision_before_deadline:
        decision_before_deadline()
    else:
        main(args.restart_camunda)
