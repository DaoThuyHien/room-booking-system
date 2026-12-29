const { launchBrowser, loginFields } = require("./support.cjs");
// Real React + Spring Boot + PostgreSQL. Load room_recommendation_fixture.sql first.
const assert = require("node:assert/strict");
const fs = require("node:fs");

const base = process.env.BASE_URL || "http://localhost:25174";
const artifacts = process.env.UI_ARTIFACTS || "test-results/room-recommendation";

async function run() {
  const browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.goto(base);
    await page.getByRole("button", { name: "Đăng nhập với tài khoản" }).click();
    await loginFields(page, "demo@vnu.edu.vn");
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await page.locator(".sidebar").waitFor();
    const token = await page.evaluate(() => localStorage.getItem("studenthub_demo_token"));
    const response = await page.request.get(base + "/api/calendar", {
      headers: { Authorization: "Bearer " + token },
    });
    assert(response.ok());
    const calendar = await response.json();
    const lessons = calendar.filter(row => row.title === "Kiểm thử 2C · ZZ-2C-BUSY");
    const latest = lessons.reduce((max, row) => Math.max(max, Date.parse(row.startAt)), 0);
    assert(latest, "Load the 2C fixture in the isolated demo");
    const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(latest);
    await page.goto(base + "/create-request?type=room");
    await page.locator("#first-day").fill(day);
    for (const [field, hour] of [["startAt", "09"], ["endAt", "10"]]) {
      await page.locator("#" + field + "-hour").selectOption(hour);
      await page.locator("#" + field + "-minute").selectOption("00");
    }

    async function lookup() {
      const returned = page.waitForResponse(response => response.url().includes("/api/rooms?"));
      await page.getByRole("button", { name: "Kiểm tra phòng khả dụng" }).click();
      const response = await returned;
      assert(response.ok());
      assert.equal(new URL(response.url()).searchParams.get("recommend"), "true");
      await page.getByRole("radiogroup", { name: "Danh sách phòng" }).waitFor();
      return response.json();
    }
    const count = page.locator(".room-results-heading strong");
    const room = name => page.getByRole("radio", { name, exact: true });
    const query = page.getByRole("searchbox", { name: "Tìm phòng theo mã hoặc tòa nhà" });
    const names = () => page.getByRole("radio").evaluateAll(inputs => inputs.map(radio => radio.getAttribute("aria-label")));
    const recommended = () => page.locator(".room-picker-row").filter({
      has: page.getByText("Đề xuất", { exact: true }),
    }).getByRole("radio").evaluateAll(inputs => inputs.map(radio => radio.getAttribute("aria-label")));

    const baseline = await lookup();
    await count.waitFor();
    assert.deepEqual(await names(), baseline.map(row => row.name));
    assert.deepEqual(await recommended(), ["ZZ-2C-35A", "ZZ-2C-35B", "ZZ-2C-35C", "ZZ-2C-35D", "ZZ-2C-35E"]);
    assert.equal(await page.locator("input[name=booking-room]:checked").count(), 0);
    await query.fill("zz-2c-35b");
    assert.deepEqual(await names(), ["ZZ-2C-35B"]);
    assert.deepEqual(await recommended(), ["ZZ-2C-35B"]);
    await query.fill("toa e3");
    assert.deepEqual(await names(), baseline.filter(row => row.building === "E3").map(row => row.name));
    assert.deepEqual(await recommended(), ["ZZ-2C-35A", "ZZ-2C-35B", "ZZ-2C-35E"]);

    fs.mkdirSync(artifacts, { recursive: true });
    async function capture(name) {
      const picker = page.locator(".room-picker");
      await picker.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - 280));
      await page.screenshot({ path: artifacts + "/" + name + ".png" });
    }
    await capture("tied-rooms");

    await query.fill("ZZ-2C-75");
    await room("ZZ-2C-75").check();
    await page.getByText("Đã chọn phòng ZZ-2C-75 · 75 người").waitFor();
    assert.deepEqual(await recommended(), []);
    await page.locator("#attendees").fill("36");
    assert.equal(await room("ZZ-2C-75").count(), 0);
    await lookup();
    assert.deepEqual(await recommended(), ["ZZ-2C-45"]);
    assert.equal(await page.locator("input[name=booking-room]:checked").count(), 0);
    await capture("recommendation-list");

    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture("recommendation-mobile");
    assert.deepEqual(errors, []);
    console.log("PASS real backend order and labels, search by room and building, alternative selection, refresh and 390px layout");
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
