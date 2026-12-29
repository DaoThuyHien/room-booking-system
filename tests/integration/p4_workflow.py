"""P1–P4 against real-clock Demo Mode with test-only rooms and OUTBOX."""
import argparse
from datetime import datetime, timedelta
import json
from pathlib import Path
import subprocess
import time
from uuid import uuid4

from api_p1 import PASSWORD, Suite, VN

PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jrX0AAAAASUVORK5CYII="
P2_CHECK = dict(identityVerified=True, roomEmpty=True, roomSafe=True, equipmentReady=True,
    roomCondition="An toàn", equipment=[dict(name="Máy chiếu", quantity=1, condition="Tốt")])
P4_CHECK = dict(evidenceChecked=True, roomSafe=True, roomCondition="Sạch và an toàn",
    equipment=[dict(name="Máy chiếu", quantity=1, condition="OK")])

def run(args):
    compose = [args.compose_wrapper]
    config = json.loads(subprocess.check_output(compose + ["config", "--format", "json"], text=True))
    assert config["name"] == "studenthub-quick-demo"
    assert config["services"]["backend"]["environment"]["EMAIL_MODE"] == "OUTBOX"

    def sql(query):
        return subprocess.check_output(compose + ["exec", "-T", "postgres", "psql", "-XqAt",
            "-v", "ON_ERROR_STOP=1", "-U", "studenthub", "-d", "studenthub_quick_demo", "-c", query], text=True).strip()

    s = Suite(args)
    s.login_all()
    s.init_data()
    s.tokens["staff"] = s.call("POST","/api/auth/login",dict(email="staff.demo@example.invalid",password=PASSWORD),role=None)["token"]
    clock_policy=s.call("GET","/api/time-policy")
    assert clock_policy["quickDemo"] and clock_policy["reviewAllowedNow"]
    assert abs((datetime.fromisoformat(clock_policy["serverTime"])-datetime.now(VN)).total_seconds())<8
    lead=clock_policy["minimumAdvanceMinutes"]

    def wait(call, test, timeout=None):
        deadline=time.monotonic()+(timeout or args.timeout)
        while time.monotonic()<deadline:
            value=call()
            if test(value): return value
            time.sleep(.45)
        raise AssertionError("Expected workflow state not reached")

    def room(capacity):
        key=uuid4().hex[:10]
        return int(sql(f"insert into rooms(id,name,building,capacity) values ({100_000+int(key,16)},'QA-P4-{key}','QA',{capacity}) returning id"))

    def action(path, type, role, expected=None, **payload):
        payload.setdefault("operationId",str(uuid4()))
        return s.call("POST",path+"/actions",dict(type=type,**payload),role=role,expected=expected)

    def request(tag, actual_room=None, size=20, start=None, end=None, mode="SINGLE_DAY"):
        actual_room=actual_room or room(90)
        start=start or datetime.now(VN)+timedelta(minutes=lead,seconds=24)
        end=end or start+timedelta(minutes=55)
        data=dict(roomId=actual_room,attendees=size,startAt=start.isoformat(),endAt=end.isoformat(),
                  purpose="Kiểm thử tích hợp P4 · "+tag,idempotencyKey=str(uuid4()),
                  bookingMode=mode,representative=dict(type="CLASS"))
        req=s.create(data)
        s.confirm(req["id"])
        approved=s.approve(req["id"])
        assert approved["levelOneApproved"] and approved["levelTwoDecided"]
        rows=wait(lambda:s.call("GET",f"/api/handovers?requestId={req['id']}",role="staff"),bool)
        return dict(request=req["id"], id=rows[0]["sessionId"], room=actual_room, end=end,
                    date=start.date().isoformat(), code=req["code"])

    def handover(item):
        path=f"/api/handovers/{item['id']}"
        result=action(path,"RECEIVE","staff",roomId=item["room"],recipientCode="SV-DEMO-01",inspection=P2_CHECK)
        assert result["status"] in ("HANDED_OVER","IN_USE")

    def use(item):
        return s.call("GET",f"/api/handovers/{item['id']}/use",role="staff")

    def active(item):
        wait(lambda:use(item),lambda rows:rows and rows[0]["status"]=="IN_USE",lead*60+100)

    def p3(item,type,role="student",expected=None,**fields):
        base=f"/api/handovers/{item['id']}/use/{item['id']}"
        return action(base,type,role,expected,**fields)

    def p4(item,type,role="staff",expected=None,**fields):
        return action(f"/api/returns/{item['id']}",type,role,expected,**fields)

    def returned(item,role="staff"):
        return s.call("GET",f"/api/returns/{item['id']}",role=role)

    def complete(item,check=P4_CHECK,all_done=True):
        assert p4(item,"INSPECT",**check)["checkedAt"]
        operation=str(uuid4())
        assert p4(item,"CONFIRM",operationId=operation)["confirmedAt"]
        assert p4(item,"CONFIRM",operationId=operation)["confirmedAt"]
        wait(lambda:returned(item),lambda row:row["status"]=="COMPLETED")
        assert bool(s.detail(item["request"]).get("completedAt"))==all_done
        sid=item["id"]
        assert sql(f"select count(*) from room_return_operations where session_id={sid} and kind='CONFIRM'")=="1"
        assert sql(f"select process_key is not null from room_return_workflows where session_id={sid}")=="t"

    first=request("hoàn tất thông thường")
    handover(first)
    extension=request("gia hạn")
    handover(extension)
    severe=request("dừng sử dụng an toàn",room(4980),4980)
    handover(severe)
    minor=request("sự cố nhỏ")
    handover(minor)
    start=datetime.now(VN)+timedelta(minutes=lead,seconds=25)
    multi=request("hai phiên",start=start,end=start+timedelta(days=1,minutes=50),mode="DAILY_WINDOW")
    handover(multi)
    start=datetime.now(VN)+timedelta(minutes=lead,seconds=25)
    late=request("trả muộn và thiếu thiết bị",start=start,end=start+timedelta(seconds=13))
    handover(late)
    next_session=request("ca kế tiếp",actual_room=late["room"],start=late["end"]+timedelta(minutes=15),
                         end=late["end"]+timedelta(minutes=45))

    active(first)
    p3(first,"RETURN",photos=[],expected=400)
    p3(first,"RETURN",photos=["not a valid image"],expected=400)
    assert p3(first,"RETURN",photos=[PNG])["outcome"]=="RETURN_PENDING_INSPECTION"
    p4(first,"CONFIRM",expected=409)
    p4(first,"INSPECT",role="student",expected=403,**P4_CHECK)
    s.reject("GET",f"/api/returns/{first['id']}/photos/1",role="advisor",statuses=(403,))
    s.reject("GET",f"/api/returns/{first['id']}",role="member",statuses=(403,))
    assert len(returned(first,"student")["photos"])==1
    p4(first,"INSPECT",expected=400,**dict(P4_CHECK,equipment=[]))
    complete(first)
    print("PASS real P1–P4",first["code"],"valid photo, ownership, mandatory inspection, replay",flush=True)

    active(extension)
    assert p3(extension,"EXTEND",endAt=(extension["end"]+timedelta(minutes=10)).isoformat())["outcome"]=="ACCEPTED"
    p3(extension,"RETURN",photos=[PNG,PNG])
    complete(extension)
    assert len(returned(extension)["photos"])==2
    print("PASS P1–P4 after extension",extension["code"],flush=True)

    active(severe)
    p3(severe,"REPORT",note="Sự cố an toàn QA")
    incident=use(severe)[0]["incidents"][0]["id"]
    p3(severe,"STOP_UNSAFE","staff",incidentId=incident,note="Đã yêu cầu dừng")
    p3(severe,"LOCK","pdt",incidentId=incident,note="Phòng chưa an toàn")
    p3(severe,"NO_REPLACEMENT","staff",incidentId=incident,note="Không có phòng phù hợp")
    p4(severe,"INSPECT",expected=400,**P4_CHECK)
    p3(severe,"ADD_SAFETY_EVIDENCE","staff",incidentId=incident,note="Biên bản an toàn của ca QA")
    unsafe=dict(P4_CHECK,roomSafe=False,abnormality="Hư hỏng ảnh hưởng an toàn",followUp="Đã chuyển PĐT")
    complete(severe,unsafe)
    assert not returned(severe)["late"]
    assert not returned(severe)["photos"]
    p4(severe,"CLEAR_SAFETY","pdt",note="Đã xác nhận đủ điều kiện theo biên bản P4")
    assert sql(f"select status from rooms where id={severe['room']}")=="LOCKED"
    print("PASS safety evidence, completion and independent P3 room lock",severe["code"],flush=True)

    active(minor)
    p3(minor,"REPORT",note="Thiết bị nhỏ cần kiểm tra")
    incident=use(minor)[0]["incidents"][0]["id"]
    p3(minor,"CLASSIFY_MINOR","staff",incidentId=incident,note="Lỗi nhỏ")
    p3(minor,"RESOLVE_MINOR","staff",incidentId=incident,note="Đã kiểm tra",equipmentCondition="Tốt")
    p3(minor,"RETURN",photos=[PNG])
    complete(minor)
    print("PASS P1–P4 after handling minor incident",minor["code"],flush=True)

    active(multi)
    p3(multi,"RETURN",photos=[PNG])
    complete(multi,all_done=False)
    assert len(s.detail(multi["request"])["sessions"])==2
    print("PASS completed first session without closing multi-session request",multi["code"],flush=True)

    active(late)
    wait(lambda:datetime.now(VN),lambda instant:instant>late["end"]+timedelta(seconds=2))
    p3(late,"RETURN",photos=[PNG])
    assert returned(late)["late"]
    action(f"/api/handovers/{next_session['id']}","RECEIVE","staff",409,
           roomId=late["room"],recipientCode="SV-DEMO-01",inspection=P2_CHECK)
    missing=dict(P4_CHECK,equipment=[dict(name="Máy chiếu",quantity=0,condition="MISSING")],
                 abnormality="Thiết bị thất lạc",followUp="Đã chuyển bộ phận phụ trách")
    assert p4(late,"INSPECT",**missing)["checkedAt"]
    if args.restart:
        subprocess.run(compose+["stop","camunda"],check=True)
    try:
        operation=str(uuid4())
        assert p4(late,"CONFIRM",operationId=operation)["confirmedAt"]
        if args.restart: assert returned(late)["status"]=="RETURN_PENDING_INSPECTION"
    finally:
        if args.restart:
            subprocess.run(compose+["start","camunda"],check=True)
            subprocess.run(compose+["restart","backend"],check=True)
    deadline=time.monotonic()+120
    while time.monotonic()<deadline:
        try:
            if returned(late)["status"]=="COMPLETED": break
        except OSError:
            pass
        time.sleep(0.7)
    assert returned(late)["status"]=="COMPLETED"
    assert s.detail(late["request"])["completedAt"]
    action(f"/api/handovers/{next_session['id']}","RECEIVE","staff",409,
           roomId=late["room"],recipientCode="SV-DEMO-01",inspection=P2_CHECK)
    assert sql(f"select count(*) from room_return_operations where session_id={late['id']} and kind='CONFIRM'")=="1"
    assert sql("""select count(*) from email_outbox e join users u on u.id=e.recipient_user_id
                  where e.delivery_key like 'p4:%' and u.role<>'STUDENT'""")=="0"
    print("PASS late return, missing equipment, next booking guard, restart and mail routing",late["code"],flush=True)

    serial=lambda item:{k:str(v) if isinstance(v,datetime) else v for k,v in item.items()}
    result={key:serial(item) for key,item in dict(first=first,extension=extension,severe=severe,minor=minor,multi=multi,late=late).items()}
    print(json.dumps(result))
    if args.report: Path(args.report).write_text(json.dumps(result),encoding="utf-8")

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--compose-wrapper",required=True)
    parser.add_argument("--base-url",default="http://localhost:18303")
    parser.add_argument("--timeout",type=int,default=65)
    parser.add_argument("--report")
    parser.add_argument("--restart",action="store_true")
    run(parser.parse_args())
