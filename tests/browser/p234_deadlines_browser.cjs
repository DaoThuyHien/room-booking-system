const { launchBrowser } = require("./support.cjs");
const assert = require("node:assert/strict");

const base = process.env.BASE_URL || "http://127.0.0.1:15441";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jrX0AAAAASUVORK5CYII=", "base64");
const roomName = "QA-201";
const start = "2026-12-07T00:00:00Z", end = "2026-12-07T01:00:00Z";
const handover = {
  sessionId: 10, requestId: 12, code: "P1-QA", actualRoom: roomName, originalRoom: roomName,
  actualRoomId: 1, studentCode: "SV-QA", studentName: "Sinh viên QA", unitName: "Lớp QA",
  attendees: 10, purpose: "Kiểm thử", status: "PENDING", displayStatus: "READY",
  startAt: start, endAt: end, opensAt: start, deadlineAt: "2026-12-07T00:30:00Z",
  serverTime: start, slots: [], requestSlots: [], events: [], incidents: [],
};
const record = {
  ...handover, roomName, roomId: 1, handoverId: 10, status: "RETURN_PENDING_INSPECTION",
  returnOutcome: "LATE", lateSeconds: 600, submittedAt: "2026-12-07T01:10:00Z",
  effectiveEndAt: end, actualEndAt: "2026-12-07T01:10:00Z",
  handover: { roomName, handedOverAt: start, inspection: { equipment: [] } },
  transfers: [], photos: [{ position: 1 }, { position: 2 }],
};
const use = {
  ...handover, roomName, startedAt: start, status: "IN_USE",
  serverTime: "2026-12-07T01:02:00Z", returnOverdue: true,
  evidenceDeadlineAt: "2026-12-07T01:15:00Z", returnDeadlineAt: end, extensions: [], affectedBookings: [],
};

