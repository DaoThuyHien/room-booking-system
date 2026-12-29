#!/usr/bin/env python3
"""Black-box P1 checks against real Spring Boot/PostgreSQL/Camunda services.

Run normal checks: python tests/integration/api_p1.py
Run accelerated real BPMN timers separately: python tests/integration/api_p1.py --timers
Only synthetic demo data is created; no existing rows are deleted or rewritten.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import sys
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import uuid


VN = timezone(timedelta(hours=7))
PASSWORD = "Demo@123456"
EMAILS = {
    "student": "demo@vnu.edu.vn",
    "advisor": "cvht.demo@vnu.edu.vn",
    "club": "clb.demo@vnu.edu.vn",
    "pdt": "pdt.demo@vnu.edu.vn",
}


class ApiError(AssertionError):
    def __init__(self, status, body):
        self.status = status
        self.body = body
        super().__init__(f"HTTP {status}: {body}")


class Suite:
    def __init__(self, args):
        self.args = args
        self.base = args.base_url.rstrip("/")
        self.tokens = {}
        self.users = {}
        self.run_id = uuid.uuid4().hex[:10]
        self.slot_offset_days = 14 + int(self.run_id[:4], 16) % 250
        self.created = []
        self.results = []
        self.slot_index = 0

    def call(self, method, path, data=None, role="student", expected=None):
        headers = {"Accept": "application/json"}
        if role:
            headers["Authorization"] = "Bearer " + self.tokens[role]
        if data is not None:
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(
            self.base + path,
            data=None if data is None else json.dumps(data).encode("utf-8"),
            headers=headers,
            method=method,
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as response:
                status = response.status
                raw = response.read().decode("utf-8")
        except urllib.error.HTTPError as error:
            status = error.code
            raw = error.read().decode("utf-8")
        try:
            body = json.loads(raw) if raw else None
        except json.JSONDecodeError:
            body = raw[:1000]
        if expected is not None:
            choices = (expected,) if isinstance(expected, int) else expected
            assert status in choices, f"{method} {path}: expected {choices}, HTTP {status}: {body}"
        elif status >= 400:
            raise ApiError(status, body)
        return body

    def reject(self, method, path, data=None, role="student", statuses=(400, 401, 403, 404, 409, 410, 422)):
        return self.call(method, path, data, role, expected=statuses)

    def check(self, name, function):
        started = time.monotonic()
        try:
            function()
            result = {"name": name, "status": "PASS", "seconds": round(time.monotonic() - started, 2)}
            print(f"PASS {name}", flush=True)
        except Exception as error:
            result = {"name": name, "status": "FAIL", "seconds": round(time.monotonic() - started, 2), "error": str(error)}
            print(f"FAIL {name}: {error}", flush=True)
            if self.args.verbose:
                traceback.print_exc()
        self.results.append(result)

    def login_all(self):
        for role, email in EMAILS.items():
            data = self.call("POST", "/api/auth/login", {"email": email, "password": PASSWORD}, role=None)
            assert data["token"] and data["user"]["email"] == email
            self.tokens[role] = data["token"]
            self.users[role] = data["user"]
            assert self.call("GET", "/api/auth/me", role=role)["id"] == data["user"]["id"]
        student = self.users["student"]
        assert student["fullName"] == "Sinh viên Demo" and student["userCode"] == "SV-DEMO-01"
        assert student["role"] == "STUDENT"
        member = self.call("POST", "/api/auth/login", {"email": "member.demo@vnu.edu.vn", "password": PASSWORD}, role=None)
        self.tokens["member"] = member["token"]
        self.reject("POST", "/api/auth/login", {"email": EMAILS["student"], "password": "wrong-password"}, role=None, statuses=(400, 401))
        self.reject("GET", "/api/requests", role=None, statuses=(401, 403))

    def init_data(self):
        self.organizations = self.call("GET", "/api/organizations")
        self.class_org = next(item for item in self.organizations if item["type"] == "CLASS")
        self.club_org = next(item for item in self.organizations if item["type"] == "CLUB" and item.get("clubId") is not None)
        self.other_org = next(item for item in self.organizations if item["type"] == "OTHER" and item["approverId"] == self.users["advisor"]["id"])
        assert self.class_org["approverId"] == self.users["advisor"]["id"]
        assert self.club_org["approverId"] == self.users["club"]["id"]

    def representation(self, org):
        if org["type"] == "CLASS":
            return {"type": "CLASS"}
        signer = dict(signerName=org["approverName"], signerEmail=org["approverEmail"])
        if org["type"] == "CLUB":
            return dict(type="CLUB", clubId=org.get("clubId") or 1, **signer)
        return dict(type="OTHER", groupName=org["name"], signerRole=org.get("confirmerRole") or "Phụ trách nhóm", **signer)

    def slot(self):
        # Separate dates avoid conflicts with previous runs and other cases.
        day = datetime.now(VN).date() + timedelta(days=self.slot_offset_days + self.slot_index)
        self.slot_index += 1
        while day.weekday() == 6:
            day += timedelta(days=1)
            self.slot_index += 1
        start = datetime.combine(day, datetime.min.time(), VN).replace(hour=10)
        return start, start + timedelta(hours=1)

    def form(self, org=None, slot=None, room_id=None, attendees=20):
        org = org or self.class_org
        start, end = slot or self.slot()
        query = urllib.parse.urlencode({"startAt": start.isoformat(), "endAt": end.isoformat(), "attendees": attendees})
        rooms = self.call("GET", "/api/rooms?" + query)
        if room_id is None:
            room = next((room for room in rooms if room.get("available") and room["capacity"] >= attendees), None)
            assert room is not None, f"No free room for synthetic slot {start}"
            room_id = room["id"]
        return {
            "representative": self.representation(org),
            "roomId": room_id,
            "purpose": "Kiểm thử P1 " + self.run_id,
            "startAt": start.isoformat(),
            "endAt": end.isoformat(),
            "attendees": attendees,
            "idempotencyKey": str(uuid.uuid4()),
        }

    def create(self, form=None, org=None):
        form = form or self.form(org)
        data = self.call("POST", "/api/requests", form)
        assert data["id"] and data["code"]
        self.created.append(data["id"])
        return data

    def detail(self, request_id, role="student"):
        return self.call("GET", f"/api/requests/{request_id}", role=role)

    def calendar(self, request_id=None, room_id=None):
        query = "?" + urllib.parse.urlencode({"roomId": room_id}) if room_id is not None else ""
        rows = self.call("GET", "/api/calendar" + query, role="pdt")
        if request_id is not None:
            rows = [row for row in rows if row.get("bookingId") == request_id]
        return rows

    def active_calendar(self, request_id):
        return [row for row in self.calendar(request_id) if row.get("status") == "ACTIVE"]

    def amendment_lookup(self, request_id, form):
        query = urllib.parse.urlencode({"startAt": form["startAt"], "endAt": form["endAt"], "attendees": form["attendees"], "revisionOfId": request_id})
        rooms = self.call("GET", "/api/rooms?" + query)
        current_room = next(room for room in rooms if room["id"] == form["roomId"])
        assert current_room["available"], "Authorized amendment lookup did not exclude its own preserved occupation"
        self.reject("GET", "/api/rooms?" + query, role="member", statuses=(403, 404))
        self.reject("GET", "/api/rooms?" + query, role="pdt", statuses=(403,))

    def wait_status(self, request_id, statuses, timeout=None, role="student"):
        if isinstance(statuses, str):
            statuses = (statuses,)
        deadline = time.monotonic() + (timeout or self.args.timeout)
        data = None
        while time.monotonic() < deadline:
            data = self.detail(request_id, role)
            if data["status"] in statuses:
                return data
            if data["status"] in {"REJECTED", "EXPIRED", "REVIEW_EXPIRED", "CANCELLED", "CONFLICT"} and data["status"] not in statuses:
                raise AssertionError(f"Request {request_id} ended unexpectedly: {data['status']}")
            time.sleep(0.4)
        raise AssertionError(f"Request {request_id}: expected {statuses}, last {data}")

    def outbox(self, request_id, role):
        return [item for item in self.call("GET", "/api/outbox", role=role) if item.get("requestId") == request_id]

    def confirmation(self, request_id, role="advisor", exclude=None):
        deadline = time.monotonic() + self.args.timeout
        while time.monotonic() < deadline:
            rows = self.outbox(request_id, role)
            matches = [row for row in rows if row.get("confirmationToken") and row["confirmationToken"] != exclude]
            if matches:
                return max(matches, key=lambda row: row["id"])
            time.sleep(0.25)
        raise AssertionError(f"No confirmation token visible to {role} for {request_id}")

    def confirm(self, request_id, role="advisor", approved=True, reason="", token=None):
        self.wait_status(request_id, "PENDING_CONFIRMATION")
        if token is None:
            token = self.confirmation(request_id, role)["confirmationToken"]
        self.call("POST", f"/api/requests/{request_id}/confirm", {"token": token, "approved": approved, "reason": reason}, role=role)
        return self.wait_status(request_id, "PENDING_REVIEW" if approved else "REJECTED")

    def approve(self, request_id):
        self.call("POST", f"/api/requests/{request_id}/review", {"approved": True, "reason": "Kiểm thử phê duyệt"}, role="pdt")
        return self.wait_status(request_id, "APPROVED")

    def cancellation(self, request_id):
        self.call("POST", f"/api/requests/{request_id}/cancel", {"reason": "Hủy dữ liệu kiểm thử " + self.run_id})
        return self.wait_status(request_id, "CANCELLED")

    def representative_rules(self):
        path="/api/academic/students/me"
        profile=self.call("GET",path)
        assert profile["classCode"]=="K71-DEMO" and profile["advisorEmail"]==self.users["advisor"]["email"]
        assert self.reject("GET",path,role="member",statuses=(404,))["code"]=="STUDENT_NOT_LINKED"
        club=self.representation(self.club_org)
        group=self.representation(self.other_org)
        form=self.form()
        for rep in [dict(club,clubId=9999),dict(club,clubId=2),dict(club,signerName=""),
                    dict(club,signerEmail="invalid"),dict(group,signerRole="Khác"),
                    dict(group,groupName="Nhóm khác"),dict(group,signerEmail=self.users["student"]["email"])]:
            self.reject("POST","/api/requests",dict(form,representative=rep),statuses=(400,403))
        injected=dict(type="CLASS",classCode="K00-OTHER",signerName="Tên khác",signerEmail="wrong@example.invalid")
        result=self.create(dict(form,representative=injected))
        assert (result["organizationName"],result["approverName"],result["approverEmail"])==(
            profile["classCode"],profile["advisorName"],profile["advisorEmail"])
        self.cancellation(result["id"])

    def rules(self):
        baseline = self.form()
        now = datetime.now(VN)
        soon = now + timedelta(hours=30)
        while soon.weekday() == 6:
            soon += timedelta(days=1)
        soon = soon.replace(hour=10, minute=0, second=0, microsecond=0)
        if soon - now >= timedelta(hours=48):
            soon -= timedelta(days=1)
        sunday = datetime.fromisoformat(baseline["startAt"])
        sunday += timedelta(days=(6 - sunday.weekday()) % 7)
        cases = {
            "48h": {"startAt": soon.isoformat(), "endAt": (soon + timedelta(hours=1)).isoformat()},
            "past": {"startAt": (now - timedelta(days=3)).isoformat(), "endAt": (now - timedelta(days=3) + timedelta(hours=1)).isoformat()},
            "Sunday": {"startAt": sunday.isoformat(), "endAt": (sunday + timedelta(hours=1)).isoformat()},
            "before07": {"startAt": datetime.fromisoformat(baseline["startAt"]).replace(hour=6).isoformat()},
            "after19": {"endAt": datetime.fromisoformat(baseline["endAt"]).replace(hour=20).isoformat()},
            "reverse": {"endAt": baseline["startAt"]},
            "crossDay": {"endAt": (datetime.fromisoformat(baseline["endAt"]) + timedelta(days=1)).isoformat()},
            "capacity": {"attendees": 5000},
            "zeroPeople": {"attendees": 0},
            "representation": {"organizationId": 999999},
            "wrongApprover": {"approverId": self.users["club"]["id"]},
            "missingPurpose": {"purpose": ""},
        }
        for name, changed in cases.items():
            data = dict(baseline, **changed, idempotencyKey=str(uuid.uuid4()))
            try:
                self.reject("POST", "/api/requests", data)
            except AssertionError as error:
                raise AssertionError(f"Server validation {name}: {error}") from error
        # A staff role cannot impersonate a submitting student.
        self.reject("POST", "/api/requests", baseline, role="pdt", statuses=(403,))
        self.reject("POST", "/api/requests", baseline, role="member", statuses=(400, 403, 404, 409))
        self.reject("GET", "/api/rooms?startAt=not-a-date&endAt=not-a-date&attendees=20", statuses=(400, 422))
        self.reject("GET", "/api/rooms?attendees=not-a-number", statuses=(400, 422))
        query = urllib.parse.urlencode({"startAt": baseline["startAt"], "endAt": baseline["endAt"], "attendees": 1})
        unavailable = [room for room in self.call("GET", "/api/rooms?" + query) if room.get("status") in ("LOCKED", "MAINTENANCE")]
        assert unavailable, "Seed data lacks locked/maintenance room for rule coverage"
        for room in unavailable:
            self.reject("POST", "/api/requests", dict(baseline, roomId=room["id"], attendees=1, idempotencyKey=str(uuid.uuid4())), statuses=(400, 409))
        calendars = self.calendar()
        for kind in ("TEACHING", "ROOM_CHANGE"):
            occupied = next((row for row in calendars if row.get("status") == "ACTIVE" and row.get("sourceType") == kind and datetime.fromisoformat(row["startAt"].replace("Z", "+00:00")) > now + timedelta(hours=48)), None)
            assert occupied, f"Missing future synthetic {kind} calendar for test coverage"
            occupied_form = dict(baseline, roomId=occupied["roomId"], startAt=occupied["startAt"], endAt=occupied["endAt"], attendees=1, idempotencyKey=str(uuid.uuid4()))
            self.reject("POST", "/api/requests", occupied_form, statuses=(400, 409))

    def successful_flow(self, org=None, role="advisor"):
        form = self.form(org)
        req = self.create(form)
        duplicate = self.call("POST", "/api/requests", form)
        assert duplicate["id"] == req["id"], "Idempotent submit created two requests"
        detail = self.wait_status(req["id"], "PENDING_CONFIRMATION")
        assert detail.get("processInstanceKey"), "Valid submission lacks actual Camunda process key"
        self.reject("GET", f"/api/requests/{req['id']}", role="member", statuses=(403, 404))
        self.reject("POST", f"/api/requests/{req['id']}/review", {"approved": True}, role="pdt", statuses=(400, 409))
        mail = self.confirmation(req["id"], role)
        token = mail["confirmationToken"]
        # Outbox must not disclose approver bearer-link tokens to students.
        assert all(not row.get("confirmationToken") for row in self.outbox(req["id"], "student"))
        self.reject("POST", f"/api/requests/{req['id']}/confirm", {"token": token, "approved": True}, statuses=(403,))
        other = "club" if role == "advisor" else "advisor"
        self.reject("POST", f"/api/requests/{req['id']}/confirm", {"token": token, "approved": True}, role=other, statuses=(403, 404))
        self.reject("POST", f"/api/requests/{req['id']}/confirm", {"token": "invalid-token", "approved": True}, role=role)
        self.confirm(req["id"], role=role, token=token)
        self.reject("POST", f"/api/requests/{req['id']}/confirm", {"token": token, "approved": True}, role=role, statuses=(400, 409, 410))
        self.reject("POST", f"/api/requests/{req['id']}/review", {"approved": True}, statuses=(403,))
        final = self.approve(req["id"])
        assert len(final.get("history", [])) >= 3, "Missing status audit trail"
        assert len(final.get("approvals", [])) >= 2, "Missing L1/PDT decision history"
        assert len(self.active_calendar(req["id"])) == 1, "Expected one active official occupation"
        # Duplicate final approval may return idempotent result or reject; neither may corrupt booking.
        self.call("POST", f"/api/requests/{req['id']}/review", {"approved": True}, role="pdt", expected=(200, 202, 400, 409))
        assert self.detail(req["id"])["status"] == "APPROVED"
        assert len(self.active_calendar(req["id"])) == 1, "Approval replay duplicated calendar"
        self.cancellation(req["id"])
        assert not self.active_calendar(req["id"]), "Approved cancellation did not release calendar"
        assert all(mail.get("confirmationToken") for mail in self.outbox(req["id"], role))
        results = self.outbox(req["id"], "student")
        assert any("Đặt phòng thành công" in mail["subject"] for mail in results)
        assert any("Yêu cầu mượn phòng đã được hủy" in mail["subject"] for mail in results)
        assert not self.outbox(req["id"], "pdt")

    def multi_form(self, mode):
        start, _ = self.slot()
        # A three-day Monday–Wednesday booking, with independent comparisons by day.
        start += timedelta(days=(7 - start.weekday()) % 7)
        self.slot_index += 8
        start = start.replace(hour=15)
        end = (start + timedelta(days=2)).replace(hour=10 if mode == "CONSECUTIVE_DAYS" else 16)
        form = self.form(slot=(start,start+timedelta(hours=1)))
        form.update(bookingMode=mode, endAt=end.isoformat())
        query = urllib.parse.urlencode({k: form[k] for k in ("bookingMode","startAt","endAt","attendees")})
        rooms = self.call("GET", "/api/rooms?" + query)
        form["roomId"] = next(room["id"] for room in rooms if room["available"])
        return form

    def multiple_days(self, mode):
        form = self.multi_form(mode)
        req = self.create(form)
        rid = req["id"]
        assert req["bookingMode"] == mode and len(req["sessions"]) == 3
        assert len({s["id"] for s in req["sessions"]}) == 3
        self.confirm(rid)
        # A later one-day request inside the envelope but outside the daily window can go first.
        if mode == "DAILY_WINDOW":
            early = datetime.fromisoformat(form["startAt"]) + timedelta(days=1,hours=-2)
            extra = self.create(dict(form,bookingMode="SINGLE_DAY",startAt=early.isoformat(),
                                     endAt=(early+timedelta(hours=1)).isoformat(),idempotencyKey=str(uuid.uuid4())))
            self.confirm(extra["id"])
            self.approve(extra["id"])
            self.cancellation(extra["id"])
        final = self.approve(rid)
        assert len(final["approvals"]) == 2
        committed = sorted((s["startAt"], s["endAt"]) for s in self.active_calendar(rid))
        assert committed == [(s["startAt"], s["endAt"]) for s in req["sessions"]]
        # An exact retry cannot create a second plan.
        assert req["sessions"] == self.call("POST", "/api/requests", form)["sessions"]
        self.cancellation(rid)
        assert not self.active_calendar(rid)

    def last_day_conflict(self):
        form = self.multi_form("DAILY_WINDOW")
        request_id = self.create(form)["id"]
        self.confirm(request_id)
        end = datetime.fromisoformat(form["endAt"])
        # Only the LAST session conflicts, by one minute of buffer.
        busy = end + timedelta(minutes=14)
        self.call("POST","/api/timetable-sync",{"roomId":form["roomId"],"title":"Lớp kiểm thử buổi cuối",
                  "externalKey":str(uuid.uuid4()),"startAt":busy.isoformat(),"endAt":(busy+timedelta(hours=1)).isoformat()},role="pdt")
        def available(candidate):
            query = urllib.parse.urlencode({k:candidate[k] for k in ("bookingMode","startAt","endAt","attendees")})
            return next(r["available"] for r in self.call("GET","/api/rooms?"+query) if r["id"] == form["roomId"])
        assert not available(form)
        assert available(dict(form,endAt=(end-timedelta(minutes=1)).isoformat()))
        self.reject("POST","/api/requests",dict(form,idempotencyKey=str(uuid.uuid4())),statuses=(409,))
        check = self.call("GET",f"/api/requests/{request_id}",role="pdt")["reviewAvailability"]
        assert check["status"] == "CONFLICT" and len(check["sessions"]) == 1
        assert check["sessions"][0]["occupations"][0]["bufferOnly"]
        assert "khoảng đệm 15 phút" in check["reason"]
        self.reject("POST",f"/api/requests/{request_id}/review",{"approved":True},role="pdt",statuses=(409,))
        self.call("POST",f"/api/requests/{request_id}/review",{"approved":False,"scheduleConflict":True},role="pdt",expected=202)
        self.wait_status(request_id,"REJECTED")
        assert not self.active_calendar(request_id)

    def rejections(self):
        req = self.create()
        self.wait_status(req["id"], "PENDING_CONFIRMATION")
        token = self.confirmation(req["id"])["confirmationToken"]
        self.reject("POST", f"/api/requests/{req['id']}/confirm", {"token": token, "approved": False, "reason": ""}, role="advisor", statuses=(400, 422))
        self.confirm(req["id"], approved=False, reason="Đơn cần bổ sung mục đích", token=token)
        revision = self.call("PATCH", f"/api/requests/{req['id']}", self.form())
        self.created.append(revision["id"])
        self.wait_status(revision["id"], "PENDING_CONFIRMATION")
        self.reject("POST", f"/api/requests/{revision['id']}/review", {"approved": True}, role="pdt", statuses=(400, 409))
        self.confirm(revision["id"])
        self.reject("POST", f"/api/requests/{revision['id']}/review", {"approved": False, "reason": ""}, role="pdt", statuses=(400, 422))
        self.call("POST", f"/api/requests/{revision['id']}/review", {"approved": False, "reason": "Lý do từ chối kiểm thử"}, role="pdt")
        self.wait_status(revision["id"], "REJECTED")
        second_revision = self.call("PATCH", f"/api/requests/{revision['id']}", self.form())
        self.created.append(second_revision["id"])
        self.wait_status(second_revision["id"], "PENDING_CONFIRMATION")
        assert self.confirmation(second_revision["id"])["confirmationToken"] != token
        self.confirm(second_revision["id"])
        self.approve(second_revision["id"])
        self.cancellation(second_revision["id"])

    def pending_cancel(self):
        req = self.create()
        self.wait_status(req["id"], "PENDING_CONFIRMATION")
        token = self.confirmation(req["id"])["confirmationToken"]
        self.cancellation(req["id"])
        self.reject("POST", f"/api/requests/{req['id']}/confirm", {"approved": True, "token": token}, role="advisor", statuses=(400, 409, 410))
        self.reject("POST", f"/api/requests/{req['id']}/review", {"approved": True}, role="pdt", statuses=(400, 409))

    def conflict_fifo(self):
        form = self.form()
        earlier = self.create(form)
        later = self.create(dict(form, idempotencyKey=str(uuid.uuid4())))
        self.confirm(earlier["id"])
        self.confirm(later["id"])
        self.reject("POST", f"/api/requests/{later['id']}/review", {"approved": True}, role="pdt", statuses=(400, 409))
        self.approve(earlier["id"])
        # A read and a rejected approval attempt leave the request pending.
        later_id=later["id"]
        detail=self.call("GET",f"/api/requests/{later_id}",role="pdt")
        check=detail["reviewAvailability"]
        assert check["status"]=="CONFLICT" and detail["status"]=="PENDING_REVIEW"
        assert not detail["levelTwoDecided"] and not check["sessions"][0]["occupations"][0]["bufferOnly"]
        self.reject("POST",f"/api/requests/{later_id}/review",{"approved":True},role="pdt",statuses=(409,))
        self.call("POST",f"/api/requests/{later_id}/review",{"approved":False,"scheduleConflict":True,
            "reason":"client must not determine this reason"},role="pdt",expected=202)
        result=self.wait_status(later_id,"REJECTED")
        assert any(a["level"]==2 and a["reason"]==check["reason"] for a in result["approvals"])
        mail=[m for m in self.call("GET","/api/outbox") if m["requestId"]==later_id]
        assert not any("Đặt phòng thành công" in m["subject"] for m in mail)
        rejection=[m for m in mail if "Kết quả xét duyệt" in m["subject"]]
        assert len(rejection)==1 and check["reason"] in rejection[0]["body"]
        assert not self.call("GET",f"/api/handovers?requestId={later_id}",role="pdt")
        assert self.detail(earlier["id"])["status"] == "APPROVED"
        assert len(self.active_calendar(earlier["id"])) == 1
        assert not self.active_calendar(later["id"])
        self.cancellation(earlier["id"])

    def buffer(self):
        form = self.form()
        req = self.create(form)
        self.confirm(req["id"])
        self.approve(req["id"])
        end = datetime.fromisoformat(form["endAt"])
        invalid = dict(form, startAt=(end + timedelta(minutes=14)).isoformat(), endAt=(end + timedelta(hours=1)).isoformat(), idempotencyKey=str(uuid.uuid4()))
        self.reject("POST", "/api/requests", invalid, statuses=(400, 409))
        valid = dict(form, startAt=(end + timedelta(minutes=15)).isoformat(), endAt=(end + timedelta(hours=1)).isoformat(), idempotencyKey=str(uuid.uuid4()))
        next_req = self.create(valid)
        self.cancellation(next_req["id"])
        self.cancellation(req["id"])

    def approved_revision(self):
        form = self.form()
        req = self.create(form)
        self.confirm(req["id"])
        self.approve(req["id"])
        self.amendment_lookup(req["id"], form)
        change = dict(form, purpose="Mục đích đã điều chỉnh " + self.run_id, idempotencyKey=str(uuid.uuid4()))
        revision = self.call("PATCH", f"/api/requests/{req['id']}", change)
        self.created.append(revision["id"])
        assert revision["id"] != req["id"], "Approved snapshot must remain separate from pending revision"
        assert self.detail(req["id"])["status"] in ("APPROVED", "REVISION_PENDING")
        assert len(self.active_calendar(req["id"])) == 1, "Revision prematurely released original calendar"
        self.wait_status(revision["id"], "PENDING_CONFIRMATION")
        # Old slot remains occupied throughout reapproval.
        self.reject("POST", "/api/requests", dict(form, idempotencyKey=str(uuid.uuid4())), statuses=(400, 409))
        self.confirm(revision["id"])
        self.approve(revision["id"])
        assert self.detail(revision["id"])["purpose"] == change["purpose"]
        assert not self.active_calendar(req["id"]), "Approved replacement left old occupation active"
        assert len(self.active_calendar(revision["id"])) == 1
        self.cancellation(revision["id"])

    def concurrent_finalize(self, multi=False):
        form = self.multi_form("DAILY_WINDOW") if multi else self.form()
        requests = [self.create(dict(form, idempotencyKey=str(uuid.uuid4()))) for _ in range(2)]
        for req in requests:
            self.confirm(req["id"])

        def review(req):
            try:
                return self.call("POST", f"/api/requests/{req['id']}/review", {"approved": True}, role="pdt")
            except ApiError as error:
                assert error.status in (400, 409), str(error)
                return {"blocked": error.status}

        with ThreadPoolExecutor(max_workers=2) as executor:
            list(executor.map(review, requests))
        self.wait_status(requests[0]["id"], "APPROVED")
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline:
            time.sleep(0.25)
        assert len(self.active_calendar(requests[0]["id"])) == (3 if multi else 1)
        assert not self.active_calendar(requests[1]["id"]), "Concurrent review inserted conflicting occupation"
        assert self.detail(requests[1]["id"])["status"] != "APPROVED"
        for req in requests:
            if self.detail(req["id"])["status"] in ("APPROVED", "PENDING_REVIEW"):
                self.cancellation(req["id"])

    def approved_revision_retry_chain(self):
        form = self.form()
        original = self.create(form)
        self.confirm(original["id"])
        self.approve(original["id"])
        first_form = dict(form, purpose="Điều chỉnh lần đầu " + self.run_id, idempotencyKey=str(uuid.uuid4()))
        first_revision = self.call("PATCH", f"/api/requests/{original['id']}", first_form)
        self.created.append(first_revision["id"])
        self.confirm(first_revision["id"])
        self.call("POST", f"/api/requests/{first_revision['id']}/review", {"approved": False, "reason": "Cần điều chỉnh lại nội dung"}, role="pdt")
        self.wait_status(first_revision["id"], "REJECTED")
        assert len(self.active_calendar(original["id"])) == 1
        self.amendment_lookup(first_revision["id"], form)
        retry_form = dict(form, purpose="Điều chỉnh sau khi bị từ chối " + self.run_id, idempotencyKey=str(uuid.uuid4()))
        retried_revision = self.call("PATCH", f"/api/requests/{first_revision['id']}", retry_form)
        self.created.append(retried_revision["id"])
        self.confirm(retried_revision["id"])
        self.approve(retried_revision["id"])
        assert not self.active_calendar(original["id"]), "Revision chain left original approved occupation active"
        assert not self.active_calendar(first_revision["id"])
        assert len(self.active_calendar(retried_revision["id"])) == 1
        self.cancellation(retried_revision["id"])

    def timetable_conflict_and_email_retry(self):
        form = self.form()
        req = self.create(form)
        self.confirm(req["id"])
        self.approve(req["id"])
        calendar_before = self.active_calendar(req["id"])
        sync = {"externalKey": "TEST-" + self.run_id, "roomId": form["roomId"], "title": "Lịch học mô phỏng xung đột " + self.run_id, "startAt": form["startAt"], "endAt": form["endAt"]}
        self.reject("POST", "/api/timetable-sync", sync, statuses=(403,))
        self.call("POST", "/api/timetable-sync", sync, role="pdt")
        self.call("POST", "/api/timetable-sync", sync, role="pdt")
        conflicts = self.call("GET", "/api/timetable-conflicts", role="pdt")
        matching = [row for row in conflicts if row.get("externalKey") == sync["externalKey"]]
        assert len(matching) == 1, f"Expected one idempotent staged timetable conflict, got {matching}"
        conflict_id = matching[0]["id"]
        assert matching[0]["status"] == "PENDING_RESOLUTION"
        assert self.detail(req["id"])["status"] == "APPROVED", "Timetable sync changed approved request"
        assert self.active_calendar(req["id"]) == calendar_before, "Timetable sync changed approved calendar"
        active = [row for row in self.calendar(room_id=form["roomId"]) if row.get("status") == "ACTIVE" and row.get("startAt") == calendar_before[0].get("startAt")]
        assert len(active) == 1, "Timetable sync accepted overlapping second active occupation"
        # Resolve by moving only the new teaching occurrence; the approved borrower keeps the room.
        query = urllib.parse.urlencode({"startAt": form["startAt"], "endAt": form["endAt"], "attendees": 1})
        alternative = next(room for room in self.call("GET", "/api/rooms?" + query, role="pdt") if room["available"] and room["id"] != form["roomId"])
        resolution = {"roomId": alternative["id"], "startAt": form["startAt"], "endAt": form["endAt"], "reason": "Phối hợp chuyển lịch học mẫu sang phòng khác " + self.run_id}
        resolution_path = f"/api/timetable-conflicts/{conflict_id}/resolve"
        self.reject("POST", resolution_path, resolution, statuses=(403,))
        self.reject("POST", resolution_path, dict(resolution, roomId=form["roomId"]), role="pdt", statuses=(400, 409))
        self.reject("POST", resolution_path, dict(resolution, reason=""), role="pdt", statuses=(400, 422))
        still_pending = next(row for row in self.call("GET", "/api/timetable-conflicts", role="pdt") if row["id"] == conflict_id)
        assert still_pending["status"] == "PENDING_RESOLUTION", "Invalid alternative changed conflict state"
        resolved = self.call("POST", resolution_path, resolution, role="pdt")
        assert resolved["status"] == "RESOLVED"
        assert resolved["resolvedBy"] == self.users["pdt"]["id"]
        assert resolved["resolvedAt"] and resolved["resolutionNote"] == resolution["reason"]
        duplicate = self.call("POST", resolution_path, resolution, role="pdt")
        assert duplicate["id"] == resolved["id"] and duplicate["status"] == "RESOLVED"
        self.reject("POST", resolution_path, dict(resolution, reason="Thay đổi sau khi đã chốt"), role="pdt", statuses=(409,))
        teaching = [row for row in self.calendar(room_id=alternative["id"]) if row.get("status") == "ACTIVE" and row.get("sourceType") == "TEACHING" and row.get("title") == sync["title"]]
        assert len(teaching) == 1, "Resolution or replay failed to create exactly one alternative teaching occurrence"
        assert teaching[0]["id"] == resolved["resolvedCalendarId"]
        assert self.detail(req["id"])["status"] == "APPROVED"
        assert self.active_calendar(req["id"]) == calendar_before, "Resolution modified original approved booking"
        assert not self.outbox(req["id"], "pdt"), "PDT should receive in-app notifications only"
        mails = self.outbox(req["id"], "student")
        assert mails, "No result/notification email in demo outbox"
        mail = mails[0]
        self.call("POST", f"/api/outbox/{mail['id']}/simulate-failure", {}, role="student")
        retried = self.call("POST", f"/api/outbox/{mail['id']}/retry", {}, role="student")
        assert retried["status"] == "DEMO_READY"
        assert retried["attempts"] == mail["attempts"] + 1
        assert self.detail(req["id"])["status"] == "APPROVED"
        assert len(self.active_calendar(req["id"])) == 1, "Email retry duplicated official occupation"
        self.cancellation(req["id"])

    def timers(self):
        req = self.create()
        self.wait_status(req["id"], "PENDING_CONFIRMATION")
        original = self.confirmation(req["id"])
        second = self.confirmation(req["id"], exclude=original["confirmationToken"])
        self.reject("POST", f"/api/requests/{req['id']}/confirm", {"approved": True, "token": original["confirmationToken"]}, role="advisor", statuses=(400, 409, 410))
        # Wait for initial link plus the two successive rotations.
        deadline = time.monotonic() + self.args.timeout
        while time.monotonic() < deadline:
            tokens = {row["confirmationToken"] for row in self.outbox(req["id"], "advisor") if row.get("confirmationToken")}
            if len(tokens) == 3:
                break
            time.sleep(0.25)
        else:
            raise AssertionError("Expected initial email and exactly two token rotations from Camunda timers")
        self.wait_status(req["id"], "EXPIRED")
        before = len(self.outbox(req["id"], "advisor"))
        time.sleep(2)
        assert len(self.outbox(req["id"], "advisor")) == before, "Reminder continued after confirmation deadline"
        assert self.detail(req["id"])["status"] == "EXPIRED"
        self.reject("POST", f"/api/requests/{req['id']}/review", {"approved": True}, role="pdt", statuses=(400, 409))

    def pdt_timer(self):
        req = self.create()
        self.confirm(req["id"])
        current = self.detail(req["id"])
        assert current["status"] == "PENDING_REVIEW"
        assert current["reviewStartedAt"] and current["pdtRemindAt"] and current["pdtOverdueAt"]
        assert current["pdtRemindAt"] < current["pdtOverdueAt"]
        assert not self.active_calendar(req["id"])
        policy = self.call("GET", "/api/time-policy")
        if not policy["reviewAllowedNow"]:
            for approved in (True,False):
                self.reject("POST", f"/api/requests/{req['id']}/review", {"approved":approved,"reason":"Kiểm thử ngoài giờ"}, role="pdt", statuses=(409,))
        self.cancellation(req["id"])

    def cleanup(self):
        errors = []
        for request_id in self.created:
            try:
                current = self.detail(request_id)
                if current["status"] in {"SUBMITTING", "PENDING_CONFIRMATION", "PENDING_REVIEW", "APPROVED", "REVISION_PENDING"}:
                    self.cancellation(request_id)
            except Exception as error:
                errors.append(f"{request_id}: {error}")
        assert not errors, "Could not cancel synthetic requests: " + "; ".join(errors)

    def run(self):
        self.check("Four real demo logins, identity, invalid credentials and authentication", self.login_all)
        if not all(role in self.tokens for role in EMAILS):
            return 1
        self.check("Authorized class and club data", self.init_data)
        if not hasattr(self, "class_org"):
            return 1
        if not self.args.timers:
            self.check("Directory-bound class, club and group permissions and snapshots",self.representative_rules)
        if self.args.timers:
            self.check("Camunda timers rotate links twice and expire without automatic approval", self.timers)
            self.check("PDT working-clock deadlines persist; outside-hours decisions rejected", self.pdt_timer)
        elif not self.call("GET", "/api/time-policy")["reviewAllowedNow"]:
            self.check("Backend rejects time, capacity, identity and representation violations", self.rules)
            self.check("PDT rejects decisions outside office hours; deadlines remain durable", self.pdt_timer)
            self.check("Student cancels pending request", self.pending_cancel)
            print("Working-hours approval scenarios are not run outside PDT office hours; rerun during office hours.", flush=True)
        else:
            self.check("Backend rejects time, capacity, identity and representation violations", self.rules)
            self.check("Class: idempotent submission, scoped token, L1, PDT and cancellation", self.successful_flow)
            self.check("Club: corresponding manager confirms before PDT", lambda: self.successful_flow(self.club_org, "club"))
            self.check("Other: assigned group representative confirms before PDT", lambda: self.successful_flow(self.other_org, "advisor"))
            for mode in ("CONSECUTIVE_DAYS","DAILY_WINDOW"):
                self.check("Three sessions, one confirmation and review: " + mode, lambda: self.multiple_days(mode))
            self.check("Last-day buffer blocks entire lookup, submission and final commit", self.last_day_conflict)
            self.check("L1 and PDT rejection require reasons; revised requests restart L1", self.rejections)
            self.check("Student cancels pending request and cannot confirm cancelled request", self.pending_cancel)
            self.check("FIFO and final conflict checks preserve approved occupation", self.conflict_fifo)
            self.check("Concurrent PDT approval cannot create overlapping official occupations", self.concurrent_finalize)
            self.check("Concurrent multi-day approval commits three sessions for one request only", lambda: self.concurrent_finalize(True))
            self.check("15-minute exact buffer is valid; 14 minutes is rejected", self.buffer)
            self.check("Approved revision keeps old booking until full reapproval", self.approved_revision)
            self.check("Rejected revision of approved request can be resubmitted and replaces original", self.approved_revision_retry_chain)
            self.check("Timetable sync preserves approved occupation; outbox retry is independent", self.timetable_conflict_and_email_retry)
        self.check("Release remaining synthetic active requests through student cancellation API", self.cleanup)
        report = {"runId": self.run_id, "baseUrl": self.base, "mode": "timers" if self.args.timers else "normal", "completedAt": datetime.now(timezone.utc).isoformat(), "slotOffsetDays": self.slot_offset_days, "requestIds": self.created, "results": self.results}
        if self.args.report:
            report_path = Path(self.args.report)
            report_path.parent.mkdir(parents=True, exist_ok=True)
            report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        passed = sum(row["status"] == "PASS" for row in self.results)
        print(f"{passed}/{len(self.results)} passed; synthetic run {self.run_id}", flush=True)
        return int(passed != len(self.results))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base-url", default=os.environ.get("API_BASE_URL", "http://localhost:8080"))
    parser.add_argument("--timeout", type=float, default=60, help="Maximum seconds per eventual workflow assertion")
    parser.add_argument("--timers", action="store_true", help="Use only with real confirmation duration accelerated to e.g. PT10S")
    parser.add_argument("--report", help="Optional JSON result file, e.g. work/api-results.json")
    parser.add_argument("--verbose", action="store_true")
    return Suite(parser.parse_args()).run()


if __name__ == "__main__":
    sys.exit(main())
