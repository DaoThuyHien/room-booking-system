const { launchBrowser, loginFields } = require("./support.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const base = process.env.BASE_URL || "http://localhost:15173";
const baseline = process.env.BASELINE_DIST;
const output = process.env.UI_ARTIFACTS || "test-results/p3";
const fixture = JSON.parse(process.argv[2]);
const roles = {
  student: "Sinh viên",
  staff: "Nhân viên phòng chờ giảng",
  pdt: "PĐT",
};
const viewports = {
  desktop: { width: 1440, height: 1000 },
  mobile: { width: 390, height: 844 },
};

async function login(browser, role, viewport, previous = false) {
  const page = await browser.newPage({ viewport, locale: "vi-VN" });
  if (previous) await page.route(base + "/**", route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/")) return route.continue();
    const file = route.request().isNavigationRequest() ? "index.html" : url.pathname;
    return route.fulfill({ path: path.join(baseline, file) });
  });
  await page.goto(base);
  await page.getByRole("button", { name: "Đăng nhập với tài khoản" }).click();
  await loginFields(page, roles[role]);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.locator(".sidebar").waitFor({ state: "attached" });
  return page;
}

async function capture(page, name, locator = page) {
  await page.evaluate(() => document.fonts.ready);
  return locator.screenshot({
    path: path.join(output, name + ".png"),
    ...(locator === page ? { fullPage: true } : {}),
    animations: "disabled",
    mask: [page.locator(".session-pill")],
  });
}

async function open(page, route, selector) {
  await page.goto(base + route, { waitUntil: "networkidle" });
  await page.locator(selector).first().waitFor();
}

async function regression(browser, viewport, size) {
  const prior = await login(browser, "student", viewport, true);
  const current = await login(browser, "student", viewport);
  try {
    for (const [name, route, selector] of [
      ["dashboard", "/", ".main-content"],
      ["form", "/create-request?type=room", "#purpose"],
      ["requests", "/requests", ".requests-panel"],
    ]) {
      await Promise.all([open(prior, route, selector), open(current, route, selector)]);
      const [before, after] = await Promise.all([
        capture(prior, size + "-" + name + "-before"),
        capture(current, size + "-" + name + "-after"),
      ]);
      assert(before.equals(after), "Unexpected visual change " + size + " " + name);
    }
  } finally {
    await Promise.all([prior.close(), current.close()]);
  }
  console.log("PASS student baseline screenshot comparison " + size);
}

async function verify(browser, role, viewport, size) {
  const page = await login(browser, role, viewport);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  try {
    const id = role === "staff" ? fixture.staffHandover : fixture.pdtHandover;
    const selector = role === "student" ? ".p3-session" : ".p3-panel";
    await open(page, "/handovers/" + id, selector);
    const panel = page.locator(selector);
    assert.doesNotMatch(await panel.innerText(), /Camunda|worker|workflow/i);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (role === "student") {
      await panel.getByRole("button", { name: "Gia hạn", exact: true }).waitFor();
      await panel.getByRole("button", { name: "Báo cáo sự cố", exact: true }).waitFor();
      assert.equal(await panel.getByRole("button", { name: "Khóa phòng do sự cố" }).count(), 0);
    } else if (role === "staff") {
      await panel.getByRole("button", { name: "Lưu biên bản thay thế" }).waitFor();
      assert.equal(await panel.getByRole("button", { name: "Gửi yêu cầu gia hạn" }).count(), 0);
    } else {
      await panel.getByText("Lịch mượn cần phối hợp", { exact: true }).waitFor();
      assert.equal(await panel.getByRole("button", { name: "Lưu biên bản thay thế" }).count(), 0);
    }
    await capture(page, role + "-" + size, panel);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
  console.log("PASS P3 " + role + " " + size);
}

async function submitFromWebsite(browser) {
  const page = await login(browser, "student", viewports.desktop);
  try {
    await open(page, "/handovers/" + fixture.pdtHandover, ".p3-session");
    const panel = page.locator(".p3-session");
    const nextEnd = await page.evaluate(async id => {
      const token = localStorage.getItem("studenthub_demo_token");
      const response = await fetch("/api/handovers/" + id + "/use", { headers: { Authorization: "Bearer " + token } });
      const [row] = await response.json();
      const end = new Date(Date.parse(row.endAt) + 6 * 60 * 1000);
      return new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Ho_Chi_Minh",
      }).format(end);
    }, fixture.pdtHandover);
    await panel.getByRole("button", { name: "Gia hạn", exact: true }).click();
    await panel.getByLabel("Giờ kết thúc mới").fill(nextEnd);
    await panel.getByRole("button", { name: "Gửi yêu cầu gia hạn" }).click();
    await panel.getByRole("status").getByText(/Đã gia hạn đến/).waitFor();
    await panel.getByRole("button", { name: "Báo cáo sự cố", exact: true }).click();
    await panel.getByLabel("Mô tả sự cố").fill("Kiểm thử báo sự cố từ website QA");
    await panel.getByRole("button", { name: "Gửi báo cáo sự cố" }).click();
    await panel.getByText("Kiểm thử báo sự cố từ website QA", { exact: true }).waitFor();
    const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jrX0AAAAASUVORK5CYII=", "base64");
    await panel.getByRole("button", { name: "Trả phòng", exact: true }).click();
    await panel.locator(".return-upload input[type=file]").setInputFiles(["phong.png","thiet-bi.png"].map(name => ({
      name, mimeType: "image/png", buffer: image,
    })));
    await panel.getByRole("button", { name: "Gửi yêu cầu trả phòng" }).click();
    await panel.getByText("Chờ kiểm tra trả phòng", { exact: true }).waitFor();
    assert.equal(await panel.getByRole("button", { name: "Gửi yêu cầu gia hạn" }).count(), 0);
  } finally {
    await page.close();
  }
  console.log("PASS student extends, reports an incident and submits return photos in Chromium");
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await launchBrowser();
  try {
    for (const [size, viewport] of Object.entries(viewports)) {
      for (const role of Object.keys(roles)) await verify(browser, role, viewport, size);
      if (baseline) await regression(browser, viewport, size);
    }
    await submitFromWebsite(browser);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
