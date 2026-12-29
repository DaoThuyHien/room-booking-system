const { existsSync } = require("node:fs");
const { chromium } = require("playwright");

// Use the configured executable, then the Playwright install, then system Chromium.
function launchBrowser() {
  const system = "/usr/bin/chromium";
  const executablePath = process.env.BROWSER_PATH ||
    (!existsSync(chromium.executablePath()) && existsSync(system) ? system : undefined);
  return chromium.launch({ headless: true, executablePath });
}

const accounts = {
  STUDENT: ["Sinh viên", "demo@vnu.edu.vn"],
  ADVISOR: ["CVHT", "cvht.demo@vnu.edu.vn"],
  CLUB_MANAGER: ["Chủ nhiệm CLB", "clb.demo@vnu.edu.vn"],
  PDT: ["PĐT", "pdt.demo@vnu.edu.vn"],
  LECTURE_STAFF: ["Nhân viên phòng chờ giảng", "staff.demo@example.invalid"],
};

async function loginFields(page, account) {
  const role = Object.hasOwn(accounts, account) ? account :
    Object.keys(accounts).find(key => accounts[key].includes(account));
  if (!role) throw new Error("Unknown QA role or email");
  const [label, email] = accounts[role];
  const select = page.locator("#demo-role");
  const username = page.locator("#demo-email");
  await username.or(select).first().waitFor();
  if (!(await username.count())) {
    await select.selectOption({ label });
    return;
  }
  if (await select.count()) await select.selectOption(role);
  const password = process.env.QA_DEMO_PASSWORD;
  if (!password) throw new Error("Set QA_DEMO_PASSWORD to the password for the isolated demo accounts.");
  await username.fill(email);
  await page.locator("#demo-password").fill(password);
}

module.exports = { launchBrowser, loginFields, accounts };
