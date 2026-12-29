"""Focused V28 integration against a dedicated OUTBOX QA stack with a file clock."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import subprocess
import time
from uuid import uuid4

from api_p1 import EMAILS, PASSWORD, Suite, VN
from p4_workflow import PNG

CHECK = dict(identityVerified=True, roomSafe=True, equipmentReady=True, equipment=[])
STAFF = "staff.demo@example.invalid"


def verify(args):
    compose = [str(args.compose_wrapper)]
    config = json.loads(subprocess.check_output(compose + ["config", "--format", "json"]))
    assert config["name"] == "studenthub-p234-qa"
    assert config["services"]["backend"]["environment"]["EMAIL_MODE"] == "OUTBOX"
    suite = Suite(args)

    def sql(query):
        return subprocess.check_output(compose + ["exec", "-T", "postgres", "psql", "-XqAt",
            "-v", "ON_ERROR_STOP=1", "-U", "studenthub", "-d", "studenthub_p3a_qa", "-c", query], text=True).strip()

    def at(text):
        return datetime.fromisoformat(text).replace(tzinfo=VN)

    def clock(text):
        value = at(text).astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
        temp = args.clock_file.with_suffix(".next")
        temp.write_text(value,encoding="utf-8")
        temp.replace(args.clock_file)
        for role, email in {"student": EMAILS["student"], "advisor": EMAILS["advisor"], "pdt": EMAILS["pdt"], "staff": STAFF}.items():
            data = suite.call("POST", "/api/auth/login", {"email": email, "password": PASSWORD}, role=None)
            suite.tokens[role] = data["token"]
            suite.users[role] = data["user"]

    def action(path, kind, role="staff", expected=None, **data):
        data.setdefault("operationId", str(uuid4()))
        return suite.call("POST",path+"/actions",dict(type=kind,**data),role=role,expected=expected)

    def wait(call, predicate=bool):
        limit = time.monotonic() + args.timeout
        while time.monotonic() < limit:
            value = call()
            if predicate(value):
                return value
            time.sleep(.4)
        raise AssertionError(f"State did not converge: {value}")

    def room():
        key = uuid4().hex[:10]
        label = "QA-V28-" + key
        return int(sql(f"insert into rooms(id,name,building,capacity) values ({100000 + int(key,16)},'{label}','QA',90) returning id"))

    def book(start, end, selected_room=None, mode="SINGLE_DAY"):
        selected_room = selected_room or room()
        form = dict(roomId=selected_room, attendees=10, startAt=start.isoformat(), endAt=end.isoformat(),
            purpose="Kiểm thử mốc bàn giao và trả phòng V28", idempotencyKey=str(uuid4()),
            bookingMode=mode, representative=dict(type="CLASS"), acceptReviewRisk=True)
        req = suite.create(form)
        suite.confirm(req["id"])
        suite.approve(req["id"])
        rows = wait(lambda: suite.call("GET",f"/api/handovers?requestId={req['id']}",role="staff"))
        return dict(room=selected_room, request=req["id"], session=rows[0]["sessionId"])

    def handover(item):
        return f"/api/handovers/{item['session']}"

    def receive(item, check=CHECK, expected=None):
        return action(handover(item),"RECEIVE",roomId=item["room"],recipientCode="SV-DEMO-01",inspection=check,expected=expected)

    def use(item):
        return handover(item)+"/use/"+str(item["session"])

    def returned(item, role="staff"):
        return suite.call("GET",f"/api/returns/{item['session']}",role=role)

    def queue(item, path):
        rows = suite.call("GET",path,role="staff")
        return any(row.get("useSessionId") == item["session"] or
                   (row.get("useSessionId") is None and row["sessionId"] == item["session"]) for row in rows)

    def reminders(item):
        return int(sql(f"select count(*) from email_outbox where delivery_key='p3:return-reminder:{item['session']}'"))

    def inspection(kind="GOOD", condition=None):
        return dict(roomConditionKind=kind, roomCondition=condition,
                    evidenceChecked=True, roomSafe=True, equipment=[])

    assert sql("select max(version::int) from flyway_schema_history where success") == "28"
    clock("2026-12-03T09:00:00")
    start = at("2026-12-07T07:00:00")
    short = {n: book(start,start+timedelta(minutes=n)) for n in [15,20,30,60]}
    on_time, late, near, missing, extended = [book(start,start+timedelta(hours=1)) for _ in range(5)]
    upcoming = book(at("2026-12-07T08:15:00"),at("2026-12-07T09:00:00"),missing["room"])
    consecutive = book(start,at("2026-12-08T08:00:00"),mode="CONSECUTIVE_DAYS")
    reanchor = book(start,at("2026-12-08T08:00:00"),mode="CONSECUTIVE_DAYS")
    daily_window = book(start,at("2026-12-08T07:15:00"),mode="DAILY_WINDOW")
    replacement = book(start,start+timedelta(hours=1))
    destination = room()
    sql(f"update booking_handovers set deadline_at='{(start+timedelta(minutes=30)).isoformat()}' "
        f"where session_id={short[15]['session']}")
    for length,item in short.items():
        item_deadline = suite.call("GET",handover(item),role="staff")
        assert datetime.fromisoformat(item_deadline["deadlineAt"].replace("Z","+00:00")) == start+timedelta(minutes=min(length,30))
        assert datetime.fromisoformat(item_deadline["opensAt"].replace("Z","+00:00")) == start-timedelta(minutes=30)

    clock("2026-12-07T07:00:00")
    assert queue(on_time,"/api/handovers?date=2026-12-07")
    for key in ("identityVerified","roomSafe","equipmentReady"):
        invalid = dict(CHECK)
        invalid.pop(key)
        assert receive(on_time,invalid,400)["code"] == "INSPECTION_REQUIRED"
    for item in (on_time,late,near,missing,extended,consecutive):
        assert receive(item)["status"] == "IN_USE"
    assert receive(replacement)["status"] == "IN_USE"
    assert action(use(replacement),"REPORT",role="student",note="Thiết bị có sự cố")["outcome"] == "REPORTED"
    incident = suite.call("GET",handover(replacement)+"/use",role="staff")[0]["incidents"][-1]["id"]

    def move(kind, role="staff", expected=None, **fields):
        return action(use(replacement),kind,role=role,expected=expected,
                      incidentId=incident,note="Đã kiểm tra thiết bị thực tế",**fields)

    assert move("STOP_UNSAFE",equipmentCondition="Thiết bị không an toàn")["outcome"] == "STOPPED"
    assert move("LOCK",role="pdt")["outcome"] == "LOCKED"
    alternatives = suite.call("GET",use(replacement)+f"/replacement-rooms?incidentId={incident}",role="staff")
    assert destination in {row["id"] for row in alternatives}
    assert move("PROPOSE",roomId=destination)["outcome"] == "PROPOSED"
    assert move("ACCEPT",roomId=destination)["outcome"] == "AWAITING_HANDOVER"
    assert action(use(replacement),"HANDOVER_REPLACEMENT",incidentId=incident,roomId=destination,
                  inspection=dict(CHECK,roomSafe=False),expected=400)["code"] == "INSPECTION_REQUIRED"
    assert action(use(replacement),"HANDOVER_REPLACEMENT",incidentId=incident,roomId=destination,
                  inspection=CHECK)["outcome"] == "RELOCATED"
    print("PASS replacement handover uses three required checks and no notes",flush=True)
    assert not queue(on_time,"/api/handovers?date=2026-12-07")
    assert queue(on_time,"/api/handovers?usage=true")
    for moment,length in [("07:15:00",15),("07:20:00",20),("07:30:00",30),("07:30:01",60)]:
        clock("2026-12-07T"+moment)
        item = short[length]
        receive(item,expected=409)
        wait(lambda: suite.call("GET",handover(item),role="staff"),lambda row: row["status"]=="OVERDUE")
        assert not suite.active_calendar(item["request"])
        assert not suite.call("GET",handover(item)+"/use",role="staff")
    for item in (reanchor,daily_window):
        anchors = suite.call("GET",f"/api/handovers?requestId={item['request']}",role="staff")
        assert sorted(row["status"] for row in anchors) == ["OVERDUE","PENDING"]
        assert len(suite.active_calendar(item["request"])) == 1
    print("PASS P2 checklist, deadlines 15/20/30/60, legacy cap, deadline API, P3 exclusion and all booking modes",flush=True)

    clock("2026-12-07T07:50:00")
    assert action(use(extended),"EXTEND",role="student",endAt="2026-12-07T08:10:00+07:00")["outcome"]=="ACCEPTED"
    dates = suite.call("GET",handover(extended)+"/use")[0]
    assert dates["returnDeadlineAt"].startswith("2026-12-07T01:10")
    assert dates["evidenceDeadlineAt"].startswith("2026-12-07T01:25")
    clock("2026-12-07T07:55:00")
    action(use(consecutive),"RETURN",role="student",expected=409,photos=[PNG])
    action(use(on_time),"RETURN",role="student",expected=400,photos=["invalid"])
    action(use(on_time),"RETURN",role="student",photos=[PNG])
    assert returned(on_time)["returnOutcome"]=="ON_TIME"
    assert not queue(on_time,"/api/handovers?usage=true")
    assert queue(on_time,"/api/returns")
    bad = action(f"/api/returns/{on_time['session']}","INSPECT",expected=400,**inspection("OTHER"," "))
    assert bad["code"]=="RETURN_INSPECTION"
    assert action(f"/api/returns/{on_time['session']}","INSPECT",**inspection())["roomCondition"]=="Tốt"
    action(f"/api/returns/{on_time['session']}","CONFIRM")
    wait(lambda: returned(on_time),lambda row: row["status"]=="COMPLETED")
    assert not queue(on_time,"/api/handovers?usage=true&useStatus=COMPLETED")
    print("PASS P2 to P3 to P4, photo validation, on time and P4 Good/Other validation",flush=True)

    clock("2026-12-07T08:00:00")
    for item in (late,near,missing):
        wait(lambda: reminders(item),lambda count: count==1)
        assert sql(f"""select count(*) from email_outbox e join users u on u.id=e.recipient_user_id
            join booking_requests b on b.id=e.request_id
            where e.delivery_key='p3:return-reminder:{item['session']}' and u.id=b.student_id
              and e.subject='[StudentHub Demo][Sinh viên] Nhắc nhở trả phòng – '||b.code
              and e.body like '%08:15 07/12/2026%'""") == "1"
        rows=suite.call("GET",handover(item)+"/use")
        assert rows[0]["returnOverdue"]
        assert queue(item,"/api/handovers?usage=true&useStatus=RETURN_OVERDUE")
    assert reminders(extended)==0 and reminders(on_time)==0 and reminders(consecutive)==0
    assert action(use(late),"EXTEND",role="student",endAt="2026-12-07T08:30:00+07:00")["outcome"]=="REJECTED"
    clock("2026-12-07T08:10:00")
    operation = str(uuid4())
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: action(use(late),"RETURN",role="student",photos=[PNG],operationId=operation),range(2)))
    assert results[0] == results[1] and returned(late)["lateSeconds"] == 600
    assert not queue(late,"/api/handovers?usage=true")
    wait(lambda: reminders(extended),lambda count: count==1)
    clock("2026-12-07T08:14:59")
    action(use(near),"RETURN",role="student",photos=[PNG])
    assert returned(near)["lateSeconds"] == 899

    if args.restart:
        subprocess.run(compose+["stop","-t","1","camunda"],check=True)
    try:
        clock("2026-12-07T08:15:00")
        action(use(missing),"RETURN",role="student",expected=409,photos=[PNG])
        wait(lambda: suite.call("GET",handover(missing)+"/use")[0],lambda row: row.get("returnEvidenceMissingAt"))
        assert returned(missing)["returnOutcome"]=="NO_EVIDENCE"
        assert returned(missing)["submittedAt"] is None
        assert not returned(missing)["photos"]
        assert not queue(missing,"/api/handovers?usage=true")
        assert queue(missing,"/api/returns")
        assert reminders(missing)==1 and reminders(late)==1
        assert sql(f"select status from email_outbox where delivery_key='p3:return-reminder:{missing['session']}'")=="BLOCKED"
        assert not suite.call("GET",f"/api/returns/{missing['session']}",role="student")["checkedAt"]
        assert sql(f"select count(*) from notifications where request_id={missing['request']} and created_at>=timestamptz '2026-12-07 08:15+07'")=="0"
        receive(upcoming,expected=409)
        action(handover(upcoming),"CHECK_PRIOR",note="Đã đối chiếu và kiểm tra ca trước tại phòng.")
        assert receive(upcoming)["status"]=="IN_USE"
        assert not returned(near)["checkedAt"]
    finally:
        if args.restart:
            subprocess.run(compose+["start","camunda"],check=True)
    wait(lambda: sql(f"""select count(*) from room_use_events where session_id={missing['session']}
        and kind='RETURN_EVIDENCE_EXPIRED' and handled_at is not null"""),lambda count: count=="1")
    action(f"/api/returns/{late['session']}","INSPECT",**inspection("OTHER","Đã ghi nhận mô tả thực tế."))
    action(f"/api/returns/{late['session']}","CONFIRM")
    wait(lambda: returned(late),lambda row: row["status"]=="COMPLETED")
    assert returned(late)["returnOutcome"]=="LATE" and returned(late)["lateSeconds"]==600
    print("PASS late −1 second boundary, duplicate return, no-evidence +15, no extra notice, prior-room check and latency preserved",flush=True)

    clock("2026-12-07T19:00:00")
    action(handover(consecutive),"DAILY_CLOSE",sessionId=consecutive["session"],note="Đã kiểm tra khi đóng phòng.")
    clock("2026-12-08T07:00:00")
    assert queue(consecutive,"/api/handovers?date=2026-12-08")
    slots = suite.call("GET",handover(consecutive),role="staff")["slots"]
    action(handover(consecutive),"DAILY_OPEN",sessionId=slots[1]["sessionId"],inspection=CHECK)
    assert not queue(consecutive,"/api/handovers?date=2026-12-08")
    assert suite.call("GET",handover(consecutive)+"/use")[1]["status"]=="IN_USE"
    assert reminders(consecutive)==0
    print("PASS consecutive-day opening without notes and intermediate-day exemption",flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compose-wrapper",type=Path,required=True)
    parser.add_argument("--clock-file",type=Path,required=True)
    parser.add_argument("--base-url",default="http://localhost:18883")
    parser.add_argument("--timeout",type=int,default=35)
    parser.add_argument("--restart",action="store_true")
    verify(parser.parse_args())
