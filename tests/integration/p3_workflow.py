"""P3 acceptance against a dedicated synthetic PostgreSQL/Camunda project."""
import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
import json
import subprocess
import time
from uuid import uuid4

from api_p1 import PASSWORD, Suite, VN

PHOTO = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jrX0AAAAASUVORK5CYII="
INSPECTION = dict(identityVerified=True, roomEmpty=True, roomSafe=True, equipmentReady=True,
                  roomCondition="Phòng trống, an toàn",
                  equipment=[dict(name="Máy chiếu", quantity=1, condition="Tốt")])

def run(args):
    compose = [args.qa_compose]
    config = json.loads(subprocess.check_output(compose + ["config", "--format", "json"], text=True))
    assert config["name"] == "studenthub-p3-qa"
    assert config["services"]["backend"]["environment"]["EMAIL_MODE"] == "OUTBOX"

    def sql(query):
        return subprocess.check_output(compose + ["exec", "-T", "postgres", "psql", "-XqAt",
            "-v", "ON_ERROR_STOP=1", "-U", "studenthub", "-d", "studenthub", "-c", query], text=True).strip()

    assert sql("select count(*) from flyway_schema_history where success") == "19"
    assert sql("select count(*) from rooms where catalog_source='CSV'") == "0"

    suite = Suite(args)
    suite.login_all()
    suite.init_data()
    staff = suite.call("POST", "/api/auth/login",
        dict(email="staff.demo@example.invalid", password=PASSWORD), role=None)
    suite.tokens["staff"] = staff["token"]
    student = suite.users["student"]["id"]
    advisor = suite.users["advisor"]["id"]
    staff_id = staff["user"]["id"]
    org = suite.class_org["id"]

    def now():
        return datetime.fromisoformat(suite.call("GET", "/api/time-policy")["serverTime"]).astimezone(VN)

    def wait(fn, expect, timeout=None):
        deadline = time.monotonic() + (timeout or args.timeout)
        while time.monotonic() < deadline:
            result = fn()
            if expect(result):
                return result
            time.sleep(0.4)
        raise AssertionError(f"Condition was not met: {result!r}")

    def room(capacity):
        key=uuid4().hex[:10]
        room_id=100_000+int(key,16)
        return int(sql(f"""
            insert into rooms(id,name,building,capacity) values ({room_id},'Phòng QA {key}','QA',{capacity})
            returning id
        """))

    def booking(room_id, ranges, mode="SINGLE_DAY", attendees=20):
        key = str(uuid4())
        intervals = ",".join(f"('{start}'::timestamptz,'{end}'::timestamptz)" for start, end in ranges)
        return int(sql(f"""
            with b as (
                insert into booking_requests(code,student_id,organization_id,approver_id,room_id,purpose,
                   start_at,end_at,attendees,status,idempotency_key,payload_hash,booking_mode)
                values ('P3-QA-{key[:10]}',{student},{org},{advisor},{room_id},'Fixture tổng hợp P3',
                   '{ranges[0][0]}','{ranges[-1][1]}',{attendees},'APPROVED','{key}','qa','{mode}')
                returning id
            ), s as (
                insert into booking_sessions(request_id,start_at,end_at)
                select b.id,start_at,end_at from b cross join (values {intervals}) d(start_at,end_at)
                returning request_id,start_at,end_at
            ), calendars as (
                insert into room_calendar(room_id,request_id,kind,title,start_at,end_at,occupied_until)
                select {room_id},request_id,'BOOKING','Lịch QA',start_at,end_at,end_at+interval '15 minutes' from s
            )
            select id from b
        """))

    def handovers(request):
        return suite.call("GET", f"/api/handovers?requestId={request}", role="staff")

    def handover(request, index=0):
        return wait(lambda: handovers(request), lambda rows: len(rows)>index)[index]["sessionId"]

    def p2(id, type, **fields):
        return suite.call("POST", f"/api/handovers/{id}/actions",
            dict(type=type, operationId=str(uuid4()), **fields), role="staff")

    def use(handover_id, session_id=None, role="student"):
        return next((row for row in suite.call("GET",f"/api/handovers/{handover_id}/use",role=role)
            if row["sessionId"]==(session_id or handover_id)), None)

    def action(handover_id, kind, role="student", session_id=None, expect=None, **fields):
        fields.setdefault("operationId", str(uuid4()))
        return suite.call("POST", f"/api/handovers/{handover_id}/use/{session_id or handover_id}/actions",
            dict(type=kind, **fields),role=role,expected=expect)

    def receive(h, r):
        return p2(h,"RECEIVE",roomId=r,recipientCode="SV-DEMO-01",inspection=INSPECTION)

    def current(r, *, start=None, end=None, attendees=20):
        start = start or now() - timedelta(minutes=2)
        end = end or now() + timedelta(minutes=35)
        request = booking(r,[(start,end)],attendees=attendees)
        h = handover(request)
        return request,h

    def report(h):
        assert action(h,"REPORT",note="Kiểm tra tình trạng thiết bị")["outcome"]=="REPORTED"
        return use(h)["incidents"][-1]["id"]

    def op(h, incident, kind, role="staff", **fields):
        fields.setdefault("note","Kết quả kiểm tra thực tế")
        return action(h,kind,role,incidentId=incident,**fields)["outcome"]

    def stop_and_lock(h):
        i = report(h)
        assert op(h,i,"STOP_UNSAFE",equipmentCondition="Thiết bị không an toàn")=="STOPPED"
        assert use(h)["status"]=="SUSPENDED"
        assert op(h,i,"LOCK",role="pdt")=="LOCKED"
        return i

    def candidate_ids(h, i):
        return {r["id"] for r in suite.call("GET",
            f"/api/handovers/{h}/use/{h}/replacement-rooms?incidentId={i}",role="staff")}

    # P1 uses the real acknowledgement and approval path during QA office hours.
    assert suite.call("GET","/api/time-policy")["reviewAllowedNow"]
    req = suite.create()
    suite.confirm(req["id"])
    suite.approve(req["id"])
    h = handover(req["id"])
    assert use(h) is None and len(suite.active_calendar(req["id"]))==1
    suite.cancellation(req["id"])
    wait(lambda: handovers(req["id"])[0]["status"], lambda status: status=="WITHDRAWN")
    assert use(h) is None
    print("PASS real P1 approval creates P2 and withdrawal leaves P3 absent",flush=True)

    # Synthetic approved sessions exercise both live P2 timers and P3 initialization.
    r = room(500)
    t = now()
    req, h = current(r,start=t+timedelta(seconds=20),end=t+timedelta(minutes=30))
    assert receive(h,r)["status"]=="HANDED_OVER" and use(h) is None
    wait(lambda: use(h),bool)
    assert use(h)["status"]=="IN_USE"
    wait(lambda: sql(f"select process_key is not null from room_use_sessions where session_id={h}"),lambda v:v=="t")
    assert sql(f"select count(*) from room_use_sessions where session_id={h}")=="1"
    r2 = room(501)
    _, on_time = current(r2)
    assert receive(on_time,r2)["status"]=="IN_USE" and use(on_time)["status"]=="IN_USE"
    print("PASS P2 early timer and immediate receipt both start P3 once",flush=True)

    # An exact 15-minute break is allowed. A shorter break and >19:00 are denied.
    next_start = t+timedelta(hours=1,minutes=15)
    booking(r,[(next_start,next_start+timedelta(minutes=30))])
    end = t+timedelta(minutes=45)
    duplicate = str(uuid4())
    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes=list(pool.map(lambda _: action(h,"EXTEND",endAt=end.isoformat(),operationId=duplicate), range(2)))
    assert outcomes[0]==outcomes[1] and outcomes[0]["outcome"]=="ACCEPTED",outcomes
    assert len(use(h)["extensions"])==1
    assert action(h,"EXTEND",endAt=(next_start-timedelta(minutes=15)).isoformat())["outcome"]=="ACCEPTED"
    for bad in [next_start-timedelta(minutes=14), t.replace(hour=19,minute=1)]:
        assert action(h,"EXTEND",endAt=bad.isoformat())["outcome"]=="REJECTED"
    suite.reject("GET",f"/api/handovers/{h}/use",role="advisor",statuses=(403,))
    suite.reject("GET",f"/api/handovers/{h}/use",role="club",statuses=(403,))
    suite.reject("GET",f"/api/handovers/{h}/use",role="member",statuses=(403,))
    action(h,"EXTEND",role="staff",expect=403,endAt=(end+timedelta(minutes=5)).isoformat())
    assert sql(f"select (c.end_at>c.booking_end_at)::text from room_use_sessions p join room_calendar c on p.calendar_id=c.id where p.session_id={h}")=="true"
    sql(f"update rooms set status='LOCKED' where id={r2}")
    assert action(on_time,"EXTEND",endAt=(now()+timedelta(minutes=65)).isoformat())["outcome"]=="REJECTED"
    print("PASS extension replay, repeated requests, permissions, exact gap, closing time and locked room",flush=True)

    # Race P3 extension with a synthetic calendar move under the shared booking lock.
    a,b = room(505),room(506)
    t = now()
    _, active = current(a,end=t+timedelta(minutes=5))
    receive(active,a)
    other_request = booking(b,[(t+timedelta(minutes=25),t+timedelta(minutes=55))])
    def concurrent_move():
        result = sql(f"""
            begin;
            select pg_advisory_xact_lock(71001001);
            update room_calendar c set room_id=r.id
            from rooms r where c.request_id={other_request} and r.id={a}
                and p1_room_reason(r,c.start_at,c.end_at,20,c.request_id,true) is null
            returning c.room_id;
            commit;
        """)
        return bool(result)
    with ThreadPoolExecutor(max_workers=2) as pool:
        extend = pool.submit(action,active,"EXTEND",endAt=(t+timedelta(minutes=15)).isoformat())
        move = pool.submit(concurrent_move)
        accepted = extend.result()["outcome"]=="ACCEPTED"
        moved = move.result()
    assert accepted != moved, (accepted,moved)
    print("PASS concurrent P3 extension and locked calendar move preserve calendar",flush=True)

    i = report(h)
    assert op(h,i,"CLASSIFY_MINOR",equipmentCondition="Lỗi thiết bị nhỏ")=="MINOR"
    assert op(h,i,"RESOLVE_MINOR",equipmentCondition="Hoạt động bình thường")=="RESOLVED"
    assert use(h)["status"]=="IN_USE"
    action(h,"RETURN",expect=400,photos=[base64.b64encode(b"not an image").decode()])
    op_id=str(uuid4())
    assert action(h,"RETURN",photos=[PHOTO,PHOTO],operationId=op_id)["outcome"]=="RETURN_PENDING_INSPECTION"
    assert action(h,"RETURN",photos=[PHOTO,PHOTO],operationId=op_id)["outcome"]=="RETURN_PENDING_INSPECTION"
    action(h,"EXTEND",endAt=next_start.isoformat(),expect=409)
    assert use(h)["return"]["hasPhoto"] is True
    assert sql(f"select count(*) from room_use_return_photos where session_id={h}")=="2"
    wait(lambda: sql(f"select workflow_ready_at is not null from room_use_returns where session_id={h}"),lambda v:v=="t")
    assert sql(f"select active from room_calendar where request_id={req}").splitlines()[0]=="t"
    assert sql(f"select count(*) from room_use_returns where session_id={h}")=="1"
    print("PASS minor incident, valid photo, deduplicated handoff and no extension or release after return",flush=True)

    old, candidate, spare = room(900),room(900),room(900)
    req_old, serious = current(old,attendees=900)
    receive(serious,old)
    future=now()+timedelta(hours=2)
    affected=booking(old,[(future,future+timedelta(minutes=30))])
    stop=report(serious)
    assert op(serious,stop,"STOP_UNSAFE",equipmentCondition="Hỏng thiết bị")=="STOPPED"
    assert sql(f"select status from rooms where id={old}")=="AVAILABLE"
    assert sql(f"select p1_room_reason(r,null,null,1,null,true) is not null from rooms r where id={old}")=="t"
    assert op(serious,stop,"LOCK",role="pdt")=="LOCKED"
    assert candidate in candidate_ids(serious,stop)
    assert op(serious,stop,"PROPOSE",roomId=candidate)=="PROPOSED"
    occupied_from=now()+timedelta(minutes=1)
    booking(candidate,[(occupied_from,occupied_from+timedelta(minutes=50))],attendees=900)
    assert op(serious,stop,"ACCEPT",roomId=candidate)=="REPLACEMENT_CONFLICT"
    assert use(serious)["roomId"]==old
    assert op(serious,stop,"PROPOSE",roomId=spare)=="PROPOSED"
    assert op(serious,stop,"ACCEPT",roomId=spare)=="AWAITING_HANDOVER"
    assert use(serious)["roomId"]==old
    sql(f"update rooms set status='MAINTENANCE' where id={spare}")
    assert op(serious,stop,"HANDOVER_REPLACEMENT",roomId=spare,inspection=INSPECTION)=="REPLACEMENT_CONFLICT"
    assert use(serious)["status"]=="SUSPENDED" and use(serious)["roomId"]==old
    sql(f"update rooms set status='AVAILABLE' where id={spare}")
    assert op(serious,stop,"PROPOSE",roomId=spare)=="PROPOSED"
    assert op(serious,stop,"ACCEPT",roomId=spare)=="AWAITING_HANDOVER"
    assert op(serious,stop,"HANDOVER_REPLACEMENT",roomId=spare,inspection=INSPECTION)=="RELOCATED"
    assert use(serious)["roomId"]==spare and sql(f"select status from rooms where id={old}")=="LOCKED"
    assert sql(f"select room_id,active from room_calendar where request_id={affected}")==f"{old}|t"
    assert use(serious,role="pdt")["affectedBookings"][0]["requestId"]==affected
    assert op(serious,stop,"CLEAR",role="pdt")=="SAFETY_CLEARED"
    assert sql(f"select status from rooms where id={old}")=="AVAILABLE"
    assert sql(f"""
        select p1_room_reason(r,h.stopped_at+interval '14 minutes',h.stopped_at+interval '30 minutes',1,null,true)
                    like '%khoảng đệm%'
               and p1_room_reason(r,h.stopped_at+interval '15 minutes',h.stopped_at+interval '30 minutes',1,null,true) is null
        from rooms r join room_use_safety_holds h on h.room_id=r.id where h.incident_id={stop}
    """)=="t"
    print("PASS urgent hold, affected bookings, stale proposal, transfer, controlled unlock and safety buffer",flush=True)

    old, alternative = room(910),room(910)
    _, decline = current(old,attendees=910)
    receive(decline,old)
    stopped=stop_and_lock(decline)
    assert op(decline,stopped,"PROPOSE",roomId=alternative)=="PROPOSED"
    assert op(decline,stopped,"DECLINE",roomId=alternative)=="RETURN_PENDING_INSPECTION"
    assert use(decline)["return"]["hasPhoto"] is False
    assert op(decline,stopped,"ADD_SAFETY_EVIDENCE")=="EVIDENCE_RECORDED"
    old=room(920)
    _, none = current(old,attendees=920)
    receive(none,old)
    stopped=stop_and_lock(none)
    assert not candidate_ids(none,stopped)
    assert op(none,stopped,"NO_REPLACEMENT")=="RETURN_PENDING_INSPECTION"
    assert sql(f"select count(*) from room_use_returns where session_id in ({decline},{none})")=="2"
    print("PASS declined or unavailable replacement goes to P4 with safety exception",flush=True)

    r=room(530)
    t=now()
    ranges=[(t-timedelta(minutes=2),t+timedelta(minutes=40)),
            (t+timedelta(days=1),t+timedelta(days=1,minutes=40))]
    repeat=booking(r,ranges,"DAILY_WINDOW")
    first=handover(repeat,0)
    second=handover(repeat,1)
    receive(first,r)
    assert use(first) and use(second) is None
    assert action(first,"EXTEND",endAt=(ranges[0][1]+timedelta(minutes=10)).isoformat())["outcome"]=="ACCEPTED"
    assert sql(f"select count(*) from room_calendar where request_id={repeat} and end_at<>booking_end_at")=="1"

    r=room(535)
    ranges=[(t-timedelta(days=1,minutes=2),t-timedelta(days=1)+timedelta(minutes=40)),ranges[0],ranges[1]]
    contiguous=booking(r,ranges,"CONSECUTIVE_DAYS")
    sql(f"""
        select p2_seed({contiguous},'{t}'::timestamptz);
        update booking_handovers h set status='IN_USE',ended_at='{ranges[0][0]}'
            from booking_sessions s where s.id=h.session_id and s.request_id={contiguous};
        insert into handover_records
            select h.session_id,{staff_id},{student},'Sinh viên Demo',{r},'{ranges[0][0]}','{{}}'
            from booking_handovers h join booking_sessions s on s.id=h.session_id where s.request_id={contiguous};
        insert into handover_daily_access(handover_id,session_id,opened_at,opened_by)
            select h.session_id,h.session_id,'{ranges[0][0]}',{staff_id}
            from booking_handovers h join booking_sessions s on s.id=h.session_id where s.request_id={contiguous};
    """)
    anchor=handover(contiguous)
    slots=suite.call("GET",f"/api/handovers/{anchor}",role="staff")["slots"]
    day=slots[1]["sessionId"]
    wait(lambda: use(anchor),bool)
    assert use(anchor,day) is None
    suite.reject("POST",f"/api/handovers/{anchor}/actions",dict(type="DAILY_OPEN",operationId=str(uuid4()),
        sessionId=day,note="Đã kiểm tra và mở phòng",inspection=INSPECTION),role="staff",statuses=(409,))
    p2(anchor,"DAILY_CLOSE",sessionId=anchor,note="Đã đóng và kiểm tra phòng cuối ngày")
    assert use(anchor)["status"]=="DAILY_CLOSED"
    p2(anchor,"DAILY_OPEN",sessionId=day,note="Đã kiểm tra và mở phòng",inspection=INSPECTION)
    assert use(anchor,day) and use(anchor,slots[2]["sessionId"]) is None
    assert action(anchor,"EXTEND",session_id=day,endAt=(ranges[1][1]+timedelta(minutes=5)).isoformat())["outcome"]=="ACCEPTED"
    print("PASS single, daily-window and consecutive opened-day scope",flush=True)

    def pending():
        return sql("select count(*) from room_use_events where handled_at is null")
    wait(pending,lambda count:count=="0")
    if args.restart:
        wait(lambda: sql(f"select process_key from room_use_sessions where session_id={active}"), bool)
        subprocess.run(compose+["stop","camunda"],check=True)
        assert action(active,"REPORT",note="Báo cáo khi Camunda gián đoạn")["outcome"]=="REPORTED"
        wait(pending,lambda count:int(count)>0)
        subprocess.run(compose+["up","-d","camunda"],check=True)
        subprocess.run(compose+["restart","backend"],check=True)
        wait(pending,lambda count:count=="0",timeout=120)
        assert sql(f"select count(*) from room_use_incidents where session_id={active}")=="1"
        print("PASS durable event across Camunda/backend restart",flush=True)
    assert sql("""select count(*) from email_outbox e join users u on u.id=e.recipient_user_id
                  where e.delivery_key like 'p3:%' and u.role<>'STUDENT'""")=="0"
    print("PASS Camunda handled all P3 events and P3 emails went only to students",flush=True)
    print(json.dumps(dict(staffHandover=decline, pdtHandover=serious)),flush=True)


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--qa-compose",required=True)
    parser.add_argument("--base-url",default="http://localhost:15173")
    parser.add_argument("--timeout",type=int,default=70)
    parser.add_argument("--restart",action="store_true")
    run(parser.parse_args())
