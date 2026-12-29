"""Integration checks for V25. Run only with the isolated synthetic account fixture."""
from argparse import ArgumentParser
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path
import json
import subprocess
import time
from uuid import uuid4

from api_p1 import PASSWORD, Suite, VN
from p4_workflow import P2_CHECK


def run(args):
    compose=[args.compose_wrapper]
    config=json.loads(subprocess.check_output(compose+["config","--format","json"],text=True))
    db=config["services"]["postgres"]["environment"]["POSTGRES_DB"]
    assert config["name"].endswith("-qa") and db=="studenthub_quick_demo"

    def sql(query):
        return subprocess.check_output(compose+["exec","-T","postgres","psql","-XqAt","-v","ON_ERROR_STOP=1",
            "-U","studenthub","-d",db,"-c",query],text=True).strip()

    s=Suite(args)
    s.login_all()
    s.init_data()

    def login(role,email,password):
        data=s.call("POST","/api/auth/login",dict(email=email,password=password),role=None)
        s.tokens[role]=data["token"]
        s.users[role]=data["user"]
        return data["user"]

    login("staff","staff.demo@example.invalid",PASSWORD)
    logins={
        "new":("00000123","00000123","STUDENT"),
        "other_student":("00000456","00000456","STUDENT"),
        "assigned":("qa.advisor","qa.advisor","ADVISOR"),
        "unassigned":("qa.unassigned","qa.unassigned","ADVISOR"),
        "wrong_advisor":("qa.other","qa.other","ADVISOR"),
    }
    for role,(local,pw,expected_role) in logins.items():
        assert login(role,local+".demo@vnu.edu.vn",pw)["role"]==expected_role
    profile=s.call("GET","/api/academic/students/me/profile",role="new")
    assert profile["studentCode"]=="00000123" and profile["classCode"]=="K71-QA1"
    assert profile["advisorEmail"]=="qa.advisor@example.invalid"
    teacher=s.call("GET","/api/academic/teachers/me/profile",role="assigned")
    assert teacher["originalEmail"]=="qa.advisor@example.invalid" and teacher["facultyName"]=="Khoa Kiểm thử"
    s.reject("GET","/api/academic/teachers/me/profile",role="new",statuses=(403,))
    assert s.call("GET","/api/requests",role="unassigned")==[]
    print("PASS directory login, leading zeros, class and original email, unassigned teacher, existing demo roles",flush=True)

    def create(role="student", start=None, form=None):
        start=start or (datetime.now(VN)+timedelta(minutes=90)).replace(second=0,microsecond=0)
        end=start+timedelta(minutes=45)
        # Distinct rooms keep FIFO and availability tests independent.
        key=uuid4().hex[:10]
        room=int(sql(f"insert into rooms(id,name,building,capacity) values ({100000+int(key,16)},'QA-CANCEL-{key}','QA',75) returning id"))
        return s.call("POST","/api/requests",dict(roomId=room,attendees=20,
            purpose="Kiểm thử V25 với dữ liệu tổng hợp "+key,
            startAt=start.isoformat(),endAt=end.isoformat(),idempotencyKey=str(uuid4()),bookingMode="SINGLE_DAY",
            representative=form or {"type":"CLASS"}),role=role)

    def wait(assertion):
        deadline=time.monotonic()+args.timeout
        while time.monotonic()<deadline:
            if assertion():
                return
            time.sleep(.25)
        raise AssertionError("Timed out waiting for a committed workflow outcome")

    def await_state(rid,state,role="student"):
        wait(lambda:s.detail(rid,role)["status"]==state)

    def cancel(rid,role="student",op=None,expected=200):
        return s.call("POST",f"/api/requests/{rid}/cancel",dict(operationId=op or str(uuid4())),role=role,expected=expected)

    def audit(rid):
        return sql(f"select action||':'||coalesce(reason,'NULL') from booking_audit where request_id={rid} and action like 'STUDENT_CANCELLED%'")

    def confirm_as_directory_teacher(rid):
        await_state(rid,"PENDING_CONFIRMATION","new")
        token=s.confirmation(rid,"assigned")["confirmationToken"]
        s.call("POST",f"/api/requests/{rid}/confirm",dict(approved=True,token=token),role="assigned")
        await_state(rid,"PENDING_REVIEW","new")
        assert s.detail(rid,"new")["levelOneApproved"] is True
        cancel(rid,"new")

    confirm_as_directory_teacher(create("new")["id"])

    one=create("new")
    rid=one["id"]
    await_state(rid,"PENDING_CONFIRMATION","new")
    token=s.confirmation(rid,"assigned")["confirmationToken"]
    s.reject("GET",f"/api/requests/{rid}",role="other_student",statuses=(403,))
    cancel(rid,"other_student",expected=403)
    s.reject("POST",f"/api/requests/{rid}/confirm",dict(approved=True,token=token),role="wrong_advisor",statuses=(403,))
    op=str(uuid4())
    with ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(lambda _:cancel(rid,"new",op=op),range(2)))
    assert all(r["status"]=="CANCELLED" for r in results)
    assert audit(rid)=="STUDENT_CANCELLED:NULL"
    assert sql(f"select count(*) from confirmation_tokens where request_id={rid} and not revoked and used_at is null")=="0"
    wait(lambda:sql(f"select count(*) from workflow_commands where request_id={rid} and command_type='CANCEL' and processed_at is not null")=="1")
    s.reject("POST",f"/api/requests/{rid}/confirm",dict(approved=True,token=token),role="assigned",statuses=(409,))
    notices=s.outbox(rid,"new")
    assert len(notices)==1 and "đã được hủy thành công" in notices[0]["body"] and "Thời điểm hủy" in notices[0]["body"]
    print("PASS cancel pending L1, ownership and assigned token, parallel replays, NULL reason, one mail, P1 command",flush=True)

    # One directory teacher serves both a class and an explicitly assigned research group.
    teacher=s.users["assigned"]["id"]
    student=s.users["new"]["id"]
    group_name="Nhóm QA V25 "+uuid4().hex[:8]
    route=int(sql(f"""insert into organizations(name,type,approver_id,confirmer_role)
                    values ('{group_name}','OTHER',{teacher},'Giảng viên phụ trách') returning id"""))
    sql(f"insert into organization_members values ({route},{student},true)")
    group_form=dict(type="OTHER",groupName=group_name,signerName="Giảng viên Tổng hợp",
        signerEmail="qa.advisor@example.invalid",signerRole="Giảng viên phụ trách")
    confirm_as_directory_teacher(create("new",form=group_form)["id"])
    group=create("new",form=group_form)
    assert group["approverId"]==teacher
    await_state(group["id"],"PENDING_CONFIRMATION","new")
    assert s.confirmation(group["id"],"assigned")["confirmationToken"]

    confirm_path=f"/api/requests/{group['id']}/confirm"
    group_token=s.confirmation(group["id"],"assigned")["confirmationToken"]
    with ThreadPoolExecutor(max_workers=2) as pool:
        race=[pool.submit(cancel,group["id"],"new"),pool.submit(s.call,"POST",confirm_path,
            dict(approved=True,token=group_token),"assigned",(202,409))]
        assert race[0].result()["status"]=="CANCELLED"
        race[1].result()
    print("PASS one teacher assigned to class and group; concurrent confirmation cannot restore cancelled request",flush=True)

    review=create()
    s.confirm(review["id"])
    with ThreadPoolExecutor(max_workers=2) as pool:
        race=[pool.submit(cancel,review["id"]),pool.submit(s.call,"POST",f"/api/requests/{review['id']}/review",
            dict(approved=True),"pdt",(202,409))]
        assert race[0].result()["status"]=="CANCELLED"
        race[1].result()
    assert s.active_calendar(review["id"])==[]
    print("PASS cancel pending PDT or racing approval, no active reservation",flush=True)

    approved=create()
    s.confirm(approved["id"])
    s.approve(approved["id"])
    id_approved=approved["id"]
    session=s.detail(id_approved)["sessions"][0]["id"]
    wait(lambda:sql(f"select process_key is not null from booking_handovers where session_id={session}")=="t")
    assert s.active_calendar(id_approved)
    revision=s.call("PATCH",f"/api/requests/{id_approved}",s.form())
    await_state(revision["id"],"PENDING_CONFIRMATION")
    assert cancel(id_approved)["status"]=="CANCELLED"
    assert s.detail(revision["id"])["status"]=="CANCELLED"
    assert not s.outbox(revision["id"],"student")
    assert audit(revision["id"])=="STUDENT_CANCELLED:NULL"
    wait(lambda:sql(f"select result_published from booking_handovers where session_id={session}")=="t")
    assert s.active_calendar(id_approved)==[]
    assert sql(f"select status from booking_handovers where session_id={session}")=="WITHDRAWN"
    print("PASS cancel approved reservation before P2 window, broker process withdrawn and exact room released",flush=True)

    boundary=create()
    s.confirm(boundary["id"])
    s.approve(boundary["id"])
    boundary_session=s.detail(boundary["id"])["sessions"][0]["id"]
    assert s.detail(boundary["id"])["studentCancellableSessions"]==[boundary_session]
    # Move only this synthetic P2 window to its exact opening boundary.
    sql(f"update booking_handovers set opens_at=clock_timestamp() where session_id={boundary_session}")
    cancel(boundary["id"],expected=409)

    near=create(start=datetime.now(VN)+timedelta(minutes=8))
    s.confirm(near["id"])
    s.approve(near["id"])
    near_id=near["id"]
    detail=s.detail(near_id)
    session=detail["sessions"][0]["id"]
    assert detail["studentCancellableSessions"]==[]
    staff_path=f"/api/handovers/{session}/actions"
    with ThreadPoolExecutor(max_workers=2) as pool:
        race=[pool.submit(cancel,near_id,expected=409),pool.submit(s.call,"POST",staff_path,
            dict(operationId=str(uuid4()),type="RECEIVE",roomId=near["roomId"],recipientCode="SV-DEMO-01",
                inspection=P2_CHECK),"staff")]
        race[0].result()
        assert race[1].result()["status"] in ("HANDED_OVER","IN_USE")
    cancel(near_id,expected=409)
    assert s.active_calendar(near_id)
    print("PASS open P2 window and staff handover block student cancellation, reservation retained",flush=True)

    if args.p4_report:
        multi=json.loads(Path(args.p4_report).read_text())["multi"]
        rid,played=multi["request"],multi["id"]
        earlier=sql(f"select md5(row_to_json(p)::text) from room_use_sessions p where session_id={played}")
        assert earlier
        detail=s.detail(rid)
        remaining=detail["studentCancellableSessions"]
        assert len(remaining)==1 and played not in remaining and not detail.get("completedAt")
        op=str(uuid4())
        result=cancel(rid,op=op)
        assert result["status"]=="APPROVED" and result["completedAt"]
        assert cancel(rid,op=op)["status"]=="APPROVED"
        assert earlier==sql(f"select md5(row_to_json(p)::text) from room_use_sessions p where session_id={played}")
        mails=[m for m in s.outbox(rid,"student") if "hủy một số lượt" in m["subject"]]
        assert len(mails)==1 and "Bạn đã hủy các lượt sau" in mails[0]["body"]
        print("PASS partial multi-day cancellation, original completed usage and one accurate email",flush=True)

    clone=s.form()
    clone["purpose"]="Tổng hợp V25 đăng ký lại sau hủy"
    new=s.call("PATCH",f"/api/requests/{id_approved}?reapply=true",clone)
    assert new["id"]!=id_approved and s.detail(id_approved)["status"]=="CANCELLED"
    if args.report:
        Path(args.report).write_text(json.dumps(dict(cancelled=id_approved,reapply=new["id"],session=detail["sessions"][0]["id"])))
    print("PASS reapply after student cancellation creates an independent workflow",flush=True)


if __name__=="__main__":
    p=ArgumentParser()
    p.add_argument("--base-url",default="http://localhost:18303")
    p.add_argument("--compose-wrapper",required=True)
    p.add_argument("--p4-report")
    p.add_argument("--report")
    p.add_argument("--timeout",type=int,default=35)
    run(p.parse_args())
