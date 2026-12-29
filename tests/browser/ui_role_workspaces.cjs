const { launchBrowser, loginFields } = require("./support.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const base = process.env.BASE_URL || "http://localhost:5173";
const output = process.env.UI_ARTIFACTS || "test-results/02b";
const baseline = process.env.STUDENT_BASELINE_DIST;
const roles = {
  STUDENT: "Sinh viên",
  ADVISOR: "Cố vấn học tập",
  CLUB_MANAGER: "Chủ nhiệm CLB",
  PDT: "Phòng Đào tạo",
  LECTURE_STAFF: "Nhân viên phòng chờ giảng",
};
const viewports = { desktop: { width: 1440, height: 1000 }, mobile: { width: 390, height: 844 } };
const pageErrors = [];
fs.mkdirSync(output, { recursive: true });

async function login(browser, role, viewport, old = false) {
  const page = await browser.newPage({ viewport, locale: "vi-VN" });
  page.on("pageerror", error => pageErrors.push(error.message));
  if (old) await page.route(base + "/**", route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/")) return route.continue();
    return route.fulfill({ path: path.join(baseline, route.request().isNavigationRequest() ? "index.html" : url.pathname) });
  });
  await page.goto(base);
  await page.getByRole("button", { name: "Đăng nhập với tài khoản" }).click();
  await loginFields(page, role);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.locator(".topbar").waitFor();
  return page;
}

async function api(page, endpoint, method = "GET") {
  const token = await page.evaluate(() => localStorage.getItem("studenthub_demo_token"));
  return page.request.fetch(base + "/api" + endpoint, { method, headers: { Authorization: "Bearer " + token } });
}

async function shot(page, filename) {
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot({
    path: path.join(output, filename + ".png"), fullPage: true, animations: "disabled",
    mask: [page.locator(".session-pill")],
  });
}

async function compareStudent(browser, size, viewport) {
  const updated = await login(browser, "STUDENT", viewport);
  const original = baseline && await login(browser, "STUDENT", viewport, true);
  const rows = await (await api(updated, "/requests")).json();
  const handovers = await (await api(updated, "/handovers")).json();
  const screens = [
    ["dashboard", "/", ".main-content"],
    ["form", "/create-request?type=room", "#purpose"],
    ["requests", "/requests", ".requests-panel"],
    ["handover-list", "/handovers", ".p2-panel"],
  ];
  if (rows.length) screens.push(["detail", "/requests/" + rows[0].id, ".detail-title"]);
  if (handovers.length) screens.push(["handover-detail", "/handovers/" + handovers[0].sessionId, ".p2-panel"]);
  for (const [name, url, ready] of screens) {
    const pages = original ? [original, updated] : [updated];
    const frames = await Promise.all(pages.map(async (page, index) => {
      await page.goto(base + url, { waitUntil: "networkidle" });
      await page.locator(ready).first().waitFor();
      return shot(page, `STUDENT-${size}-${name}-${original && index === 0 ? "before" : "after"}`);
    }));
    if (original) assert(frames[0].equals(frames[1]), `STUDENT ${size}/${name} differs`);
    console.log(`PASS STUDENT ${size} ${name}${original ? " identical screenshot" : ""}`);
  }
  await updated.close();
  await original?.close();
}

async function exerciseWorkspace(browser, role, size, viewport) {
  const page = await login(browser, role, viewport);
  await page.locator(".workspace-metrics").waitFor();
  assert.equal(await page.locator(".nav-item").filter({ hasText: /Tài chính sinh viên|LMS Canvas|Thông tin đào tạo/ }).count(), 0);
  assert.doesNotMatch(await page.locator(".main-content").innerText(), /GPA|tín chỉ|học phí|học bổng/i);
  assert.match(await page.locator(".user-info").innerText(), new RegExp(roles[role]));
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const links = await page.locator(".workspace-metric").count();
  assert(links >= 4);
  await shot(page, `${role}-${size}`);
  if (size === "mobile") {
    await page.getByRole("button", { name: "Mở menu" }).click();
    await page.getByRole("navigation").getByRole("link", { name: "Thông báo", exact: true }).click();
    await page.getByRole("heading", { name: "Thông báo", exact: true }).waitFor();
  } else {
    const noticeRows = await (await api(page, "/notifications")).json();
    const unreadCount = noticeRows.filter(row => !row.read).length;
    await page.getByRole("button", { name: `Xem thông báo · ${unreadCount} chưa đọc` }).click();
    const dialog = page.getByRole("dialog");
    if (noticeRows.length) {
      const row = dialog.locator("article").first();
      await row.getByText(noticeRows[0].message, { exact: true }).waitFor();
      const newestUnread = dialog.locator(".workspace-unread").first();
      if (unreadCount) {
        await newestUnread.getByRole("button", { name: "Đánh dấu đã đọc" }).click();
        await page.getByRole("button", { name: `Xem thông báo · ${unreadCount - 1} chưa đọc` }).waitFor();
      }
      const destination = row.getByRole("link");
      if (await destination.count()) {
        const href = await destination.getAttribute("href");
        await destination.click();
        await page.waitForURL(base + href);
      }
    }
    const denied = role === "LECTURE_STAFF" ? "/requests" : "/handovers";
    if (role !== "PDT") assert.equal((await api(page, denied)).status(), 403);
    await page.goto(base + "/illustration?title=LMS");
    assert.equal(await page.getByText("Ngoài phạm vi P1", { exact: false }).count(), 0);
  }
  await page.close();
  console.log(`PASS ${role} ${size} dashboard, menu and access checks`);
}

(async () => {
  const browser = await launchBrowser();
  try {
    for (const [size, viewport] of Object.entries(viewports)) {
      await compareStudent(browser, size, viewport);
      for (const role of Object.keys(roles).slice(1)) await exerciseWorkspace(browser, role, size, viewport);
    }
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
