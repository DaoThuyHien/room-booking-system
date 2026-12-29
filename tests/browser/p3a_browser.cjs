const { launchBrowser, loginFields } = require("./support.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const base = process.env.BASE_URL || "http://localhost:15203";
const baseline = process.env.BASELINE_DIST;
const output = process.env.UI_ARTIFACTS || "test-results/p3a";
const fixture = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const roleLabels = {
  student: "Sinh viên",
  advisor: "CVHT",
  club: "Chủ nhiệm CLB",
  pdt: "PĐT",
  staff: "Nhân viên phòng chờ giảng",
};
const states = {
  FUTURE: "Chưa đến giờ bàn giao",
  READY: "Đến giờ bàn giao",
  USE: "Đang sử dụng",
};
const approval = { identityVerified: true, roomEmpty: true, roomSafe: true, equipmentReady: true,
  roomCondition: "Phòng QA an toàn", equipment: [{ name: "Máy chiếu", quantity: 1, condition: "Tốt" }] };
const photo = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jrX0AAAAASUVORK5CYII=", "base64");
const operatorTabs = {
  pdt: ["Xét duyệt yêu cầu", "Lịch phòng", "Theo dõi bàn giao", "Xử lý xung đột", "Quản lý sự cố", "Quản lý thiết bị phòng"],
  staff: ["Lịch phòng", "Bàn giao phòng", "Sử dụng phòng và xử lý sự cố", "Trả phòng", "Kiểm kê thiết bị"],
};

async function login(browser, role, viewport, old = false) {
  const page = await browser.newPage({ viewport, locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" });
  if (old) await page.route(base + "/**", route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/")) return route.continue();
    return route.fulfill({ path: path.join(baseline, route.request().isNavigationRequest() ? "index.html" : url.pathname) });
  });
  await page.goto(base);
  await page.getByRole("button", { name: "Đăng nhập với tài khoản" }).click();
  await loginFields(page, roleLabels[role]);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.locator(".topbar").waitFor();
  return page;
}

async function capture(page, name, locator = page) {
  await page.evaluate(() => document.fonts.ready);
  return locator.screenshot({ path: path.join(output, name + ".png"), animations: "disabled",
    ...(locator === page ? { fullPage: true } : {}), mask: [page.locator(".session-pill")] });
}

async function open(page, route, selector) {
  await page.goto(base + route);
  if (selector) await page.locator(selector).first().waitFor();
}

async function call(page, uri, body, expected) {
  const token = await page.evaluate(() => localStorage.getItem("studenthub_demo_token"));
  const response = await page.request.fetch(base + "/api" + uri, {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token },
    ...(body ? { data: body } : {}),
  });
  if (expected) assert.equal(response.status(), expected, uri);
  else assert(response.ok(), uri + " HTTP " + response.status());
  return response.status() === 204 ? null : response.json();
}

const handoverUrl = id => "/handovers/" + id;
const useUrl = item => handoverUrl(item.id) + "/use/" + item.id;
const detailUrl = item => "/requests/" + item.requestId;
const act = (page, item, type, fields = {}, status) => call(page, useUrl(item) + "/actions",
  { type, operationId: randomUUID(), ...fields }, status);
const captureStatus = (page, name) => capture(page, "student-" + name, page.getByRole("region", { name: "Nhận và sử dụng phòng" }));
const operatorNav = page => page.getByRole("navigation", { name: "Quản lý mượn phòng" });

async function sidebar(page, role, size) {
  const nav = page.getByRole("navigation", { name: "Điều hướng chính" });
  if (size === "mobile") await page.getByRole("button", { name: "Mở menu" }).click();
  const admin = nav.getByRole("button", { name: "Thủ tục hành chính" });
  if (await admin.getAttribute("aria-expanded") !== "true") await admin.click();
  const names = {
    student: ["Tạo yêu cầu", "Danh sách yêu cầu"],
    advisor: ["Yêu cầu cần xác nhận", "Lịch sử xác nhận"],
    club: ["Yêu cầu cần xác nhận", "Lịch sử xác nhận"],
    pdt: ["Quản lý mượn phòng"],
    staff: ["Quản lý mượn phòng"],
  }[role];
  assert.deepEqual(await nav.locator(".nav-children a").allTextContents(), names);
  assert.equal(await nav.getByRole("link", { name: /Bàn giao phòng|Lịch phòng|Xử lý xung đột/ }).count(), 0);
  await capture(page, role + "-" + size + "-menu");
  if (size === "mobile") await nav.getByRole("link", { name: names[0], exact: true }).click();
}

async function calendar(page, size) {
  await open(page, "/room-schedule", "#staff-day");
  const input = page.getByLabel("Ngày xem lịch", { exact: true });
  await input.fill(fixture.day.split("-").reverse().join("/"));
  await input.press("Tab");
  assert.equal(await page.locator("#staff-room").inputValue(), "");
  const table = page.locator(".room-schedule-table");
  await table.getByText("Lịch học chính thức", { exact: true }).first().waitFor();
  await table.getByRole("link", { name: fixture.USE.code, exact: true }).waitFor();
  assert(await table.getByText("Lịch mượn phòng", { exact: true }).count() >= 7);
  await capture(page, "calendar-" + size);
  await page.locator("#staff-room").selectOption(String(fixture.USE.roomId));
  await table.getByRole("link", { name: fixture.USE.code, exact: true }).waitFor();
  await table.getByRole("link", { name: fixture.MINOR.code, exact: true }).waitFor({ state: "hidden" });
  await input.fill("01/01/2020");
  await input.press("Tab");
  await page.getByText("Không có lịch phòng trong ngày đã chọn", { exact: true }).waitFor();
  assert(!await page.getByText("Các yêu cầu của bạn sẽ được hiển thị tại đây.", { exact: true }).count());
}

async function studentRegression(browser, current, viewport, size) {
  const old = await login(browser, "student", viewport, true);
  try {
    for (const [route, ready] of [["/", ".main-content"], ["/create-request?type=room", "#purpose"], ["/requests", ".requests-panel"]]) {
      await Promise.all([open(old, route, ready), open(current, route, ready)]);
      await Promise.all([old.waitForLoadState("networkidle"), current.waitForLoadState("networkidle")]);
      const [former, after] = await Promise.all([old, current].map(page => page.locator("main").screenshot({
        animations: "disabled", mask: [page.locator(".session-pill")],
      })));
      assert(former.equals(after), "Student main content differs at " + route + " " + size);
    }
  } finally { await old.close(); }
}

async function roleChecks(browser, role, viewport, size) {
  const page = await login(browser, role, viewport);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await sidebar(page, role, size);
    if (role === "student") {
      if (baseline) await studentRegression(browser, page, viewport, size);
      for (const [key, label] of Object.entries(states)) {
        await open(page, detailUrl(fixture[key]), "#room-handover");
        const panel = page.getByRole("region", { name: "Nhận và sử dụng phòng" });
        await panel.getByText(label, { exact: true }).first().waitFor();
        assert.equal(await panel.getByRole("button", { name: "Xác nhận bàn giao", exact: true }).count(), 0);
        assert.equal(await panel.getByRole("button", { name: "Gia hạn", exact: true }).count(), key === "USE" ? 1 : 0);
        await captureStatus(page, key.toLowerCase() + "-" + size);
      }
      await open(page, "/handovers?requestId=" + fixture.READY.requestId, "#room-handover");
      assert(page.url().endsWith(detailUrl(fixture.READY) + "#room-handover"));
      await open(page, handoverUrl(fixture.USE.id), "#room-handover");
      assert(page.url().endsWith(detailUrl(fixture.USE) + "#room-handover-" + fixture.USE.id));
      if (fixture.multi) {
        await open(page, detailUrl(fixture.multi), "#room-handover");
        await page.locator('#room-handover > div[id^="room-handover-"]').nth(2).waitFor();
        assert.equal(await page.locator('#room-handover > div[id^="room-handover-"]').count(), 3);
      }
    } else if (role === "advisor" || role === "club") {
      await open(page, role === "advisor" && fixture.confirm
        ? "/confirm/" + fixture.confirm.id + "#token=" + encodeURIComponent(fixture.confirm.token)
        : "/requests?view=confirmation", role === "advisor" && fixture.confirm ? ".detail-info" : ".requests-panel");
      if (role === "advisor" && fixture.confirm) assert(new URL(page.url()).pathname === detailUrl({ requestId: fixture.confirm.id }));
      await call(page, "/handovers", undefined, 403);
      await call(page, "/calendar?date=" + fixture.day, undefined, 403);
    } else {
      const routes = role === "pdt" ? ["/requests", "/room-schedule", "/handovers", "/conflicts", "/room-use"] :
        ["/room-schedule", "/handovers", "/room-use", "/returns"];
      for (let i = 0; i < routes.length; i++) {
        await open(page, routes[i], ".room-management-nav");
        assert.deepEqual(await operatorNav(page).getByRole("link").allTextContents(), operatorTabs[role]);
        assert.equal(await operatorNav(page).getByRole("link", { name: operatorTabs[role][i], exact: true }).getAttribute("aria-current"), "page");
        if (routes[i] === "/requests") assert.equal(await page.getByRole("heading", { name: "Xung đột thời khóa biểu" }).count(), 0);
        if (routes[i] === "/conflicts") await page.getByRole("heading", { name: "Xung đột thời khóa biểu" }).waitFor();
      }
      await capture(page, role + "-" + size + "-tabs");
      if (role === "pdt") await calendar(page, size);
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
  console.log("PASS " + role + " " + size);
}

async function flows(browser) {
  const viewport = { width: 1440, height: 1050 };
  const [student, staff, pdt] = await Promise.all(["student", "staff", "pdt"].map(role => login(browser, role, viewport)));
  try {
    const ready = fixture.READY;
    const received = await call(staff, handoverUrl(ready.id) + "/actions", {
      type: "RECEIVE", operationId: randomUUID(), roomId: ready.roomId, recipientCode: "SV-DEMO-01", inspection: approval,
    });
    assert.equal(received.status, "IN_USE");
    await open(student, detailUrl(ready), ".p3-session");
    await student.getByRole("button", { name: "Gia hạn", exact: true }).waitFor();

    const use = fixture.USE;
    await open(student, detailUrl(use), ".p3-session");
    const newEnd = new Date(Date.parse(use.endAt) + 10 * 60000);
    const vietnamTime = date => new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).format(date);
    await student.getByRole("button", { name: "Gia hạn", exact: true }).click();
    await student.getByLabel("Giờ kết thúc mới").fill(vietnamTime(newEnd));
    await student.getByRole("button", { name: "Gửi yêu cầu gia hạn" }).click();
    await student.getByRole("status").getByText(/Đã gia hạn đến/).waitFor();
    await student.getByLabel("Giờ kết thúc mới").fill(vietnamTime(new Date(Date.parse(use.endAt) + 12 * 60000)));
    await student.getByRole("button", { name: "Gửi yêu cầu gia hạn" }).click();
    await student.getByRole("status").getByText(/Trùng lịch|khoảng đệm/).waitFor();

    const minor = fixture.MINOR;
    await open(student, detailUrl(minor), ".p3-session");
    await student.getByRole("button", { name: "Báo cáo sự cố", exact: true }).click();
    await student.getByLabel("Mô tả sự cố").fill("QA · Máy chiếu chưa có tín hiệu");
    await student.getByRole("button", { name: "Gửi báo cáo sự cố" }).click();
    await student.getByText("QA · Máy chiếu chưa có tín hiệu", { exact: true }).waitFor();
    const [useMinor] = await call(staff, handoverUrl(minor.id) + "/use");
    const incident = useMinor.incidents[0].id;
    const note = "QA · Kết quả kiểm tra";
    assert.equal((await act(staff, minor, "CLASSIFY_MINOR", { incidentId: incident, note })).outcome, "MINOR");
    assert.equal((await act(staff, minor, "RESOLVE_MINOR", { incidentId: incident, note, equipmentCondition: "Đã hoạt động" })).outcome, "RESOLVED");

    let replacement;
    for (const key of ["AGREE", "DECLINE"]) {
      const target = fixture[key];
      await act(student, target, "REPORT", { note: "QA · Sự cố cần dừng sử dụng" });
      const [row] = await call(staff, handoverUrl(target.id) + "/use");
      const incidentId = row.incidents[0].id;
      await act(staff, target, "STOP_UNSAFE", { incidentId, note });
      await act(pdt, target, "LOCK", { incidentId, note });
      const rooms = await call(staff, handoverUrl(target.id) + "/use/" + target.id + "/replacement-rooms?incidentId=" + incidentId);
      replacement = rooms.find(room => room.name.endsWith(key === "AGREE" ? "ALT-A" : "ALT-B") && room.name.startsWith(fixture.prefix));
      assert(replacement, "Suitable QA replacement");
      await act(staff, target, "PROPOSE", { incidentId, roomId: replacement.id });
      await open(student, detailUrl(target), ".p3-session");
      await student.getByText(/Phản hồi đồng ý hoặc từ chối với nhân viên/).waitFor();
      await act(student, target, "ACCEPT", { incidentId, roomId: replacement.id, note }, 403);
      if (key === "AGREE") {
        await captureStatus(student, "replacement-proposal");
        await act(staff, target, "ACCEPT", { incidentId, roomId: replacement.id, note });
        await act(staff, target, "HANDOVER_REPLACEMENT", { incidentId, roomId: replacement.id, inspection: approval });
        const slots = await call(pdt, "/calendar?date=" + fixture.day);
        assert.equal(slots.find(slot => slot.bookingId === target.requestId)?.roomId, replacement.id);
        assert(slots.find(slot => slot.bookingId === target.requestId)?.originalRoomName);
      } else {
        await act(staff, target, "DECLINE", { incidentId, roomId: replacement.id, note });
        await student.locator(".p3-session").getByText("Chờ kiểm tra trả phòng", { exact: true }).waitFor();
      }
    }
    await open(pdt, "/room-use", ".p2-table");
    await pdt.getByRole("link", { name: new RegExp(fixture.AGREE.code) }).waitFor();
    await capture(pdt, "pdt-incidents");
    await open(staff, "/notifications", ".workspace-notices");
    const relevant = staff.locator(".workspace-notices article").filter({ hasText: fixture.MINOR.code }).filter({ hasText: "Đã gửi báo cáo sự cố" }).first();
    const noticeLink = relevant.getByRole("link", { name: "Xem lượt sử dụng" });
    await noticeLink.click();
    assert(staff.url().endsWith("/room-use?requestId=" + minor.requestId));
    await staff.getByRole("link", { name: new RegExp(minor.code) }).waitFor();

    await open(student, detailUrl(fixture.RETURN), ".p3-session");
    await student.getByRole("button", { name: "Trả phòng", exact: true }).click();
    await student.locator(".return-upload input[type=file]").setInputFiles({ name: "minh-chung.png", mimeType: "image/png", buffer: photo });
    await student.getByRole("button", { name: "Gửi yêu cầu trả phòng" }).click();
    await student.locator(".p3-session").getByText("Chờ kiểm tra trả phòng", { exact: true }).waitFor();
    assert.equal(await student.getByRole("button", { name: "Gửi yêu cầu gia hạn" }).count(), 0);
    await captureStatus(student, "return-waiting");
    console.log("PASS P2/P3 actions, confirmed replacement calendar, notification link and return evidence");
  } finally { await Promise.all([student.close(), staff.close(), pdt.close()]); }
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await launchBrowser();
  try {
    for (const [size, viewport] of Object.entries({ desktop: { width: 1440, height: 1000 }, mobile: { width: 390, height: 844 } })) {
      for (const role of Object.keys(roleLabels)) await roleChecks(browser, role, viewport, size);
    }
    await flows(browser);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
