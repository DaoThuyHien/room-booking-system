"""Acceptance against a dedicated real-clock QA project with a local SMTP sink and PT18S timers."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from email import policy
from email.parser import BytesParser
import json
from pathlib import Path
import subprocess
import time
from urllib.error import URLError
from urllib.request import urlopen

from api_p1 import ApiError, Suite


def eventually(check, description, seconds=90):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        value = check()
        if value:
            return value
        time.sleep(.25)
    raise AssertionError(description)


def run(args):
    compose = ["docker", "compose", "-f", args.compose_file]
    config = json.loads(subprocess.check_output(compose + ["config", "--format", "json"]))
    settings = config["services"]["backend"]["environment"]
    assert config["name"] == "studenthub-02a-acceptance"
    assert settings["EMAIL_MODE"] == "SMTP" and settings["SMTP_HOST"] == "sink"
    assert settings["CONFIRMATION_DURATION"] == "PT18S"
    port = subprocess.check_output(compose + ["port", "backend", "8080"], text=True).strip()
    assert port.startswith("127.0.0.1:")
    args.base_url = "http://" + port
    capture = Path(args.capture)
    assert capture.is_dir()
    psql = compose + ["exec", "-T", "postgres", "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
                      "-U", "studenthub", "-d", "studenthub"]

    def sql(statement):
        return subprocess.check_output(psql + ["-c", statement], text=True).strip()

    def wait_sql(statement, expected):
        eventually(lambda: sql(statement) == expected, "Database state did not converge")

    def service(*command):
        subprocess.run(compose + list(command), check=True)

    def captured(subject):
        result = []
        for path in capture.glob("*.eml"):
            message = BytesParser(policy=policy.default).parsebytes(path.read_bytes())
            if str(message["Subject"]) == subject:
                result.append(message)
        return result

    s = Suite(args)
    s.login_all()
    s.init_data()
    assert sql("select count(*) from academic_students where not is_demo") == "0"
    assert sql("select count(*) from users where notification_email='shared@example.invalid'") == "5"

    def booking(club=False):
        form = s.form()
        if club:
            form["representative"] = dict(type="CLUB", clubId=900001,
                signerEmail=s.users["club"]["email"], signerName=s.users["club"]["fullName"])
        return s.create(form)

    def send(row, role, token, approved=True):
        return s.call("POST", f"/api/requests/{row['id']}/confirm",
                      dict(token=token, approved=approved, reason="Kiểm thử quyết định cấp 1"), role=role)

    def assert_subject(row, role_label, event, *, shared=True):
        subject = f"[StudentHub Demo][{role_label}] {event} · {row['code']}"
        messages = eventually(lambda: captured(subject), f"Missing SMTP event: {event}")
        assert len(messages) == 1
        if shared:
            assert str(messages[0]["To"]) == "shared@example.invalid"
        return messages[0].get_body(preferencelist=("plain",)).get_content()

    # Both recipients use the same inbox. Each message must keep its business role.
    accepted = booking()
    rid = accepted["id"]
    token = s.confirmation(rid)["confirmationToken"]
    sent = assert_subject(accepted, "CVHT", "Yêu cầu xác nhận đăng ký mượn phòng")
    assert token in sent and f"/confirm/{rid}" in sent and accepted["code"] in sent
    sent_history = sql(f"select md5(row_to_json(e)::text) from email_outbox e "
                       f"where delivery_key='confirmation:{rid}:0' and status='SENT'")
    assert sent_history
    club = booking(club=True)
    club_token = s.confirmation(club["id"], "club")["confirmationToken"]
    assert club_token in assert_subject(club, "CHỦ NHIỆM CLB", "Yêu cầu xác nhận đăng ký mượn phòng")
    s.confirm(club["id"], role="club", token=club_token)
    s.reject("POST", f"/api/requests/{club['id']}/confirm", dict(token=club_token, approved=True),
             role="club", statuses=(409,))
    assert club_token not in assert_subject(club, "SINH VIÊN", "Đã xác nhận cấp 1")

    reminder = s.confirmation(rid, exclude=token)
    active = reminder["confirmationToken"]
    assert active in assert_subject(accepted, "CVHT", "Nhắc xác nhận đăng ký mượn phòng lần 1")
    s.reject("POST", f"/api/requests/{rid}/confirm", dict(token=token, approved=True),
             role="advisor", statuses=(409,))
    s.reject("POST", f"/api/requests/{rid}/confirm", dict(token=active, approved=True),
             role="club", statuses=(403,))

    # Stage an unclaimed historical reminder. Leave its delivery time in the future
    # so this exercise checks the transaction that records the human decision.
    queued = sql(f"""insert into email_outbox(request_id,recipient_user_id,to_email,subject,body,
        confirmation_token,expires_at,delivery_key,smtp_requested,status,attempts,smtp_next_attempt_at)
        select request_id,recipient_user_id,to_email,subject,body,confirmation_token,expires_at,
            'qa-queued-'||id,true,'PENDING',0,now()+interval '1 hour'
        from email_outbox where id={int(reminder['id'])} returning id""")
    service("stop", "-t", "0", "camunda")
    try:
        def submit():
            try:
                return send(accepted, "advisor", active)
            except ApiError as error:
                assert error.status == 409
                return None
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: submit(), range(2)))
        saved, = [r for r in results if r]
        assert saved["decisionPending"]
        assert sql(f"select count(*) from booking_approvals where request_id={rid} and level=1") == "1"
        assert sql(f"select count(*) from confirmation_tokens where request_id={rid} and not revoked and used_at is null") == "0"
        assert sql(f"select status from email_outbox where id={int(queued)}") == "BLOCKED"
        assert sql(f"select count(*) from workflow_commands where request_id={rid} and processed_at is null") == "1"
        service("stop", "-t", "1", "backend")
    finally:
        service("start", "camunda")

    def backend_ready():
        try:
            with urlopen(args.base_url + "/actuator/health", timeout=2) as response:
                return json.load(response)["status"] == "UP"
        except (URLError, OSError):
            return False

    # Hold this command in Postgres through an actual restart. The broker timer is
    # due before the publisher can deliver the command. Its worker must honor the
    # already committed decision, without issuing another link or recording expiry.
    with subprocess.Popen(psql, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as lock:
        try:
            lock.stdin.write(f"begin; select id from workflow_commands where request_id={rid} for update;\n")
            lock.stdin.flush()
            assert lock.stdout.readline().strip().isdigit()
            service("start", "backend")
            eventually(backend_ready, "Backend not ready after restart", args.timeout)
            s.wait_status(rid, "PENDING_REVIEW", timeout=args.timeout)
        finally:
            lock.stdin.write("rollback;\n\\q\n")
            lock.stdin.flush()
    assert sql(f"select count(*) from confirmation_tokens where request_id={rid}") == "2"
    assert sql(f"select md5(row_to_json(e)::text) from email_outbox e where delivery_key='confirmation:{rid}:0'") == sent_history
    print("PASS decision persisted through two restarts, timer and command race, duplicate submit, queued reminder and immutable sent history", flush=True)

    assert active not in assert_subject(accepted, "SINH VIÊN", "Đã xác nhận cấp 1")
    wait_sql(f"select count(*) from notifications n join users u on u.id=n.user_id where n.request_id={rid} and u.role='PDT'", "1")
    assert sql(f"select count(*) from email_outbox e join users u on u.id=e.recipient_user_id where e.request_id={rid} and u.role='PDT'") == "0"
    # A normal unattended request runs with the broker available throughout.
    control = booking()
    s.wait_status(control["id"], "EXPIRED")
    for i in (1, 2):
        assert_subject(control, "CVHT", f"Nhắc xác nhận đăng ký mượn phòng lần {i}")
    assert_subject(control, "SINH VIÊN", "Quá hạn xác nhận")
    print("PASS two independent requests, normal unanswered timers and three separate role labels in a shared mailbox", flush=True)

    for role in ("PDT", "LECTURE_STAFF", "ADVISOR", "CLUB_MANAGER"):
        audit_id = sql(f"""insert into email_outbox(request_id,recipient_user_id,to_email,subject,body,
            delivery_key,smtp_requested,status,attempts) select {rid},u.id,u.notification_email,
            'QA historical {role} {rid}','QA','qa-legacy-{role}-{rid}',true,'PENDING',0
            from users u where u.role='{role}' and u.notification_email='shared@example.invalid' returning id""")
        wait_sql(f"select status from email_outbox where id={int(audit_id)}", "BLOCKED")
        assert sql(f"select last_error is not null from email_outbox where id={int(audit_id)}") == "t"
        assert not captured(f"QA historical {role} {rid}")
    print("PASS legacy queued progress mail for operational roles blocked before local SMTP", flush=True)

    # The local sink remembers its first temporary rejection per address.
    service("restart", "sink")
    advisor = int(s.users["advisor"]["id"])
    try:
        for address, status, attempts in [("unlisted", "BLOCKED", 1), ("permanent-advisor", "FAILED", 1),
                                           ("temporary-advisor", "SENT", 2)]:
            sql(f"update users set notification_email='{address}@example.invalid' where id={advisor}")
            record = booking()
            row_id = record["id"]
            wait_sql(f"select status||':'||attempts from email_outbox where delivery_key='confirmation:{row_id}:0'", f"{status}:{attempts}")
            initial_token = s.confirmation(row_id)["confirmationToken"]
            if status == "SENT":
                assert_subject(record, "CVHT", "Yêu cầu xác nhận đăng ký mượn phòng", shared=False)
            else:
                assert not captured(f"[StudentHub Demo][CVHT] Yêu cầu xác nhận đăng ký mượn phòng · {record['code']}")
            s.confirm(row_id, token=initial_token, approved=False, reason="Yêu cầu cần cập nhật")
            assert_subject(record, "SINH VIÊN", "Kết quả xét duyệt yêu cầu mượn phòng")
            assert sql(f"select count(*) from notifications n join users u on u.id=n.user_id where request_id={row_id} and role='PDT'") == "0"
        revised = s.call("PATCH", f"/api/requests/{row_id}", s.form())
        fresh = s.confirmation(revised["id"])["confirmationToken"]
        assert fresh != initial_token and revised["id"] != row_id
        s.confirm(revised["id"], token=fresh)
        print("PASS SMTP failure isolation, recipient allowlist, single delivered retry, rejection, new revision requires a new decision", flush=True)
    finally:
        sql(f"update users set notification_email='shared@example.invalid' where id={advisor}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compose-file", required=True)
    parser.add_argument("--capture", required=True)
    parser.add_argument("--timeout", type=int, default=120)
    run(parser.parse_args())
