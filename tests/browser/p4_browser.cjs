const { launchBrowser, loginFields } = require("./support.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const normal = process.env.P4_NORMAL_URL || "http://localhost:15203";
const demo = process.env.P4_DEMO_URL || "http://localhost:15303";
const output = process.env.UI_ARTIFACTS || "test-results/p4";
const fixture = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const roles = { student: "Sinh viên", staff: "Nhân viên phòng chờ giảng", advisor: "CVHT", pdt: "PĐT" };
const desktop = { width: 1440, height: 1000 };
const mobile = { width: 390, height: 844 };

async function login(browser, base, role, viewport = desktop) {
  const page = await browser.newPage({ viewport, locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" });
  await page.goto(base);
  await page.getByRole("button", { name: "Đăng nhập với tài khoản" }).click();
  await loginFields(page, roles[role]);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.locator(".topbar").waitFor();
  return page;
}

async function capture(page, name, target = page) {
  await page.evaluate(() => document.fonts.ready);
  await target.screenshot({ path: path.join(output, name + ".png"), animations: "disabled",
    ...(target === page ? { fullPage: true } : {}), mask: [page.locator(".session-pill")] });
}

async function staffInspection(browser) {
  const staff = await login(browser, normal, "staff");
  const student = await login(browser, normal, "student", mobile);
  try {
    await staff.goto(normal + "/returns");
    await staff.getByRole("navigation", { name: "Quản lý mượn phòng" })
      .getByRole("link", { name: "Trả phòng", exact: true }).waitFor();
    await staff.getByRole("link", { name: new RegExp(fixture.normal.code) }).click();
    const record = staff.getByRole("region", { name: "Hồ sơ trả phòng" });
    await record.getByRole("button", { name: "Xem ảnh minh chứng 1" }).click();
    await staff.getByRole("dialog").getByRole("img", { name: "Ảnh minh chứng 1" }).waitFor();
    await staff.waitForFunction(() => document.querySelector(".evidence-zoom-viewport img")?.naturalWidth > 0);
    await staff.keyboard.press("Escape");
    await record.getByLabel("Đã đối chiếu biên bản bàn giao và minh chứng").check();
    await record.getByLabel("Tình trạng phòng thực tế").selectOption("OTHER");
    await record.getByLabel("Mô tả tình trạng phòng").fill("QA · Phòng sạch, đủ thiết bị");
    await record.getByLabel("Điều kiện an toàn").selectOption("yes");
    await capture(staff, "staff-p4-inspection");
    await record.getByRole("button", { name: "Lưu kết quả kiểm tra" }).click();
    assert.equal(await record.getByRole("heading", { name: "Đã hoàn tất trả phòng" }).count(), 0);
    await record.getByRole("button", { name: "Xác nhận tiếp nhận lại phòng và thiết bị" }).click();
    await record.getByRole("heading", { name: "Đã hoàn tất trả phòng" }).waitFor();
    await capture(staff, "staff-p4-completed");
    await student.goto(normal + "/requests/" + fixture.normal.requestId);
    const own = student.getByRole("region", { name: "Kết quả trả phòng" });
    await own.getByText("Đã hoàn tất trả phòng", { exact: true }).waitFor();
    assert.equal(await own.getByRole("button", { name: "Xác nhận tiếp nhận lại phòng và thiết bị" }).count(), 0);
    assert(await student.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture(student, "student-p4-mobile", own);
  } finally { await Promise.all([staff.close(), student.close()]); }
  console.log("PASS Chromium staff inspected and completed P4, student saw result without staff controls");
}

async function demoScreens(browser) {
  const student = await login(browser, demo, "student");
  const advisor = await login(browser, demo, "advisor");
  const pdt = await login(browser, demo, "pdt", mobile);
  try {
    await student.locator(".sidebar-bottom").getByText("Chế độ kiểm thử", { exact: true }).waitFor();
    await student.goto(demo + "/create-request?type=room");
    await student.getByText(/Đăng ký trước ít nhất \d+ phút/).waitFor();
    await student.getByLabel("Giờ bắt đầu", { exact: true }).waitFor();
    await capture(student, "demo-minute-picker");
    await advisor.goto(demo + "/demo-outbox");
    await advisor.getByRole("heading", { name: "Hộp thư thử" }).waitFor();
    await advisor.getByRole("link", { name: new RegExp("Yêu cầu " + fixture.pending.id + "$") }).click();
    await advisor.locator(".detail-info").waitFor();
    assert(new URL(advisor.url()).hash.startsWith("#token="));
    await capture(advisor, "advisor-demo-confirmation");
    await pdt.goto(demo + "/returns/" + fixture.late.id);
    await pdt.getByRole("heading", { name: "Đã hoàn tất trả phòng" }).waitFor();
    await pdt.getByText(/Trả muộn/).first().waitFor();
    assert.equal(await pdt.getByRole("button", { name: "Xác nhận tiếp nhận lại phòng và thiết bị" }).count(), 0);
    await capture(pdt, "pdt-p4-mobile");
  } finally { await Promise.all([student.close(), advisor.close(), pdt.close()]); }
  console.log("PASS Demo minute picker, Outbox confirmation deep link and PDT read-only result");
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await launchBrowser();
  try { await staffInspection(browser); await demoScreens(browser); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
