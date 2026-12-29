const { launchBrowser, loginFields } = require("./support.cjs");
// Browser acceptance on the isolated 2D QA project after demo_directory.py.
const assert = require("node:assert/strict");
const { mkdirSync } = require("node:fs");

const base = process.env.BASE_URL || "http://localhost:5173";
const artifacts = process.env.UI_ARTIFACTS || "test-results/demo-directory";

async function run() {
  const browser = await launchBrowser();
  mkdirSync(artifacts, { recursive: true });
  async function login(email, takeScreenshot = false) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.goto(base);
    await page.getByRole("button", { name: "Đăng nhập với tài khoản" }).click();
    await loginFields(page, email);
    if (takeScreenshot) await page.screenshot({ path: artifacts + "/login.png" });
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await page.locator(".sidebar").waitFor();
    return page;
  }
  try {
    const student = await login("demo@vnu.edu.vn");
    await student.goto(base + "/create-request?type=room");
    await student.waitForFunction(() => document.querySelector("#profile-class")?.value === "K71-DEMO");
    assert.equal(await student.getByLabel("Email GVCN").inputValue(), "cvht.demo@vnu.edu.vn");
    const representative = student.getByRole("region", { name: "Đối tượng đại diện" });
    await representative.scrollIntoViewIfNeeded();
    await student.locator(".toast").waitFor({ state: "hidden" });
    await student.screenshot({ path: artifacts + "/class.png" });
    await representative.getByRole("button", { name: "Câu lạc bộ", exact: true }).click();
    await representative.getByRole("combobox").fill("dEmO");
    await student.getByRole("option", { name: /^(CLB|CÂU LẠC BỘ) DEMO$/ }).click();
    assert.match(await representative.getByRole("combobox").inputValue(), /^(CLB|CÂU LẠC BỘ) DEMO$/);
    await student.getByLabel("Họ và tên chủ nhiệm CLB").fill("Chủ nhiệm CLB Demo");
    await student.getByLabel("Email chủ nhiệm CLB").fill("clb.demo@vnu.edu.vn");
    await student.screenshot({ path: artifacts + "/club.png" });

    const date = new Date();
    date.setUTCDate(date.getUTCDate() + 10);
    if (date.getUTCDay() === 0) date.setUTCDate(date.getUTCDate() + 1);
    await student.locator("#first-day").fill(date.toISOString().slice(0, 10));
    await student.locator("#startAt-hour").selectOption("14");
    await student.locator("#startAt-minute").selectOption("00");
    await student.locator("#endAt-hour").selectOption("15");
    await student.locator("#endAt-minute").selectOption("00");
    await student.locator("#purpose").fill("Kiểm thử hộp thư xác nhận trên website chính");
    await student.getByRole("button", { name: "Kiểm tra phòng khả dụng" }).click();
    await student.locator("input[name=booking-room]").first().check();
    await student.getByRole("button", { name: "Gửi yêu cầu đăng ký" }).click();
    await student.waitForURL(/\/requests\/\d+$/);
    const detail = student.url();

    const cvht = await login("cvht.demo@vnu.edu.vn");
    await cvht.goto(detail);
    await cvht.getByText("Không thể hoàn tất yêu cầu").waitFor();
    const club = await login("clb.demo@vnu.edu.vn");
    await club.goto(detail);
    const openLink = club.getByRole("button", { name: "Mở liên kết từ hộp thư demo" });
    await openLink.scrollIntoViewIfNeeded();
    await club.screenshot({ path: artifacts + "/outbox.png" });
    await openLink.click();
    await club.getByRole("button", { name: "Xác nhận yêu cầu", exact: true }).click();
    await club.getByRole("dialog").getByRole("button", { name: "Xác nhận yêu cầu", exact: true }).click();

    const pdt = await login("pdt.demo@vnu.edu.vn");
    await pdt.goto(detail);
    await pdt.getByRole("button", { name: "Phê duyệt yêu cầu", exact: true }).click();
    await pdt.getByRole("dialog").getByRole("button", { name: "Phê duyệt yêu cầu", exact: true }).click();
    await pdt.getByText("Đã phê duyệt", { exact: true }).first().waitFor();

    const staff = await login("staff.demo@example.invalid", true);
    await staff.getByRole("heading", { name: "Tra cứu lịch phòng" }).waitFor();
    await staff.getByLabel("Phòng", { exact: true }).selectOption("21001");
    await staff.getByLabel("Ngày xem lịch").fill("2025-01-06");
    await staff.getByText("Học phần thử", { exact: true }).waitFor();
    await staff.screenshot({ path: artifacts + "/staff.png" });
    await staff.goto(detail);
    await staff.waitForURL(base + "/");
    assert.equal(await staff.getByRole("button", { name: "Phê duyệt yêu cầu" }).count(), 0);
    console.log("PASS five website logins, classroom autofill, club search, in-app confirmation, PDT approval and staff room schedule");
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
