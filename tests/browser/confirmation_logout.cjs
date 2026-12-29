const { launchBrowser } = require("./support.cjs");
const assert = require("node:assert/strict");

// Run against the built frontend. All identities, requests and API responses are synthetic.
const base = process.env.BASE_URL || "http://127.0.0.1:15442";
const tokenKey = "studenthub_demo_token";
const actors = Object.fromEntries(["STUDENT", "ADVISOR", "CLUB_MANAGER"].map((role, index) => [role, {
  role, id: index + 1, fullName: `QA ${role}`, email: `${role.toLowerCase()}@example.invalid`,
}]));
const validFor = { "X-Session-Remaining-Millis": "1800000" };
const linkExpiresAt = "2026-12-07T08:00:00Z";
const sessionUrl = (id) => `/requests/${id}#token=email-${id}`;

async function login(page, role) {
  await page.getByRole("button", { name: "Đăng nhập với tài khoản" }).click();
  await page.locator("#demo-email").fill(actors[role].email);
  await page.locator("#demo-password").fill("qa-fixture-password");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

async function assertDashboard(page, role) {
  await page.waitForURL(base + "/");
  await page.getByRole("button", { name: "Tài khoản" }).getByText(actors[role].fullName).waitFor();
  await (role === "STUDENT" ? page.locator(".overview-page") : page.getByRole("heading", {
    name: role === "ADVISOR" ? "Cố vấn học tập" : "Chủ nhiệm CLB", exact: true,
  })).waitFor();
}

async function logout(page) {
  const historyLength = await page.evaluate(() => history.length);
  const serverLogout = page.waitForResponse(response => response.url().endsWith("/api/auth/logout"));
  await page.getByRole("button", { name: "Tài khoản" }).click();
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  assert.equal((await serverLogout).status(), 204);
  await page.waitForURL(base + "/login");
  assert.equal(await page.evaluate(key => localStorage.getItem(key), tokenKey), null);
  assert.equal(await page.evaluate(() => history.state.usr), null);
  assert.equal(await page.evaluate(() => history.length), historyLength);
}

async function run() {
  const browser = await launchBrowser();
  const page = await browser.newPage();
  page.setDefaultTimeout(6_000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const sessions = new Map(), decisions = new Map();
  const approver = id => id % 2 ? actors.ADVISOR : actors.CLUB_MANAGER;
  let remaining = validFor;
  await page.route("**/api/**", route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api/, "");
    const token = request.headers().authorization?.replace(/^Bearer /, "");
    const user = sessions.get(token);
    if (path === "/auth/login") {
      const { email } = request.postDataJSON();
      const actor = Object.values(actors).find(item => item.email === email);
      const next = `qa-session-${sessions.size}-${crypto.randomUUID()}`;
      sessions.set(next, actor);
      return route.fulfill({ json: { user: actor, token: next }, headers: remaining });
    }
    if (!user) return route.fulfill({ status: 401, json: { message: "Phiên đã hết hạn." } });
    if (path === "/auth/logout") {
      sessions.delete(token);
      return route.fulfill({ status: 204 });
    }
    if (path === "/auth/me") return route.fulfill({ json: user, headers: remaining });
    if (path === "/time-policy") return route.fulfill({ json: {} });
    const match = /^\/requests\/(\d+)(?:\/(confirmation-recipient|confirm))?$/.exec(path);
    if (!match) return route.fulfill({ json: [] });
    const id = Number(match[1]);
    const signer = approver(id);
    const isSigner = user.id === signer.id;
    if (match[2] === "confirmation-recipient") return route.fulfill({ status: isSigner ? 204 : 403 });
    if (!isSigner && user.role !== "STUDENT") return route.fulfill({ status: 403 });
    if (match[2] === "confirm") {
      const { approved, reason, token: submittedToken } = request.postDataJSON();
      assert(isSigner && submittedToken === `email-${id}`);
      if (decisions.has(id)) return route.fulfill({ status: 409 });
      decisions.set(id, { level: 1, approved, reason, createdAt: "2026-12-07T00:10:00Z" });
    }
    const saved = decisions.get(id);
    return route.fulfill({ json: {
      id, code: `QA-${id}`, status: saved ? (saved.approved ? "PENDING_REVIEW" : "REJECTED") : "PENDING_CONFIRMATION",
      approverId: signer.id, approverName: signer.fullName, organizationType: id % 2 ? "CLASS" : "CLUB",
      studentName: actors.STUDENT.fullName, studentCode: "QA-001", organizationName: "QA", roomName: "QA",
      purpose: "Kiểm thử đăng nhập", attendees: 10, startAt: "2026-12-10T00:00:00Z", endAt: "2026-12-10T01:00:00Z",
      linkExpiresAt, approvals: saved ? [saved] : [], confirmationLinkValid: isSigner && !saved &&
        request.headers()["x-confirmation-token"] === `email-${id}`,
    } });
  });
  const wrongAccount = page.getByText("Vui lòng đăng nhập bằng tài khoản được phân công xác nhận.");
  const expiryNotice = page.getByText("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
  const approve = page.getByRole("button", { name: "Xác nhận yêu cầu", exact: true });

  try {
    await page.goto(base);
    await login(page, "STUDENT");
    await assertDashboard(page, "STUDENT");
    for (const [id, accepted] of [[11, true], [12, false], [13, false], [14, true]]) {
      const role = approver(id).role;
      await page.goto(`${base}/confirm?requestId=${id}&confirmationToken=email-${id}`);
      await wrongAccount.waitFor();
      await page.waitForURL(base + sessionUrl(id));
      assert.equal(await page.evaluate(key => localStorage.getItem(key), tokenKey), null);
      await login(page, role);
      await approve.waitFor();
      await page.getByRole("button", { name: "Đóng thông báo" }).click();
      const button = accepted ? approve : page.getByRole("button", { name: "Từ chối xác nhận", exact: true });
      await button.click();
      const dialog = page.getByRole("dialog");
      if (!accepted) await dialog.getByLabel("Lý do từ chối").fill("Lý do kiểm thử");
      const historyLength = await page.evaluate(() => history.length);
      await dialog.getByRole("button", { name: accepted ? "Xác nhận yêu cầu" : "Từ chối xác nhận", exact: true }).click();
      await page.waitForURL(`${base}/requests/${id}`);
      assert.equal(await page.evaluate(() => history.length), historyLength);
      const saved = page.getByText(accepted ? "Yêu cầu đã được xác nhận thành công" :
        "Bạn đã từ chối xác nhận yêu cầu này. Lý do: Lý do kiểm thử", { exact: true });
      await saved.waitFor();
      assert.equal(decisions.get(id).approved, accepted);
      await page.goto(base + sessionUrl(id));
      await saved.waitFor();
      assert.equal(await approve.count(), 0);
      await logout(page);
      await login(page, "STUDENT");
      await assertDashboard(page, "STUDENT");
    }
    console.log("PASS email link redirects, decision and rejection for both roles, URL cleanup, used-link view and student relogin");

    await logout(page);
    await login(page, "ADVISOR");
    await assertDashboard(page, "ADVISOR");
    await page.goto(base + sessionUrl(15));
    await approve.waitFor();
    await logout(page);
    await login(page, "CLUB_MANAGER");
    await assertDashboard(page, "CLUB_MANAGER");
    assert(!decisions.has(15));
    console.log("PASS manual logout clears an unused confirmation and allows another role");

    await logout(page);
    remaining = { "X-Session-Remaining-Millis": "0" };
    await page.goto(base + sessionUrl(15));
    await login(page, "ADVISOR");
    await expiryNotice.waitFor();
    await page.waitForURL(base + "/login");
    assert.equal(await page.evaluate(() => history.state.usr.afterLogin.hash), "#token=email-15");
    remaining = validFor;
    await login(page, "ADVISOR");
    await page.waitForURL(base + sessionUrl(15));
    await approve.waitFor();
    console.log("PASS confirmation link resumes after session expiry");

    await page.goto(`${base}/requests/17`);
    await page.getByText("Dùng liên kết còn hiệu lực trong hộp thư demo để xác nhận.").waitFor();
    const recipient = Promise.withResolvers();
    const recipientResult = Promise.withResolvers();
    await page.route("**/api/requests/17/confirmation-recipient", async route => {
      recipient.resolve();
      await recipientResult.promise;
      await route.fulfill({ status: 403 });
    });
    const cancelled = page.waitForEvent("requestfailed", {
      predicate: request => request.url().endsWith("/requests/17/confirmation-recipient"),
    });
    await page.evaluate(() => { window.location.hash = "token=email-17"; });
    await recipient.promise;
    await page.goBack();
    await cancelled;
    await logout(page);
    await login(page, "STUDENT");
    await assertDashboard(page, "STUDENT");
    recipientResult.resolve();
    console.log("PASS outdated recipient check is cancelled when leaving the link before switching accounts");

    await logout(page);
    await login(page, "ADVISOR");
    await assertDashboard(page, "ADVISOR");
    await page.goto(`${base}/requests/17`);
    const outbox = Promise.withResolvers();
    const outboxResult = Promise.withResolvers();
    await page.route("**/api/outbox", async route => {
      outbox.resolve();
      await outboxResult.promise;
      await route.fulfill({ json: [{ requestId: 17, expiresAt: linkExpiresAt, confirmationToken: "email-17" }] });
    });
    await page.getByRole("button", { name: "Mở liên kết từ hộp thư demo" }).click();
    await outbox.promise;
    await logout(page);
    await login(page, "STUDENT");
    await assertDashboard(page, "STUDENT");
    const outboxResponse = page.waitForResponse(response => response.url().endsWith("/api/outbox"));
    outboxResult.resolve();
    await (await outboxResponse).finished();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(page.url(), base + "/");
    assert.deepEqual(errors, []);
    console.log("PASS a delayed demo inbox response cannot restore confirmation context after manual logout");
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