async function run() {
  const browser = await launchBrowser();
  const calls = [];
  const errors = [];
  async function pageFor(role, mobile = false) {
    const page = await browser.newPage({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: mobile, hasTouch: mobile });
    page.setDefaultTimeout(6000);
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem("studenthub_demo_token", "p234-fixture"));
    await page.route("**/api/**", route => {
      const request = route.request(), url = new URL(request.url());
      const path = url.pathname.replace(/^\/api/, "");
      if (path === "/auth/me") return route.fulfill({ json: { id: 1, role, fullName: "QA",
        email: "qa@example.invalid" }, headers: { "X-Session-Remaining-Millis": "1800000" } });
      if (path === "/time-policy") return route.fulfill({ json: {} });
      if (path === "/handovers/10") return route.fulfill({ json: role === "STUDENT" ? { ...handover,
        status: "IN_USE", displayStatus: "IN_USE" } : handover });
      if (path === "/handovers/10/use") return route.fulfill({ json: [use] });
      if (path === "/requests/12") return route.fulfill({ json: { ...handover, id: 12, status: "APPROVED",
        roomName, organizationType: "CLASS", organizationName: "Lớp QA", approvals: [], sessions: [], history: [] } });
      if (path === "/handovers" && url.searchParams.has("requestId"))
        return route.fulfill({ json: [{ ...handover, status: "IN_USE", displayStatus: "IN_USE" }] });
      if (path.startsWith("/returns/10/photos/")) return route.fulfill({ body: png, contentType: "image/png" });
      if (path === "/returns/10") return route.fulfill({ json: record });
      if (path.endsWith("/actions")) {
        calls.push(request.postDataJSON());
        return route.fulfill({ json: { status: "IN_USE" } });
      }
      return route.fulfill({ json: [] });
    });
    return page;
  }

  try {
    const staff = await pageFor("LECTURE_STAFF");
    await staff.goto(base + "/handovers/10");
    const receive = staff.getByRole("button", { name: "Xác nhận bàn giao", exact: true });
    await receive.waitFor();
    assert.equal(await receive.isEnabled(), false);
    assert.equal(await staff.getByLabel("Phòng trống").count(), 0);
    assert.equal(await staff.getByLabel("Tình trạng phòng", { exact: true }).count(), 0);
    for (const label of ["Đã đối chiếu người nhận", "Phòng đủ điều kiện an toàn", "Đã kiểm tra thiết bị"])
      await staff.getByLabel(label, { exact: true }).check();
    await receive.click();
    assert.equal(calls[0].type, "RECEIVE");
    assert.equal(calls[0].inspection.notes, "");
    assert.equal(Object.hasOwn(calls[0].inspection,"roomCondition"), false);
    await staff.goto(base + "/room-use");
    await staff.getByLabel("Trạng thái").waitFor();
    assert.equal(await staff.locator("option").filter({ hasText: "Đã hoàn tất trả phòng" }).count(), 0);

    await staff.goto(base + "/returns/10");
    await staff.getByText("10 phút", { exact: true }).waitFor();
    const condition = staff.getByLabel("Tình trạng phòng thực tế");
    assert.equal(await condition.inputValue(), "GOOD");
    assert.equal(await staff.getByLabel("Mô tả tình trạng phòng").count(), 0);
    await staff.getByLabel("Đã đối chiếu biên bản bàn giao và minh chứng").check();
    await staff.getByLabel("Điều kiện an toàn").selectOption("yes");
    await condition.selectOption("OTHER");
    await staff.getByRole("button", { name: "Lưu kết quả kiểm tra" }).click();
    await staff.getByText("Nhập mô tả tình trạng phòng khi chọn Khác.").waitFor();
    assert.equal(calls.length, 1);
    await condition.selectOption("GOOD");
    await staff.getByRole("button", { name: "Lưu kết quả kiểm tra" }).click();
    assert.equal(calls[1].roomConditionKind, "GOOD");
    assert.equal(calls[1].roomCondition, null);

    async function openPhoto(page, position) {
      await page.getByRole("button", { name: "Xem ảnh minh chứng " + position }).click();
      await page.getByRole("dialog").getByText("100%", { exact: true }).waitFor();
      return page.getByRole("dialog");
    }
    const dialog = await openPhoto(staff, 1);
    const surface = staff.locator(".evidence-zoom-viewport");
    for (let i = 0; i < 5; i++) await dialog.getByRole("button", { name: "Phóng to", exact: true }).click();
    await dialog.getByText("300%", { exact: true }).waitFor();
    const frame = await surface.boundingBox();
    await staff.mouse.move(frame.x + frame.width/2, frame.y + frame.height/2);
    await staff.mouse.down();
    await staff.mouse.move(frame.x + frame.width/2 + 50, frame.y + frame.height/2 + 40, { steps: 5 });
    await staff.mouse.up();
    const transform = await surface.locator("img").evaluate(el => el.style.transform);
    assert.notEqual(transform, "translate(0px, 0px) scale(3)");
    await staff.mouse.wheel(0, 160);
    await dialog.getByText("261%", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "Đặt lại" }).click();
    await dialog.getByText("100%", { exact: true }).waitFor();
    await staff.keyboard.press("Escape");
    await openPhoto(staff, 2);
    await staff.keyboard.press("Escape");

    const mobile = await pageFor("LECTURE_STAFF", true);
    await mobile.goto(base + "/returns/10");
    const phoneDialog = await openPhoto(mobile, 1);
    const box = await mobile.locator(".evidence-zoom-viewport").boundingBox();
    const cdp = await mobile.context().newCDPSession(mobile);
    const y = Math.round(box.y + box.height / 2), x = Math.round(box.x + box.width / 2);
    const fingers = width => [{ x: x-width, y, id: 1 }, { x: x+width, y, id: 2 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(35) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(70) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await phoneDialog.getByText("200%", { exact: true }).waitFor();
    await phoneDialog.getByRole("button", { name: "Đặt lại" }).tap();
    await phoneDialog.getByText("100%", { exact: true }).waitFor();

    const student = await pageFor("STUDENT", true);
    await student.goto(base + "/requests/12");
    await student.getByText("Đã quá hạn trả phòng", { exact: true }).waitFor();
    await student.getByRole("button", { name: "Trả phòng", exact: true }).click();
    await student.getByText("PNG hoặc JPEG", { exact: true }).waitFor();
    assert.equal(await student.getByText(/20 MP/).count(), 0);
    const input = student.locator('input[type="file"]');
    await input.setInputFiles({ name: "invalid.txt", mimeType: "text/plain", buffer: Buffer.from("invalid") });
    await student.getByText(/tối đa 5 MB mỗi ảnh/).waitFor();
    await input.setInputFiles({ name: "qa.png", mimeType: "image/png", buffer: png });
    await student.getByText("qa.png", { exact: true }).waitFor();
    await student.locator(".return-upload-files img").waitFor();
    assert.deepEqual(errors, []);
    console.log("PASS Chromium checklist and queue, P4 Good/Other, desktop zoom/wheel/pan/reset, mobile pinch, overdue warning and upload validation");
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
