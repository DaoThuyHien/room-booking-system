"""PostgreSQL/Camunda acceptance on synthetic studenthub-2d-qa only."""
import argparse
from datetime import datetime, timedelta
from email import policy
from email.parser import BytesParser
import json
from pathlib import Path
import subprocess
import time
from uuid import uuid4

from api_p1 import Suite, VN

STAFF = "staff.demo@example.invalid"


def run(args):
    compose = ["docker","compose","-f",args.compose_file]
    assert json.loads(subprocess.check_output(compose + ["config","--format","json"]))["name"]=="studenthub-2d-qa"
    def sql(query):
        return subprocess.check_output(compose+["exec","-T","postgres","psql","-XqAt","-v","ON_ERROR_STOP=1",
            "-U","studenthub","-d","studenthub","-c",query], text=True).strip()
    assert sql("select count(*) from rooms where name not like 'Phòng thử %'")=="0"
    s=Suite(args)
    s.login_all()
    staff=s.call("POST","/api/auth/login",dict(email=STAFF,password="Demo@123456"),role=None)
    s.tokens["staff"]=staff["token"]
    student=s.users["student"]["id"]
    advisor=s.users["advisor"]["id"]
    runid=uuid4().hex[:10]
    def now():
        return datetime.fromisoformat(s.call("GET","/api/time-policy")["serverTime"]).astimezone(VN)
    def wait(function, want):
        limit=time.monotonic()+args.timeout
        while time.monotonic()<limit:
            result=function()
            if want(result):
                return result
            time.sleep(.45)
        raise AssertionError(f"Condition not reached: {result}")
    def slots(request):
        return s.call("GET",f"/api/handovers?requestId={request}",role="staff")
    def handover(request):
        return wait(lambda:slots(request),bool)[0]
    def detail(session,role="staff"):
        return s.call("GET",f"/api/handovers/{session}",role=role)
    def act(session,kind,role="staff",operation=None,expected=200,**kw):
        return s.call("POST",f"/api/handovers/{session}/actions",
                      dict(type=kind,operationId=operation or str(uuid4()),**kw),role=role,expected=expected)
    def fixture(room, ranges, mode="SINGLE_DAY", attendees=30):
        # Exact approved bookings on the private QA database. The real P1 transition is exercised separately.
        intervals=",".join(f"('{a.isoformat()}'::timestamptz,'{b.isoformat()}'::timestamptz)" for a,b in ranges)
        key=str(uuid4())
        result=sql(f"""
          with book as (
            insert into booking_requests(code,student_id,organization_id,approver_id,room_id,purpose,
             start_at,end_at,attendees,status,idempotency_key,payload_hash,booking_mode)
            values ('QA-P2-{runid}-{key[:8]}',{student},900001,{advisor},{room},'Kiểm thử bàn giao P2',
             '{ranges[0][0].isoformat()}','{ranges[-1][1].isoformat()}',{attendees},'APPROVED','{key}','test','{mode}') returning id
          ), representation as (
            insert into booking_representatives(request_id,kind,unit_name,academic_year,signer_name,signer_email,signer_role)
              select id,'CLASS','K71-DEMO','2026-2027','CVHT Demo','cvht.demo@vnu.edu.vn','CVHT' from book
          ), sessions as (
            insert into booking_sessions(request_id,start_at,end_at)
              select book.id,a,b from book cross join (values {intervals}) dates(a,b) returning request_id,start_at,end_at
          )
          insert into room_calendar(room_id,request_id,kind,title,start_at,end_at,occupied_until)
          select {room},request_id,'BOOKING','Mượn phòng QA',start_at,end_at,end_at+interval '15 minutes' from sessions
          returning request_id""")
        return int(result.splitlines()[0])
    inspection=dict(identityVerified=True,roomEmpty=True,roomSafe=True,equipmentReady=True,
                    roomCondition="Phòng trống, an toàn",equipment=[dict(name="Máy chiếu",quantity=1,condition="Tốt")])
    def receive(row,**kw):
        return act(row["sessionId"],"RECEIVE",roomId=row["actualRoomId"],
                   **(dict(recipientCode="SV-DEMO-01",inspection=inspection)|kw))
    def quick(room,minutes=-2,**kwargs):
        t=now()+timedelta(minutes=minutes)
        return handover(fixture(room,[(t,t+timedelta(hours=1))],**kwargs))

    if args.smtp_capture:
        row=quick(21082,minutes=3)
        request_id=row["requestId"]
        sid=row["sessionId"]
        wait(lambda:sql(f"select count(*) from email_outbox where request_id={request_id} and delivery_key like 'p2:%:open:%' and status='SENT'"),
             lambda count:count=="1")
        assert receive(row)["status"]=="HANDED_OVER"
        wait(lambda:sql(f"select count(*) from email_outbox where request_id={request_id} and delivery_key like 'p2:%:received:%' and status='SENT'"),
             lambda count:count=="1")
        parser=BytesParser(policy=policy.default)
        captured=[]
        for path in Path(args.smtp_capture).glob("*.eml"):
            message=parser.parsebytes(path.read_bytes())
            body=message.get_body(preferencelist=("plain",)).get_content()
            if row["code"] in body:
                captured.append((str(message["To"]),body))
        assert len(captured)==2
        assert all("student@example.invalid" in to for to,body in captured)
        assert any("Đã đến giờ nhận phòng" in body for to,body in captured)
        assert any(n["requestId"]==request_id and "đến giờ nhận phòng" in n["message"]
                   for n in s.call("GET","/api/notifications",role="staff"))
        assert any("student@example.invalid" in to and "Đã bàn giao" in body for to,body in captured)
        assert sql(f"select count(*) from handover_records where session_id={sid}")=="1"
        print("PASS SMTP sink received opening and receipt mail for eligible demo recipients",flush=True)
        return

    if args.daily_access:
        # Resume a first day already handed over in QA; the second interval
        # starts soon, still leaving a real 15-minute buffer between bookings.
        t=now()
        started=(t-timedelta(minutes=28)).isoformat()
        request=fixture(21080,[(t-timedelta(minutes=28),t-timedelta(minutes=16)),
                              (t+timedelta(seconds=25),t+timedelta(minutes=5))],"CONSECUTIVE_DAYS")
        row=handover(request)
        sid=row["sessionId"]
        second=detail(sid)["slots"][1]["sessionId"]
        staff_id=staff["user"]["id"]
        sql(f"""begin;
          select pg_advisory_xact_lock(71001001);
          update booking_handovers set status='IN_USE',ended_at='{started}' where session_id={sid};
          insert into handover_records values ({sid},{staff_id},{student},'Sinh viên Demo',21080,
            '{started}','{{}}');
          insert into handover_daily_access(handover_id,session_id,opened_at,opened_by)
            values ({sid},{sid},'{started}',{staff_id});
          commit;""")
        act(sid,"DAILY_OPEN",sessionId=second,note="Thử mở trước ca.",inspection=inspection,expected=409)
        wait(now,lambda value:value>=t+timedelta(seconds=25))
        act(sid,"DAILY_OPEN",sessionId=second,note="Thử mở khi ca trước còn mở.",inspection=inspection,expected=409)
        assert act(sid,"DAILY_CLOSE",sessionId=sid,note="Đã kiểm tra và đóng phòng.")["slots"][0]["closedAt"]
        assert act(sid,"DAILY_OPEN",sessionId=second,note="Đã kiểm tra và mở phòng.",inspection=inspection)["slots"][1]["openedAt"]
        act(sid,"DAILY_CLOSE",sessionId=second,note="Thử đóng sớm.",expected=409)
        s.reject("POST",f"/api/requests/{request}/cancel",{"reason":"Thử hủy sau bàn giao"},statuses=(400,409))
        print("PASS consecutive access guards, daily close/open, and protection against cancellation after receipt",flush=True)
        return

    # The ordinary P1 API must create and dispatch P2 on commit.
    assert s.call("GET","/api/time-policy")["reviewAllowedNow"]
    start,end=s.slot()
    form=dict(roomId=21083,attendees=30,startAt=start.isoformat(),endAt=end.isoformat(),
              purpose="Kiểm thử nối P1 tới P2",idempotencyKey=str(uuid4()),representative=dict(type="CLASS"))
    req=s.create(form)
    assert not slots(req["id"])
    s.confirm(req["id"])
    s.approve(req["id"])
    p1=handover(req["id"])
    assert p1["displayStatus"]=="PENDING"
    receive(p1,expected=409)
    wait(lambda:sql(f"select count(*) from booking_handovers where session_id={p1['sessionId']} and process_key is not null"),
         lambda result:result=="1")
    s.cancellation(req["id"])
    print("PASS P1 approval, durable Camunda start, early guard and cancellation reconciliation",flush=True)

    expired_start=now()-timedelta(minutes=29,seconds=36)
    no_show=handover(fixture(21062,[(expired_start,expired_start+timedelta(hours=1))]))
    act(no_show["sessionId"],"INCIDENT",repairPossible=True,note="Đang chờ sửa.")
    received_before_deadline=handover(fixture(21075,[(expired_start,expired_start+timedelta(hours=1))]))
    assert receive(received_before_deadline)["status"]=="IN_USE"
    t=now()+timedelta(seconds=48)
    early=handover(fixture(21063,[(t,t+timedelta(hours=1))]))
    sid=early["sessionId"]
    receive(early,recipientCode="wrong",expected=400)
    for denied in ["advisor","club","student","pdt","member"]:
        receive(early,role=denied,expected=403)
    s.reject("GET",f"/api/handovers/{sid}",role="member",statuses=(403,))
    act(sid,"AUTHORIZE",role="student",recipientCode="SV-DEMO-02")
    key=str(uuid4())
    assert receive(early,recipientCode="SV-DEMO-02",operation=key)["status"]=="HANDED_OVER"
    receive(early,recipientCode="SV-DEMO-02",operation=key)
    assert sql(f"select count(*) from handover_records where session_id={sid}")=="1"
    assert sql(f"select (occupancy_start_at<start_at)::text from handover_slots where handover_id={sid}")=="true"
    assert receive(quick(21064))["status"]=="IN_USE"
    print("PASS early and late receipt, delegation, access permissions and repeat-submit",flush=True)

    # A prior ca is not cleared by the clock alone, and an early buffer still blocks after inspection.
    t=now()
    fixture(21065,[(t-timedelta(hours=1),t-timedelta(minutes=7))])
    later=handover(fixture(21065,[(t+timedelta(minutes=9),t+timedelta(hours=1))]))
    act(later["sessionId"],"CHECK_PRIOR",note="Đã kiểm tra ca trước trả sạch.")
    assert "15 phút" in receive(later,expected=409)["message"]
    t=now()
    fixture(21066,[(t-timedelta(hours=1),t-timedelta(minutes=16))])
    later=handover(fixture(21066,[(t+timedelta(minutes=1),t+timedelta(hours=1))]))
    assert "ca trước" in receive(later,expected=409)["message"]
    act(later["sessionId"],"CHECK_PRIOR",note="Đã kiểm tra ca trước trả sạch.")
    assert receive(later)["status"]=="HANDED_OVER"
    print("PASS predecessor clearance and separate 15-minute guard",flush=True)

    row=quick(21067)
    ident=row["sessionId"]
    act(ident,"INCIDENT",repairPossible=True,note="Thiết bị cần kiểm tra lại.")
    act(ident,"ESCALATE",note="Báo Phòng Đào tạo hỗ trợ.")
    receive(row,expected=409)
    act(ident,"REPAIR",note="Đã khắc phục, kiểm tra thiết bị hoạt động.")
    assert receive(row)["status"]=="IN_USE"
    for room, outcome in [(21068,True),(21069,False),(21070,None)]:
        row=quick(room)
        ident=row["sessionId"]
        act(ident,"INCIDENT",repairPossible=False,note="Phòng không đủ điều kiện.")
        candidates=s.call("GET",f"/api/handovers/{ident}/replacement-rooms",role="staff")
        replacement=candidates[0]["id"]
        assert replacement!=room and candidates[0]["recommended"]
        act(ident,"PROPOSE",roomId=replacement)
        if outcome is None:
            start=now()-timedelta(seconds=5)
            end=start+timedelta(minutes=30)
            sql(f"""insert into room_calendar(room_id,kind,title,start_at,end_at,occupied_until)
                values ({replacement},'TEACHING','Va chạm P2 {runid}','{start.isoformat()}','{end.isoformat()}',
                  '{(end+timedelta(minutes=15)).isoformat()}')""")
            outcome=True
            decided=act(ident,"DECIDE",roomId=replacement,accepted=outcome,note="Người mượn đã trả lời.")
            assert decided["status"]=="INCIDENT" and decided["actualRoomId"]==room and decided["proposedRoomId"] is None
        else:
            decided=act(ident,"DECIDE",roomId=replacement,accepted=outcome,note="Người mượn đã trả lời.")
            if outcome:
                assert decided["actualRoomId"]==replacement and decided["originalRoomId"]==room
                assert receive(decided)["status"]=="IN_USE"
            else:
                assert decided["status"]=="FAILED" and not decided["slots"][0]["active"]
    sql("update rooms set capacity=76 where id=21071")
    try:
        row=quick(21071,attendees=76)
        ident=row["sessionId"]
        act(ident,"INCIDENT",repairPossible=False,note="Không thể sử dụng.")
        assert not s.call("GET",f"/api/handovers/{ident}/replacement-rooms",role="staff")
        assert act(ident,"NO_REPLACEMENT",note="Đã kiểm tra phương án.")["status"]=="FAILED"
    finally:
        sql("update rooms set capacity=75 where id=21071")
    print("PASS repair, escalation, alternative ranking/acceptance/refusal, concurrent collision and no match",flush=True)

    t=now()
    a=t-timedelta(minutes=29,seconds=30)
    daily=fixture(21072,[(a,a+timedelta(hours=1)),(a+timedelta(days=1),a+timedelta(days=1,hours=1))],"DAILY_WINDOW")
    continuous=fixture(21073,[(t-timedelta(minutes=2),t+timedelta(minutes=2)),(t+timedelta(days=1),t+timedelta(days=1,minutes=3))],
                       "CONSECUTIVE_DAYS")
    assert len(wait(lambda:slots(continuous),bool))==1
    initial=handover(continuous)
    assert len(receive(initial)["slots"])==2
    assert len(wait(lambda:slots(daily),lambda rows:len(rows)==2))==2
    wait(lambda: slots(daily),lambda rows: rows[0]["status"]=="OVERDUE")
    assert detail(slots(daily)[1]["sessionId"])["slots"][0]["active"]
    overdue=wait(lambda:detail(no_show["sessionId"]),lambda r:r["status"]=="OVERDUE")
    assert not overdue["slots"][0]["active"]
    retained=detail(received_before_deadline["sessionId"])
    assert retained["status"]=="IN_USE" and retained["slots"][0]["active"] and retained["record"]
    assert wait(lambda:detail(sid),lambda r:r["status"]=="IN_USE")["record"]
    assert any("đến giờ nhận phòng" in n["message"] for n in s.call("GET","/api/notifications",role="staff"))
    assert any("quá hạn bàn giao" in n["body"] for n in s.call("GET","/api/outbox"))
    print("PASS Camunda opening, transition to use, overdue during repair, independent daily windows and consecutive grouping",flush=True)
    pending=quick(21074,minutes=10)
    print(json.dumps({"sampleHandover":sid, "overdueHandover":no_show["sessionId"],
                      "uiHandover":pending["sessionId"], "code":pending["code"], "date":now().date().isoformat()}))


if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--compose-file",required=True)
    p.add_argument("--base-url",default="http://localhost:8080")
    p.add_argument("--timeout",type=float,default=90)
    scenario=p.add_mutually_exclusive_group()
    scenario.add_argument("--smtp-capture",help="Capture directory of the isolated example.invalid SMTP sink")
    scenario.add_argument("--daily-access",action="store_true")
    run(p.parse_args())
