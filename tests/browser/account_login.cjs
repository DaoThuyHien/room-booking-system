const assert = require("node:assert/strict");
const fs = require("node:fs");
const { launchBrowser, accounts } = require("./support.cjs");

const base = process.env.BASE_URL || "http://localhost:15203";
const output = process.env.UI_ARTIFACTS || "test-results/final-login";
const password = process.env.QA_DEMO_PASSWORD;
if (!password) throw new Error("Set QA_DEMO_PASSWORD for isolated QA.");

async function open(page) {
  await page.goto(base);
  await page.getByRole("button", { name: "Đăng nhập với tài khoản" }).click();
  await page.getByRole("heading", { name: "Đăng nhập tài khoản" }).waitFor();
}

async function response(page, submit) {
  const result = page.waitForResponse(response => response.url().endsWith("/api/auth/login"));
  await submit();
  return result;
}

async function run() {
  const browser = await launchBrowser();
  try {
    fs.mkdirSync(output, { recursive: true });
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      const page = await browser.newPage({ viewport });
      await open(page);
      const form = page.locator(".account-form");
      const email = page.locator("#demo-email");
      const pass = page.locator("#demo-password");
      const auth = form.getByRole("button", { name: "Đăng nhập", exact: true });
      const list = form.getByRole("listbox");
      assert.equal(await form.locator("select").count(), 0);
      assert.equal(await list.count(), 0);
      assert.equal(await email.getAttribute("autocomplete"), "username");
      assert.equal(await pass.getAttribute("autocomplete"), "current-password");
      assert(await page.evaluate(() => {
        const fields = [...document.querySelectorAll(".account-input > input, .account-input > select")];
        const frames = fields.map(el => el.getBoundingClientRect());
        const icons = [...document.querySelectorAll(".account-field-icon")];
        return frames.every(frame => frame.height === frames[0].height && frame.width === frames[0].width) &&
          icons.every((icon, i) => {
            const bounds = icon.getBoundingClientRect();
            return bounds.left > frames[i].left && bounds.right <= frames[i].right;
          }) && document.documentElement.scrollWidth <= innerWidth;
      }));
      for (const [account, wrongPassword] of [
        ["unknown-qa@example.invalid", password],
        [accounts.STUDENT[1], "wrong-password"],
      ]) {
        await email.fill(account);
        await pass.fill(wrongPassword);
        assert.equal((await response(page, () => auth.click())).status(), 401);
        await form.getByText(/Email hoặc mật khẩu/).waitFor();
        assert.equal(await page.evaluate(() => localStorage.length), 0);
      }
      if (viewport.width > 500) await page.locator(".account-modal").screenshot({ path: output + "/popup.png" });
      const identities = [...Object.entries(accounts).map(([role, [, address]]) => [role, address]),
        ["ADVISOR", "research.demo@example.invalid"]];
      for (const [userRole, address] of identities) {
        await email.fill(address);
        await pass.fill(password);
        const success = await response(page, () => pass.press("Enter"));
        assert.equal(success.status(), 200);
        assert.equal((await success.json()).user.role, userRole);
        const operator = ["PDT", "LECTURE_STAFF"].includes(userRole);
        const expected = (operator ? 12 * 60 : 30) * 60_000;
        const remaining = Number(success.headers()["x-session-remaining-millis"]);
        assert(remaining <= expected && remaining > expected - 1_000);
        await page.locator(".topbar").waitFor();
        assert.equal(await page.locator(".session-pill").count(), operator ? 0 : 1);
        const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("studenthub_remembered_accounts")));
        assert.equal(stored[0].email, address);
        assert(stored.every(entry => Object.keys(entry).sort().join(",") === "email,name,usedAt"));
        await page.getByRole("button", { name: "Tài khoản" }).click();
        await page.getByRole("button", { name: "Đăng xuất" }).click();
        await open(page);
      }
      assert.equal(await list.count(), 0);
      await email.focus();
      assert.equal(await list.getByRole("option").count(), identities.length);
      await list.getByText(accounts.STUDENT[1], { exact: true }).waitFor();
      await page.locator(".account-modal").screenshot({ path: output + "/suggestions-" + viewport.width + ".png" });
      await list.getByText(accounts.STUDENT[1], { exact: true }).click();
      assert.equal(await email.inputValue(), accounts.STUDENT[1]);
      assert.equal(await pass.inputValue(), "");
      assert.equal(await list.count(), 0);
      await pass.fill("visibility-check");
      await form.getByRole("button", { name: "Hiện mật khẩu" }).click();
      assert.equal(await pass.getAttribute("type"), "text");
      await form.getByRole("button", { name: "Ẩn mật khẩu" }).click();
      assert.equal(await pass.getAttribute("type"), "password");
      await form.getByRole("button", { name: "Tài khoản đã ghi nhớ" }).click();
      await list.getByText(accounts.PDT[1], { exact: true }).waitFor();
      await pass.click();
      assert.equal(await list.count(), 0);
      await page.reload();
      assert.equal(await page.locator(".topbar").count(), 0);
      await page.close();
      console.log("PASS Login, RBAC, role-specific session, logout, remembered suggestions and in-field icons", viewport.width);
    }
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
