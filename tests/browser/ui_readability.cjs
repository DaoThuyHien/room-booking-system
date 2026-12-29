const { launchBrowser, loginFields } = require("./support.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const base = process.env.BASE_URL || "http://localhost:5173";
const baseline = process.env.BASELINE_DIST;
const output = process.env.UI_ARTIFACTS || "test-results/02c";
const internal = /Camunda|Process Instance|Thông tin quy trình|khởi tạo quy trình|Hệ thống (?:workflow|worker)/i;
const roles = ["Sinh viên", "CVHT", "Chủ nhiệm CLB", "PĐT", "Nhân viên phòng chờ giảng"];
fs.mkdirSync(output, { recursive: true });

async function login(browser, role, viewport, old = false) {
  const page = await browser.newPage({ viewport, locale: "vi-VN" });
  if (old) await page.route(base + "/**", route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.startsWith("/api/")) return route.continue();
    return route.fulfill({
      path: path.join(baseline, route.request().isNavigationRequest() ? "index.html" : pathname),
    });
  });
  await page.goto(base);
  await page.getByRole("button", { name: "Đăng nhập với tài khoản" }).click();
  await loginFields(page, role);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.locator(".topbar").waitFor();
  return page;
}
async function rows(page, endpoint) {
  return page.evaluate(async endpoint => {
    const token = localStorage.getItem("studenthub_demo_token");
    const response = await fetch("/api/" + endpoint, { headers: { Authorization: "Bearer " + token } });
    if (!response.ok) throw new Error(`Cannot load ${endpoint}: ${response.status}`);
    return response.json();
  }, endpoint);
}
async function shot(page, name) {
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot({
    path: path.join(output, name + ".png"), fullPage: true, animations: "disabled",
    mask: [page.locator(".session-pill")],
  });
}
async function open(page, route, ready) {
  await page.goto(base + route, { waitUntil: "networkidle" });
  await page.locator(ready).first().waitFor();
}
async function verify(browser, role, viewport, size) {
  const page = await login(browser, role, viewport);
  const prior = baseline && await login(browser, role, viewport, true);
  const student = role === roles[0];
  const staff = role === roles.at(-1);
  const scope = roles.indexOf(role) + "-" + size;
  const routes = [];
  if (!staff) {
    const requests = await rows(page, "requests");
    assert(requests.length, `Missing request fixture for ${role}`);
    routes.push(["request", "/requests/" + requests[0].id, ".detail-info"]);
  }
  if (student || staff || role === "PĐT") {
    const handovers = await rows(page, "handovers");
    assert(handovers.length, `Missing handover fixture for ${role}`);
    const id = handovers[0].sessionId;
    const fields = student ? `#room-handover-${id} .detail-info` : ".detail-info";
    routes.push(["handover", "/handovers/" + id, fields + " .info-field span"]);
  }
  for (const [name, route, ready] of routes) {
    await open(page, route, ready);
    assert.doesNotMatch(await page.locator("main").innerText(), internal);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (name === "request") {
      assert.equal(await page.locator(".progress-panel").count(), student ? 1 : 0);
      assert.equal(await page.locator(".workflow-card").count(), 0);
      if (!student) {
        assert.equal(await page.locator(".booking-detail .alert > div > strong")
          .filter({ hasText: /^Đang chờ Phòng Đào tạo xét duyệt$|^Yêu cầu đã được phê duyệt$/ }).count(), 0);
      }
      const action = page.locator(".decision-panel");
      if (await action.count()) {
        assert.equal(await action.locator("h3").evaluate(el => getComputedStyle(el).fontSize), "19px");
        assert.equal(await action.locator(".button").first().evaluate(el => getComputedStyle(el).fontSize), "15px");
      }
      assert.equal(await page.locator(".history-panel, .timezone-note").count(), 0);
      const person = student ? ".student-registration .detail-info .info-field span" : ".people-panel .person-email";
      assert.equal(await page.locator(person).first().evaluate(el => getComputedStyle(el).fontSize), "14px");
    } else {
      assert.equal(await page.locator(ready).first().evaluate(el => getComputedStyle(el).fontSize), "14px");
    }
    await shot(page, `${scope}-${name}-after`);
    if (prior) {
      await open(prior, route, name === "handover" ? ".p2-meta, " + ready : ready);
      await shot(prior, `${scope}-${name}-before`);
    }
  }
  if (student && prior) {
    for (const [name, route, ready] of [
      ["dashboard", "/", ".main-content"], ["form", "/create-request?type=room", "#purpose"],
      ["requests", "/requests", ".requests-panel"],
    ]) {
      await Promise.all([open(prior, route, ready), open(page, route, ready)]);
      const [before, after] = await Promise.all([shot(prior, scope+"-"+name+"-before"), shot(page, scope+"-"+name+"-after")]);
      if (name === "dashboard") assert(before.equals(after), `Unexpected change in student dashboard on ${size}`);
    }
  }
  if (student || role === "PĐT" || role === "CVHT") {
    const expired = (await rows(page, "requests")).find(row => row.status === "REVIEW_EXPIRED");
    if (expired) {
      await open(page, "/requests/" + expired.id, ".detail-info");
      const badge = student ? "Quá hạn xét duyệt" : role === "CVHT" ? "Đã đồng ý" : "Quá hạn";
      assert.equal(await page.locator(".detail-title .badge").innerText(), badge);
      if (student) await page.locator(".student-outcome").getByRole("heading", {
        name: "Yêu cầu quá hạn xét duyệt", exact: true,
      }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Phê duyệt yêu cầu", exact: true }).count(), 0);
      await shot(page, scope + "-expired-after");
      if (role === "PĐT") {
        await open(page, "/requests?status=REVIEW_EXPIRED", ".requests-table");
        assert.match(await page.locator(".requests-table tbody").innerText(), /Quá hạn/);
        assert.doesNotMatch(await page.locator("main").innerText(), /Thứ tự ưu tiên xét duyệt|Bảo toàn lịch mượn đã phê duyệt/);
      }
    }
  }
  for (const [current, phase] of prior ? [[prior, "before"], [page, "after"]] : [[page, "after"]]) {
    await current.getByRole("button", { name: /^Xem thông báo/ }).click();
    const dialog = current.getByRole("dialog");
    await dialog.locator(".notification-item").first()
      .or(dialog.getByRole("heading", { name: /Bạn đã xem hết thông báo|Chưa có thông báo nghiệp vụ/ }))
      .waitFor();
    if (phase === "after") assert.doesNotMatch(await dialog.innerText(), internal);
    await shot(current, scope + "-notifications-" + phase);
  }
  await page.close();
  await prior?.close();
  console.log(`PASS ${role} · ${size}`);
}

(async () => {
  const browser = await launchBrowser();
  try {
    for (const [size, viewport] of Object.entries({
      desktop: { width: 1440, height: 1000 }, mobile: { width: 390, height: 844 },
    })) {
      for (const role of roles) await verify(browser, role, viewport, size);
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
