const { launchBrowser } = require("./support.cjs");
const assert = require("node:assert/strict");
const base = process.env.BASE_URL || "http://localhost:5173";
const safe = "2026-12-05T16:30:00+07:00",
  end = "2026-12-05T17:00:00+07:00";
const row = {
  id: 42,
  code: "QA-SLA",
  roomName: "201-A",
  studentName: "Sinh viên QA",
  purpose: "Kiểm thử giao diện",
  organizationType: "CLASS",
  organizationName: "K71-DEMO",
  status: "PENDING_REVIEW",
  startAt: "2026-12-07T07:00:00+07:00",
  endAt: "2026-12-07T08:00:00+07:00",
  createdAt: "2026-12-05T07:00:00+07:00",
  pdtOverdueAt: end,
  pdtRemainingWorkingMinutes: 60,
  pdtUrgent: true,
  sessions: [],
  approvals: [],
};
const requests = [];
const errors = [];
async function run() {
  const browser = await launchBrowser();
  async function open(role, width) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(8000);
    page.on("pageerror", (error) => errors.push(error.message));
    await page.clock.setFixedTime(new Date("2026-12-05T00:00:00Z"));
    await page.addInitScript(() =>
      localStorage.setItem("studenthub_demo_token", "qa"),
    );
    await page.route("**/api/**", async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      if (path === "/api/auth/me")
        return route.fulfill({
          headers: { "X-Session-Remaining-Millis": "1800000" },
          json: { id: 1, role, fullName: "QA" },
        });
      if (path === "/api/academic/students/me")
        return route.fulfill({
          json: {
            classCode: "K71-DEMO",
            advisorName: "Cố vấn",
            advisorEmail: "qa@example.invalid",
          },
        });
      if (path === "/api/time-policy")
        return route.fulfill({ json: { serverTime: "2026-12-05T00:00:00Z" } });
      if (path === "/api/rooms")
        return route.fulfill({
          json: [
            {
              id: 1,
              name: "201-A",
              capacity: 60,
              available: true,
              recommended: true,
              timetableCovered: true,
            },
          ],
        });
      if (path === "/api/requests" && request.method() === "POST") {
        const data = request.postDataJSON();
        requests.push(data);
        if (!data.acceptReviewRisk)
          return route.fulfill({
            status: 409,
            json: {
              code: "PDT_REVIEW_TIME_RISK",
              message: "Nguy cơ không được xét duyệt kịp thời",
              safeConfirmationAt: safe,
            },
          });
        return route.fulfill({ status: 201, json: { id: 42 } });
      }
      if (path === "/api/requests") return route.fulfill({ json: [row] });
      if (path === "/api/requests/42")
        return route.fulfill({
          json:
            role === "PDT"
              ? row
              : {
                  ...row,
                  status: "PENDING_CONFIRMATION",
                  confirmationExpiresAt: safe,
                },
        });
      return route.fulfill({ json: [] });
    });
    return page;
  }
  try {
    const student = await open("STUDENT", 390);
    await student.goto(base + "/create-request?type=room");
    await student.locator("#first-day").fill("2026-12-07");
    await student.locator("#startAt-hour").selectOption("07");
    await student.locator("#startAt-minute").selectOption("00");
    await student.locator("#endAt-hour").selectOption("08");
    await student.locator("#endAt-minute").selectOption("00");
    await student.locator("#purpose").fill("Kiểm thử cảnh báo quỹ thời gian");
    await student
      .getByRole("button", { name: "Kiểm tra phòng khả dụng" })
      .click();
    await student.locator("input[name=booking-room]").first().check();
    const submit = student.getByRole("button", { name: "Gửi yêu cầu đăng ký" });
    await submit.click();
    const dialog = student.getByRole("dialog", {
      name: "Nguy cơ không được xét duyệt kịp thời",
    });
    await dialog.getByText("16:30 · 05/12/2026").waitFor();
    await dialog.getByRole("button", { name: "Điều chỉnh đơn" }).click();
    await dialog.waitFor({ state: "hidden" });
    await submit.click();
    await dialog.getByRole("button", { name: "Tiếp tục đăng ký" }).click();
    await student.waitForURL("**/requests/42");
    await student.getByText("Hạn xác nhận", { exact: true }).waitFor();
    assert.deepEqual(
      requests.map((r) => r.acceptReviewRisk),
      [false, false, true],
    );
    assert.equal(new Set(requests.map((r) => r.idempotencyKey)).size, 1);
    const pdt = await open("PDT", 1440);
    for (const path of ["/requests", "/requests/42"]) {
      await pdt.goto(base + path);
      await pdt.getByText("GẤP", { exact: true }).waitFor();
      await pdt.getByText("Còn 1 giờ làm việc").waitFor();
      await pdt.getByText("Hạn xét duyệt: 17:00 · 05/12/2026").waitFor();
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS Chromium mobile warning/adjust/continue and request deadline, desktop PDT urgency list and detail",
    );
  } finally {
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
