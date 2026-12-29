const { launchBrowser, loginFields } = require("./support.cjs");
/* Run against the disposable Compose demo database and its real frontend/API. */
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");

const base = process.env.BASE_URL || "http://localhost:5173";
const tokenKey = "studenthub_demo_token";
const remainingHeader = "x-session-remaining-millis";
const roles = [
  ["demo@vnu.edu.vn", "STUDENT"],
  ["cvht.demo@vnu.edu.vn", "ADVISOR"],
  ["clb.demo@vnu.edu.vn", "CLUB_MANAGER"],
  ["pdt.demo@vnu.edu.vn", "PDT"],
  ["staff.demo@example.invalid", "LECTURE_STAFF"],
];

const isOperator = role => ["PDT", "LECTURE_STAFF"].includes(role);

function shortenSession(token, seconds = 12) {
  const hash = createHash("sha256").update(token).digest("hex");
  const container = process.env.QA_POSTGRES_CONTAINER;
  const database = process.env.QA_POSTGRES_DATABASE || "studenthub";
  const service = container ? ["exec", "-i", container] : ["compose", "exec", "-T", "postgres"];
  const result = execFileSync(
    "docker",
    [
      ...service,
      "psql",
      "-U",
      "studenthub",
      "-d",
      database,
      "-v",
      "ON_ERROR_STOP=1",
      "-Atc",
      `UPDATE auth_sessions SET expires_at = clock_timestamp() + INTERVAL '${seconds} seconds' WHERE token_hash = '${hash}'`,
    ],
    { encoding: "utf8" },
  );
  assert.equal(result.trim(), "UPDATE 1");
}

function assertFreshSession(response, role) {
  assert.equal(response.status(), 200);
  const remaining = Number(response.headers()[remainingHeader]);
  const duration = isOperator(role) ? 43_200_000 : 1_800_000;
  assert(
    remaining > duration - 1_000 && remaining <= duration,
    `Unexpected session duration: ${remaining}`,
  );
}

async function run() {
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    async function login(email, role) {
      await page
        .getByRole("button", { name: "Đăng nhập với tài khoản" })
        .click();
      await loginFields(page, email);
      const response = page.waitForResponse((r) =>
        r.url().endsWith("/api/auth/login"),
      );
      await page
        .getByRole("button", { name: "Đăng nhập", exact: true })
        .click();
      const result = await response;
      assertFreshSession(result, role);
      const { token, user } = await result.json();
      assert.equal(user.role, role);
      await page.locator(".topbar").waitFor();
      if (isOperator(role)) {
        assert.equal(await page.locator(".session-pill").count(), 0);
        shortenSession(token);
        const refreshed = await page.request.get(`${base}/api/auth/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        assertFreshSession(refreshed, role);
      } else await page.getByText("Phiên: 30:00", { exact: true }).waitFor();
      return token;
    }
    await page.goto(base);
    for (const [email, role] of roles.slice(1)) {
      await login(email, role);
      await page.getByRole("button", { name: "Tài khoản" }).click();
      await page.getByRole("button", { name: "Đăng xuất" }).click();
    }
    const originalToken = await login(...roles[0]);
    const newsDates = await page
      .locator(".news-list .row-meta")
      .allTextContents();
    assert(
      newsDates.length > 0 &&
        newsDates.every((date) => /^\d{2}\/\d{2}\/\d{4}$/.test(date)),
    );
    shortenSession(originalToken);
    await page.reload();
    const secondTab = await context.newPage();
    await secondTab.goto(base);
    await secondTab.locator(".session-pill").waitFor();
    const clock = page.locator(".session-pill");
    await clock.getByText(/^Phiên: 00:(0[1-9]|1[0-2])$/).waitFor();
    await page.getByRole("button", { name: "Thủ tục hành chính" }).click();
    await page.getByRole("link", { name: "Danh sách yêu cầu" }).click();
    await page.waitForURL("**/requests");
    assert.match(await clock.innerText(), /^Phiên: 00:(0[0-9]|1[0-2])$/);

    await Promise.all([
      page.waitForURL("**/login", { timeout: 16_000 }),
      secondTab.waitForURL("**/login", { timeout: 16_000 }),
    ]);
    await secondTab
      .getByText("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.")
      .waitFor();
    await secondTab.close();
    await page
      .getByText("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.")
      .waitFor();
    assert.equal(
      await page.evaluate((key) => localStorage.getItem(key), tokenKey),
      null,
    );
    const rejected = await page.request.get(`${base}/api/auth/me`, {
      headers: { Authorization: `Bearer ${originalToken}` },
    });
    assert.equal(rejected.status(), 401);

    const newToken = await login(...roles[0]);
    assert.notEqual(newToken, originalToken);
    await page.waitForURL("**/requests");
    // An already expired token encountered during boot must take the same path.
    shortenSession(newToken, 0);
    const expiredOnServer = await page.request.get(`${base}/api/auth/me`, {
      headers: { Authorization: `Bearer ${newToken}` },
    });
    assert.equal(
      expiredOnServer.status(),
      401,
      "The server must reject an expired token before the browser logs out",
    );
    await page.reload();
    await page.waitForURL("**/login");
    await page
      .getByText("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.")
      .waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "PASS role-specific session duration and operator renewal, reload, navigation, expiry, relogin and news dates",
    );
  } finally {
    await browser.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
