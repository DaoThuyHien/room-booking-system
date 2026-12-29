const { launchBrowser, loginFields } = require("./support.cjs");
/* Real browser + real REST/DB/Camunda; run against normal business timer settings. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const base = process.env.BASE_URL || "http://localhost:5173";
const mode = process.env.BOOKING_MODE || "SINGLE_DAY";
const artifacts = path.resolve(process.env.UI_ARTIFACTS || "test-results/ui");
fs.mkdirSync(artifacts, { recursive: true });
const failures = [];
let student, requestId;

async function login(browser, email, name) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    locale: "vi-VN",
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => failures.push(`${name}: ${error.message}`));
  await page.goto(base);
  await page.getByRole("button", { name: "Đăng nhập với tài khoản" }).click();
  await loginFields(page, email);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.locator(".sidebar").waitFor();
  return page;
}

async function call(page, method, apiPath, data) {
  const token = await page.evaluate(() =>
    localStorage.getItem("studenthub_demo_token"),
  );
  const response = await page.request.fetch(`${base}/api${apiPath}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    ...(data ? { data } : {}),
  });
  assert(
    response.ok(),
    `${method} ${apiPath}: HTTP ${response.status()} ${await response.text()}`,
  );
  return response.status() === 204 ? null : response.json();
}

async function waitStatus(page, id, expected) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const detail = await call(page, "GET", `/requests/${id}`);
    if (detail.status === expected) return detail;
    assert(
      ![
        "REJECTED",
        "CONFLICT",
        "EXPIRED",
        "REVIEW_EXPIRED",
        "CANCELLED",
      ].includes(detail.status),
      `Unexpected ${detail.status}`,
    );
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  throw new Error(`Request ${id} did not reach ${expected}`);
}

async function screenshot(page, name, fullPage = true) {
  await page.screenshot({
    path: path.join(artifacts, `${name}.png`),
    fullPage,
  });
}

(async () => {
  const browser = await launchBrowser();
  try {
    const loginPage = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
    });
    await loginPage.goto(base);
    await screenshot(loginPage, "01-login");
    await loginPage.close();

    student = await login(browser, "demo@vnu.edu.vn", "student");
    await screenshot(student, "02-overview");
    await student.getByRole("button", { name: "Thủ tục hành chính" }).click();
    await student
      .locator("nav")
      .getByRole("link", { name: "Tạo yêu cầu", exact: true })
      .click();
    assert.equal(
      await student.locator("#request-type").inputValue(),
      "certificate",
    );
    await screenshot(student, "03-certificate-type");
    await student.locator("#request-type").selectOption("room");
    await student.waitForFunction(
      () => document.querySelector("#profile-class")?.value === "K71-DEMO",
    );
    await student.locator(".toast").waitFor({ state: "hidden" });
    const representative = student.getByRole("region", {
      name: "Đối tượng đại diện",
    });
    for (const input of await representative.locator("input").all())
      assert((await input.getAttribute("readonly")) !== null);
    async function captureRepresentative(name) {
      await representative.evaluate((el) =>
        window.scrollTo(
          0,
          el.getBoundingClientRect().top + window.scrollY - 108,
        ),
      );
      await screenshot(student, name, false);
    }
    await captureRepresentative("class");
    await representative
      .getByRole("button", { name: "Câu lạc bộ", exact: true })
      .click();
    const picker = representative.getByRole("combobox");
    await picker.click();
    await student
      .getByRole("option", { name: "Câu lạc bộ Âm nhạc Demo" })
      .waitFor();
    await picker.fill("absent-qa");
    await student.getByText("Không tìm thấy câu lạc bộ.").waitFor();
    await picker.fill("DO H");
    await student
      .getByRole("option", { name: "Câu lạc bộ Đồ họa Demo" })
      .waitFor();
    await captureRepresentative("club-suggestions");
    await picker.press("ArrowDown");
    await picker.press("Enter");
    assert.equal(await picker.inputValue(), "CÂU LẠC BỘ ĐỒ HỌA DEMO");
    await student
      .getByLabel("Họ và tên chủ nhiệm CLB")
      .fill("Chủ nhiệm CLB Demo");
    await student.getByLabel("Email chủ nhiệm CLB").fill("clb.demo@vnu.edu.vn");
    await captureRepresentative("club");
    await representative
      .getByRole("button", { name: "Khác", exact: true })
      .click();
    assert.equal(
      await student.getByLabel("Email giảng viên phụ trách").inputValue(),
      "",
    );
    await student.getByLabel("Tên nhóm / Lab").fill("Nhóm học tập Demo");
    await student.getByLabel("Họ và tên giảng viên phụ trách").fill("Cố vấn Demo");
    await student.getByLabel("Vai trò giảng viên phụ trách").fill("Phụ trách nhóm");
    await student
      .getByLabel("Email giảng viên phụ trách")
      .fill("cvht.demo@vnu.edu.vn");
    await captureRepresentative("other");
    await representative
      .getByRole("button", { name: "Câu lạc bộ", exact: true })
      .click();
    assert.equal(await picker.inputValue(), "");
    assert.equal(
      await student.getByLabel("Email chủ nhiệm CLB").inputValue(),
      "",
    );
    await representative
      .getByRole("button", { name: "Lớp", exact: true })
      .click();
    await student
      .locator("#purpose")
      .fill(`Kiểm thử giao diện P1 ${Date.now()}`);
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + 65 + Math.floor(Math.random() * 100));
    if (date.getUTCDay() === 0) date.setUTCDate(date.getUTCDate() + 1);
    if (mode !== "SINGLE_DAY")
      date.setUTCDate(date.getUTCDate() + ((8 - date.getUTCDay()) % 7));
    const day = date.toISOString().slice(0, 10);
    await student.locator("#booking-mode").selectOption(mode);
    await student.locator("#first-day").fill(day);
    if (mode !== "SINGLE_DAY") {
      date.setUTCDate(date.getUTCDate() + 2);
      await student.locator("#last-day").fill(date.toISOString().slice(0, 10));
    }
    await student.locator("#startAt-hour").selectOption("14");
    await student.locator("#startAt-minute").selectOption("00");
    await student.locator("#endAt-hour").selectOption("15");
    await student.locator("#endAt-minute").selectOption("00");
    async function selectAvailableRoom(type) {
      const [response] = await Promise.all([
        student.waitForResponse((res) => {
          const url = new URL(res.url());
          return url.pathname === "/api/rooms" &&
            url.searchParams.get("representativeType") === type &&
            url.searchParams.get("recommend") === "true";
        }),
        student
          .getByRole("button", { name: "Kiểm tra phòng khả dụng", exact: true })
          .click(),
      ]);
      assert(response.ok(), `Room lookup for ${type}: HTTP ${response.status()}`);
      const first = student.locator("input[name=booking-room]:enabled").first();
      await first.check();
      assert(await first.isChecked());
    }
    await selectAvailableRoom("CLASS");
    // Changing the representative invalidates the previous room search.
    await representative
      .getByRole("button", { name: "Câu lạc bộ", exact: true })
      .click();
    await picker.click();
    await student
      .getByRole("option", { name: "Câu lạc bộ Đồ họa Demo" })
      .click();
    await student
      .getByLabel("Họ và tên chủ nhiệm CLB")
      .fill("Chủ nhiệm CLB Demo");
    await student.getByLabel("Email chủ nhiệm CLB").fill("clb.demo@vnu.edu.vn");
    const submit = student.getByRole("button", {
      name: "Gửi yêu cầu đăng ký",
      exact: true,
    });
    assert(await submit.isDisabled(), "Class room must not carry over to club");
    await selectAvailableRoom("CLUB");
    assert(await submit.isEnabled());
    // Matching text and valid signer fields must not restore a cleared club ID.
    await picker.fill("Câu lạc bộ Đồ họa");
    await picker.fill("Câu lạc bộ Đồ họa Demo");
    await picker.press("Escape");
    const chair = student.getByLabel("Họ và tên chủ nhiệm CLB");
    const email = student.getByLabel("Email chủ nhiệm CLB");
    assert.equal(await chair.inputValue(), "");
    assert.equal(await email.inputValue(), "");
    await chair.fill("Chủ nhiệm CLB Demo");
    await email.fill("clb.demo@vnu.edu.vn");
    assert(await submit.isDisabled());
    await representative
      .getByRole("button", { name: "Lớp", exact: true })
      .click();
    await student.waitForFunction(
      () => document.querySelector("#profile-class")?.value === "K71-DEMO",
    );
    assert(await submit.isDisabled(), "Club room must not carry over to class");
    await selectAvailableRoom("CLASS");
    assert(await submit.isEnabled());
    await screenshot(student, "04-room-request-form");
    await submit.click();
    await student.waitForURL(/\/requests\/\d+$/);
    requestId = Number(new URL(student.url()).pathname.split("/").pop());
    const submitted = await waitStatus(
      student,
      requestId,
      "PENDING_CONFIRMATION",
    );
    assert.equal(submitted.bookingMode, mode);
    const sessionCount = mode === "SINGLE_DAY" ? 1 : 3;
    assert.equal(submitted.sessions.length, sessionCount);
    assert(
      submitted.processInstanceKey,
      "Real Camunda process key is required",
    );

    const advisor = await login(browser, "cvht.demo@vnu.edu.vn", "advisor");
    // Read the generated email as the recipient, then exercise its link in the browser.
    const mail = (await call(advisor, "GET", "/outbox")).find(
      (item) => item.requestId === requestId && item.confirmationToken,
    );
    assert(mail, "Expected a confirmation email for this request");
    await advisor.goto(
      base +
        "/confirm/" +
        requestId +
        "#token=" +
        encodeURIComponent(mail.confirmationToken),
    );
    await advisor
      .locator(".schedule-preview li")
      .nth(sessionCount - 1)
      .waitFor();
    await advisor
      .getByRole("button", { name: "Xác nhận yêu cầu", exact: true })
      .click();
    const confirmDialog = advisor.getByRole("dialog");
    assert.equal(
      await confirmDialog.locator("h2").innerText(),
      "Xác nhận yêu cầu mượn phòng",
    );
    const summary = confirmDialog.locator(".confirmation-summary");
    const summaryText = await summary.innerText();
    for (const field of [
      submitted.code,
      submitted.studentName,
      submitted.studentCode,
      submitted.organizationName,
      submitted.roomName,
      submitted.purpose,
      `${submitted.attendees} người`,
    ]) {
      assert(
        summaryText.includes(field),
        "Confirmation dialog must show the saved application details",
      );
    }
    assert.equal(await summary.locator("li").count(), sessionCount);
    const stillPending = await call(student, "GET", `/requests/${requestId}`);
    assert.equal(stillPending.levelOneApproved, null);

    await advisor.setViewportSize({ width: 390, height: 844 });
    await screenshot(advisor, "04b-confirm-mobile");
    assert.equal(
      await confirmDialog
        .locator("h2")
        .evaluate((el) => getComputedStyle(el).fontSize),
      "19px",
    );
    assert(
      (await confirmDialog
        .locator("textarea")
        .evaluate((el) => parseFloat(getComputedStyle(el).fontSize))) >= 14,
    );
    await confirmDialog
      .getByRole("button", { name: "Xác nhận yêu cầu", exact: true })
      .click();
    await waitStatus(student, requestId, "PENDING_REVIEW");

    const savedDecision = "Yêu cầu đã được xác nhận thành công";
    await advisor.getByText(savedDecision, { exact: true }).waitFor();
    await advisor.reload();
    await advisor.getByText(savedDecision, { exact: true }).waitFor();
    assert.equal(
      await advisor.locator(".detail-title .badge").innerText(),
      "Đã đồng ý",
    );
    await screenshot(advisor, "04c-confirmed-mobile");
    assert.equal(await advisor.locator(".progress-panel").count(), 0);
    assert.equal(
      await advisor
        .getByText("Đang chờ Phòng Đào tạo xét duyệt", { exact: true })
        .count(),
      0,
    );
    assert.equal(
      await advisor
        .getByRole("button", { name: "Xác nhận yêu cầu", exact: true })
        .count(),
      0,
    );
    const returningAdvisor = await login(
      browser,
      "cvht.demo@vnu.edu.vn",
      "advisor-relogin",
    );
    await returningAdvisor.goto(
      base +
        "/confirm/" +
        requestId +
        "#token=" +
        encodeURIComponent(mail.confirmationToken),
    );
    await returningAdvisor.getByText(savedDecision, { exact: true }).waitFor();
    assert.equal(
      await returningAdvisor
        .getByRole("button", { name: "Xác nhận yêu cầu", exact: true })
        .count(),
      0,
    );

    const pdt = await login(browser, "pdt.demo@vnu.edu.vn", "pdt");
    await pdt.goto(`${base}/requests/${requestId}`);
    await pdt
      .locator(".schedule-preview li")
      .nth(sessionCount - 1)
      .waitFor();
    assert.equal(await pdt.locator(".progress-panel").count(), 0);
    assert.equal(
      await pdt
        .getByText("Đang chờ Phòng Đào tạo xét duyệt", { exact: true })
        .count(),
      0,
    );
    await screenshot(pdt, "05-pdt-review");
    const policy = await call(pdt, "GET", "/time-policy");
    if (!policy.reviewAllowedNow) {
      assert.equal(
        await pdt
          .getByRole("button", { name: "Phê duyệt yêu cầu", exact: true })
          .count(),
        0,
      );
      assert(
        (await pdt.locator("body").innerText()).includes(
          "Chỉ có thể xét duyệt trong giờ làm việc và trước giờ sử dụng.",
        ),
      );
      await student.setViewportSize({ width: 390, height: 844 });
      await student.goto(`${base}/create-request?type=room`);
      await student.locator("#purpose").waitFor();
      assert(
        await student.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await screenshot(student, "mobile-time-policy");
      assert.deepEqual(failures, []);
      console.log(
        JSON.stringify({
          result: "PASS",
          scope:
            "PDT outside-hours guard and 390px; approval scenarios require working hours",
          requestId,
        }),
      );
      return;
    }
    await pdt
      .getByRole("button", { name: "Phê duyệt yêu cầu", exact: true })
      .click();
    const reviewDialog = pdt.getByRole("dialog");
    await screenshot(pdt, "05b-review-dialog");
    assert.equal(
      await reviewDialog
        .locator("h2")
        .evaluate((el) => getComputedStyle(el).fontSize),
      "19px",
    );
    await reviewDialog
      .getByRole("button", { name: "Phê duyệt yêu cầu", exact: true })
      .click();
    const approved = await waitStatus(student, requestId, "APPROVED");
    await student.reload();
    await student.locator(".detail-title .badge-green").waitFor();
    const completedSteps = await student
      .locator(".progress-step.complete small")
      .allTextContents();
    assert(
      completedSteps.length >= 3 &&
        completedSteps.every((text) => text.includes("Đã hoàn thành") && !text.includes("Chưa thực hiện")),
      "Submission, confirmation and approval must be marked complete",
    );
    await screenshot(student, "06-approved-detail");
    await student.goto(`${base}/requests`);
    await student.locator(".requests-table").waitFor();
    await screenshot(student, "07-request-list");

    // Simulated timetable import creates a real EX14 conflict; PDT resolves it in the UI.
    const conflict = await call(pdt, "POST", "/timetable-sync", {
      externalKey: `ui-conflict-${Date.now()}`,
      roomId: approved.roomId,
      title: `Lớp học phần kiểm thử UI ${requestId}`,
      startAt: approved.sessions.at(-1).startAt,
      endAt: approved.sessions.at(-1).endAt,
    });
    assert.equal(conflict.status, "PENDING_RESOLUTION");
    await pdt.goto(`${base}/conflicts`);
    const conflictCard = pdt
      .locator(".timetable-conflict")
      .filter({ hasText: `Lớp học phần kiểm thử UI ${requestId}` });
    await conflictCard
      .getByRole("button", { name: "Bố trí lịch học thay thế" })
      .click();
    const resolutionDialog = pdt.getByRole("dialog");
    await resolutionDialog
      .getByRole("button", { name: "Kiểm tra phòng thay thế" })
      .click();
    const firstAvailable = resolutionDialog
      .locator('#replacement-room option:not([disabled]):not([value=""])')
      .first();
    await firstAvailable.waitFor({ state: "attached" });
    await resolutionDialog
      .locator("#replacement-room")
      .selectOption(await firstAvailable.getAttribute("value"));
    await resolutionDialog
      .locator("#replacement-reason")
      .fill(
        "Đã phối hợp bố trí phòng học khác; giữ nguyên lịch mượn đã duyệt.",
      );
    await screenshot(pdt, "08-timetable-resolution");
    await resolutionDialog
      .getByRole("button", { name: "Xác nhận bố trí lịch học", exact: true })
      .click();
    await resolutionDialog.waitFor({ state: "hidden" });
    const resolved = (await call(pdt, "GET", "/timetable-conflicts")).find(
      (row) => row.id === conflict.id,
    );
    assert.equal(resolved.status, "RESOLVED");
    assert.equal(
      (await call(student, "GET", `/requests/${requestId}`)).status,
      "APPROVED",
    );

    const club = await login(browser, "clb.demo@vnu.edu.vn", "club");
    await club.goto(`${base}/requests`);
    await screenshot(club, "09-club-requests");

    await student.setViewportSize({ width: 390, height: 844 });
    await student.goto(`${base}/create-request?type=room`);
    await student.locator("#purpose").waitFor();
    assert(
      await student.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Mobile page must not overflow horizontally",
    );
    await screenshot(student, "10-mobile-form");
    await student.getByRole("button", { name: "Mở menu", exact: true }).click();
    await student
      .locator("nav")
      .getByRole("link", { name: "Danh sách yêu cầu", exact: true })
      .click();
    await student.locator(".requests-table").waitFor();
    assert(
      await student.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Mobile list must contain its table scroll",
    );
    await screenshot(student, "11-mobile-list");
    assert.deepEqual(failures, [], "Browser JavaScript errors");
    console.log(
      JSON.stringify(
        {
          result: "PASS",
          roles: 4,
          mode,
          requestId,
          processInstanceKey: submitted.processInstanceKey,
          screenshots: artifacts,
        },
        null,
        2,
      ),
    );
  } finally {
    if (student && requestId)
      await call(student, "POST", `/requests/${requestId}/cancel`, {
        reason: "Hoàn tất kiểm thử giao diện tự động.",
      }).catch((error) => console.error("Cleanup:", error.message));
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
