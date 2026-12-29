"""Run on the 2D synthetic dataset with SMTP routed to smtp_sink.py. Never run on real data."""
import argparse
from datetime import timedelta
from email import policy
from email.parser import BytesParser
from pathlib import Path
import subprocess
import time
from urllib.parse import urlencode
from uuid import uuid4

from api_p1 import Suite


def run(args):
    compose = ["docker","compose","-f",args.compose_file]

    def sql(value):
        return subprocess.check_output(compose + ["exec","-T","postgres","psql","-XqAt","-U","studenthub",
                                       "-v","ON_ERROR_STOP=1","-c",value], text=True).strip()

    assert sql("select count(*) from academic_students where is_demo and student_code='SH-DEMO-SV01'") == "1"
    assert sql("select count(*) from academic_students where not is_demo and full_name<>'Sinh viên giả lập'") == "0"
    assert sql("select count(*) from rooms where name not like 'Phòng thử %'") == "0"
    assert sql("select count(*) from email_outbox where not smtp_requested") != "0"
    suite = Suite(args)
    suite.login_all()
    assert suite.call("GET","/api/time-policy")["reviewAllowedNow"]
    users = suite.users
    addresses = dict(student="student",advisor="advisor",club="club",pdt="pdt")

    def set_address(role, name):
        value = "NULL" if name is None else f"'{name}@example.invalid'"
        sql(f"update users set notification_email={value} where id={int(users[role]['id'])}")

    def create(rep, mode="SINGLE_DAY"):
        start, end = suite.slot()
        if mode != "SINGLE_DAY":
            start += timedelta(days=(7-start.weekday())%7)
            end = start + timedelta(days=2,hours=1)
            suite.slot_index += 8
        options = dict(bookingMode=mode,startAt=start.isoformat(),endAt=end.isoformat(),attendees=30)
        rooms = suite.call("GET","/api/rooms?"+urlencode(dict(options,recommend="true")))
        return suite.create(dict(options,representative=rep, roomId=rooms[0]["id"],
                                 purpose="SMTP thử nội dung tiếng Việt <b>ký tự</b>",idempotencyKey=str(uuid4())))

    def delivery(request, role, status, *, confirmation=True, phrase=None):
        target = time.monotonic() + args.timeout
        while time.monotonic() < target:
            for row in suite.outbox(request,role):
                if (bool(row.get("confirmationToken")) == confirmation and row["status"]==status
                    and (not phrase or phrase in row["body"])):
                    return row
            time.sleep(.4)
        raise AssertionError(f"Missing SMTP state {status} for request {request}, role {role}")

    def inbox(address, code):
        messages = []
        for path in Path(args.capture).glob("*.eml"):
            message = BytesParser(policy=policy.default).parsebytes(path.read_bytes())
            if str(message["To"]) == address and code in str(message["Subject"]):
                messages.append(message)
        return messages

    class_rep = dict(type="CLASS")
    for role,name in addresses.items():
        set_address(role,name)
    try:
        for rep, mode, role in [
            (class_rep,"SINGLE_DAY","advisor"),
            (dict(type="CLUB",clubId=900001,signerName="Chủ nhiệm CLB Demo",
                  signerEmail="clb.demo@vnu.edu.vn"),"CONSECUTIVE_DAYS","club"),
            (dict(type="OTHER",groupName="Nhóm học tập Demo",signerName="Cố vấn Demo",
                  signerRole="Phụ trách nhóm",signerEmail="cvht.demo@vnu.edu.vn"),"DAILY_WINDOW","advisor"),
        ]:
            record = create(rep,mode)
            rid, code = record["id"],record["code"]
            mail = delivery(rid,role,"SENT")
            assert mail["smtpSentAt"] and mail["attempts"] == 1
            messages = inbox(mail["toEmail"],code)
            assert len(messages)==1
            html = messages[0].get_body(preferencelist=("html",)).get_content()
            plain = messages[0].get_body(preferencelist=("plain",)).get_content()
            assert "Mở trang xác nhận yêu cầu" in html
            assert "Mã yêu cầu" in plain and "Hạn xác nhận" in plain and "Phòng thử " in plain
            assert "/confirm/"+str(rid)+"#token="+mail["confirmationToken"] in plain
            assert "&lt;b&gt;ký tự&lt;/b&gt;" in html
            assert plain.count("\n- ") == (1 if mode=="SINGLE_DAY" else 3)
            invalid = dict(approved=True,token="wrong")
            suite.reject("POST",f"/api/requests/{rid}/confirm",invalid,role=role,statuses=(400,))
            wrong_role = "club" if role=="advisor" else "advisor"
            suite.reject("POST",f"/api/requests/{rid}/confirm",dict(approved=True,token=mail["confirmationToken"]),
                         role=wrong_role,statuses=(403,))
            suite.confirm(rid,role=role,token=mail["confirmationToken"])
            assert not suite.outbox(rid,"pdt")
            assert any(row["requestId"] == rid and "xét duyệt cấp 2" in row["message"]
                       for row in suite.call("GET","/api/notifications",role="pdt"))
            suite.approve(rid)
            delivered = delivery(rid,"student","SENT",confirmation=False,phrase="đã được phê duyệt")
            assert any("đã được phê duyệt" in msg.get_body(preferencelist=("plain",)).get_content()
                       for msg in inbox(delivered["toEmail"],code))
            suite.cancellation(rid)
            print(f"PASS SMTP delivery and confirmation/approval for {rep['type']} · {mode}",flush=True)

        for name,status,expected_attempts,reason,inbox_count in [
            (None,"BLOCKED",1,"RECIPIENT_NOT_ALLOWED",0),
            ("unlisted","BLOCKED",1,"RECIPIENT_NOT_ALLOWED",0),
            ("permanent-advisor","FAILED",1,"SMTP_REJECTED",0),
            ("temporary-advisor","SENT",2,None,1),
            ("uncertain-advisor","UNCERTAIN",1,"SMTP_ACCEPTANCE_UNKNOWN",1),
        ]:
            set_address("advisor",name)
            record = create(class_rep)
            row = delivery(record["id"],"advisor",status)
            assert (row["attempts"],row["lastError"]) == (expected_attempts,reason),row["lastError"]
            assert len(inbox(row["toEmail"],record["code"])) == inbox_count
            suite.reject("POST",f"/api/outbox/{row['id']}/retry",{},role="advisor",statuses=(409,))
            suite.cancellation(record["id"])
            print(f"PASS SMTP outcome {status}, {name or 'unset'}",flush=True)

        # A fresh queued row is skipped when its token is revoked before the claim.
        set_address("advisor","advisor")
        record = create(class_rep)
        rid = record["id"]
        delivered = delivery(rid,"advisor","SENT")
        suite.cancellation(rid)
        sql(f"""insert into email_outbox(request_id,recipient_user_id,to_email,subject,body,confirmation_token,
                    expires_at,delivery_key,smtp_requested,status,attempts)
                select request_id,recipient_user_id,to_email,subject,body,confirmation_token,expires_at,
                    'smtp-revoked-test:'||id,true,'PENDING',0 from email_outbox where id={int(delivered['id'])}""")
        inactive = delivery(rid,"advisor","BLOCKED")
        assert inactive["lastError"] == "CONFIRMATION_LINK_INACTIVE"
        assert sum(str(message["Subject"]) == delivered["subject"]
                   for message in inbox(delivered["toEmail"],record["code"])) == 1
        assert sql("select count(*) from email_outbox where not smtp_requested and smtp_sent_at is not null") == "0"
        def clone_with_state(key, state, user):
            return int(sql(f"""insert into email_outbox(request_id,recipient_user_id,to_email,subject,body,
                        delivery_key,smtp_requested,status,attempts,smtp_claimed_at)
                    select e.request_id,u.id,'advisor@example.invalid',e.subject,e.body,
                        '{key}:'||e.id,true,'{state}',1,now()-interval '3 minutes'
                    from email_outbox e cross join users u
                    where e.id={int(delivered['id'])} and u.email='{user}' returning id""").splitlines()[0])

        out_of_scope = clone_with_state("smtp-foreign-recipient-test","PENDING","member.demo@vnu.edu.vn")
        rejected = delivery(rid,"member","BLOCKED",confirmation=False)
        assert rejected["id"] == out_of_scope and rejected["lastError"] == "DEMO_SCOPE_OR_ADDRESS_NOT_CONFIGURED"
        interrupted = clone_with_state("smtp-abandoned-test","SENDING","cvht.demo@vnu.edu.vn")
        unknown = delivery(rid,"advisor","UNCERTAIN",confirmation=False)
        assert unknown["id"] == interrupted and unknown["lastError"] == "SMTP_WORKER_INTERRUPTED"
        assert sum(str(message["Subject"]) == delivered["subject"]
                   for message in inbox(delivered["toEmail"],record["code"])) == 1
        print("PASS revoked links, historical rows, recipient scope and abandoned claims",flush=True)
    finally:
        suite.cleanup()
        for role in addresses:
            set_address(role,None)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compose-file",required=True)
    parser.add_argument("--capture",required=True)
    parser.add_argument("--base-url",default="http://localhost:8080")
    parser.add_argument("--timeout",type=float,default=60)
    run(parser.parse_args())
