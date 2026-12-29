"""Centralized SMTP acceptance using synthetic accounts and the local test sink."""
from argparse import ArgumentParser
from email import policy
from email.parser import BytesParser
from pathlib import Path
from uuid import uuid4
import json
import subprocess
import time

from api_p1 import Suite

GUIDANCE = "Bạn vui lòng truy cập StudentHub Demo, điều chỉnh đơn đăng ký và gửi lại yêu cầu để được xem xét."


def run(args):
    compose=[args.compose_wrapper]
    config=json.loads(subprocess.check_output(compose+["config","--format","json"],text=True))
    env=config["services"]["backend"]["environment"]
    assert config["name"].endswith("-qa") and env["SMTP_HOST"]=="sink"
    assert env["EMAIL_MODE"]=="SMTP" and env["SMTP_LOCAL_TEST"]=="true"
    capture=Path(args.capture)
    seen=set(capture.glob("*.eml"))

    s=Suite(args)
    s.login_all()
    s.init_data()

    def mail(request,actor,kind):
        deadline=time.monotonic()+args.timeout
        while time.monotonic()<deadline:
            items=[m for m in s.outbox(request["id"],actor) if kind in m["subject"]]
            if items:
                item=items[-1]
                if args.blocked and item["status"]=="BLOCKED":
                    assert "NOT_CONFIGURED" in item["lastError"]
                    assert set(capture.glob("*.eml"))==seen
                    return item,None
                if item["status"]=="SENT":
                    for path in set(capture.glob("*.eml"))-seen:
                        msg=BytesParser(policy=policy.default).parsebytes(path.read_bytes())
                        if item["subject"]!=str(msg["Subject"]):
                            continue
                        envelope=path.with_suffix(".envelope")
                        if not envelope.exists():
                            continue
                        seen.add(path)
                        assert [x.addr_spec for x in msg["To"].addresses]==[env["SMTP_TEST_RECIPIENT"]]
                        assert not msg["Cc"] and not msg["Bcc"]
                        assert envelope.read_text().splitlines()==[env["SMTP_TEST_RECIPIENT"]]
                        assert "text/html" in {part.get_content_type() for part in msg.walk()}
                        return item,msg.get_body(preferencelist=("plain",)).get_content()
            time.sleep(.25)
        raise AssertionError(f"Expected delivery state for {kind}")

    request=s.create()
    confirmation,body=mail(request,"advisor","Yêu cầu xác nhận đăng ký")
    if args.blocked:
        print("PASS invalid centralized destination blocks mail with no SMTP fallback")
        return
    assert f'[CVHT][{s.users["advisor"]["fullName"]}]' in confirmation["subject"]
    assert body.startswith(f'Kính gửi thầy/cô {s.users["advisor"]["fullName"]},')
    assert s.users["student"]["fullName"] in body and "Mã sinh viên" in body
    token=confirmation["confirmationToken"]
    s.reject("POST",f"/api/requests/{request['id']}/confirm",dict(token=token,approved=False,reason="QA sai tài khoản"),
        role="club",statuses=(403,))
    s.confirm(request["id"],approved=False,reason="Lý do tổng hợp: lịch lớp thay đổi",token=token)
    rejected,body=mail(request,"student","Kết quả xác nhận")
    assert f'[Sinh viên][{s.users["student"]["fullName"]}]' in rejected["subject"]
    assert body.startswith(f'Chào bạn {s.users["student"]["fullName"]},')
    assert body.count(GUIDANCE)==1 and "đã từ chối xác nhận" in body and "lịch lớp thay đổi" in body
    print("PASS recipient personalization, single To/envelope, retained HTML and scoped confirmation token",flush=True)

    cancelled=s.create()
    s.wait_status(cancelled["id"],"PENDING_CONFIRMATION")
    operation=str(uuid4())
    for _ in range(2):
        s.call("POST",f"/api/requests/{cancelled['id']}/cancel",dict(operationId=operation))
    cancel_subject="Yêu cầu mượn phòng đã được hủy"
    item,body=mail(cancelled,"student",cancel_subject)
    assert item["subject"]==f'[StudentHub Demo][Sinh viên][{s.users["student"]["fullName"]}] {cancel_subject}'
    assert "đã được hủy thành công" in body and "Thời điểm hủy" in body and body.count("nếu vẫn có nhu cầu sử dụng phòng.")==1
    assert sum(cancel_subject in m["subject"] for m in s.outbox(cancelled["id"],"student"))==1
    print("PASS cancelled once with exact personalized subject, actual cancellation time and one email",flush=True)

    review_expiry=s.create()
    s.confirm(review_expiry["id"])
    database=config["services"]["postgres"]["environment"]["POSTGRES_DB"]
    subprocess.run(compose+["exec","-T","postgres","psql","-Xq","-v","ON_ERROR_STOP=1",
        "-U","studenthub","-d",database,"-c",
        f"update booking_requests set pdt_overdue_at=now() where id={review_expiry['id']}"],check=True)
    _,body=mail(review_expiry,"student","Quá hạn xét duyệt")
    assert body.count(GUIDANCE)==1 and "thời hạn xét duyệt của Phòng Đào tạo" in body
    assert "điều chỉnh thời gian" not in body
    print("PASS actual review expiry and canonical guidance",flush=True)

    expiry=s.create()
    old,_=mail(expiry,"advisor","Yêu cầu xác nhận đăng ký")
    expired,body=mail(expiry,"student","Quá hạn xác nhận")
    assert body.count(GUIDANCE)==1 and "thời hạn xác nhận cấp 1" in body
    s.reject("POST",f"/api/requests/{expiry['id']}/confirm",dict(token=old["confirmationToken"],approved=True),
        role="advisor",statuses=(409,))
    print("PASS actual Camunda confirmation expiry, canonical guidance and old token revoked",flush=True)


if __name__=="__main__":
    p=ArgumentParser()
    p.add_argument("--compose-wrapper",required=True)
    p.add_argument("--capture",required=True)
    p.add_argument("--base-url",default="http://localhost:18673")
    p.add_argument("--timeout",type=int,default=85)
    p.add_argument("--blocked",action="store_true")
    run(p.parse_args())
