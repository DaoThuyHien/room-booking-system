const { launchBrowser, loginFields } = require("./support.cjs");
// Frontend-only interaction tests. API routes are explicit fixtures, not evidence of backend integration.
const assert = require("node:assert/strict");
const base = process.env.BASE_URL || "http://localhost:5173";
const user = {
  id: 1,
  fullName: "Sinh viên Demo",
  email: "demo@vnu.edu.vn",
  userCode: "SV-DEMO-01",
  role: "STUDENT",
};
(async () => {
  const browser = await launchBrowser();
  let failures = [];
  try {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({
        viewport: { width, height: 1000 },
        timezoneId: "America/Los_Angeles",
      });
      const page = await context.newPage();
      page.on("pageerror", (e) => failures.push(e.message));
      await page.clock.install({ time: new Date("2026-11-18T07:30:25Z") });
      await page.clock.pauseAt(new Date("2026-11-18T07:30:25Z"));
      let roomCalls = 0,
        postCalls = 0,
        delayed,
        availabilityChanged = false;
      await page.route("**/api/**", async (route) => {
        const p = new URL(route.request().url()).pathname;
        const fulfill = (data) =>
          route.fulfill({
            json: data,
            headers:
              p === "/api/auth/login" || p === "/api/auth/me"
                ? // The picker scenarios move the browser clock by over an hour.
                  { "X-Session-Remaining-Millis": "7200000" }
                : undefined,
          });
        if (p === "/api/auth/login")
          return fulfill({ token: "picker-fixture", user });
        if (p === "/api/auth/me") return fulfill(user);
        if (p === "/api/time-policy")
          return fulfill({academicWindow:{firstDay:"2026-09-07",lastDay:"2026-12-20"}});
        if (p === "/api/academic/students/me")
          return fulfill({classCode:"K71-DEMO",advisorName:"Cố vấn Demo",advisorEmail:"cvht.demo@vnu.edu.vn"});
        if (p === "/api/requests/99" || p === "/api/requests/100")
          return fulfill({
            id: 99,
            organizationId: 1,
            organizationType: "CLASS",
            approverId: 2,
            purpose: "Điều chỉnh dữ liệu cũ",
            startAt: p.endsWith("100")
              ? "2026-11-21T07:30:25.123456Z"
              : "2026-11-20T07:30:00Z",
            endAt: "2026-11-20T08:30:00Z",
            attendees: 20,
          });
        if (p === "/api/rooms") {
          roomCalls++;
          if (delayed) {
            const resume = delayed;
            delayed = null;
            await resume;
          }
          return fulfill([
            {
              id: 1,
              name: "Phòng Demo",
              building: "G2",
              capacity: 60,
              available: !availabilityChanged,
              status: "AVAILABLE",
            },
            {
              id: 2,
              name: "Phòng có lịch học",
              building: "G2",
              capacity: 75,
              available: false,
              reason: "Trùng lịch học",
            },
          ]);
        }
        if (p === "/api/requests" && route.request().method() === "POST") {
          postCalls++;
          return fulfill({ id: 1 });
        }
        return fulfill([]);
      });
      await page.goto(base + "/create-request?type=room");
      await page
        .getByRole("button", { name: "Đăng nhập với tài khoản" })
        .click();
      await loginFields(page, user.email);
      await page
        .getByRole("button", { name: "Đăng nhập", exact: true })
        .click();
      await page.locator("#first-day").waitFor();
      await page.locator("#profile-class").waitFor();
      await page.locator("#purpose").fill("Kiểm thử bộ chọn ngày giờ");
      const field = id => page.locator("#" + id);
      const clock = async (id,h,m) => {
        await field(id+"-hour").selectOption(h);
        await field(id+"-minute").selectOption(m);
      };
      const disabled = (id,v) => field(id).locator('option[value="'+v+'"]').isDisabled();
      const calendar = page.getByRole("dialog");
      assert.equal(await field("last-day").count(),0);
      await page.getByRole("button",{name:"Chọn ngày sử dụng"}).click();
      for (const d of ["17","18","19","22"])
        assert(await calendar.locator('[data-date="2026-11-'+d+'"]').isDisabled());
      const sunday = calendar.locator('[data-date="2026-11-22"]');
      assert.equal(await sunday.evaluate(el=>getComputedStyle(el).textDecorationLine),"none");
      await calendar.getByRole("button",{name:"Tháng sau"}).click();
      await calendar.getByRole("button",{name:"Tháng trước"}).click();
      await calendar.locator('[data-date="2026-11-20"]').click();
      assert(await disabled("startAt-hour","13") && await disabled("startAt-hour","19"));
      await field("startAt-hour").selectOption("14");
      assert(await disabled("startAt-minute","30"));
      await field("startAt-minute").selectOption("31");
      await field("endAt-hour").selectOption("14");
      assert(await disabled("endAt-minute","31"));
      await field("endAt-minute").selectOption("32");
      await clock("endAt","15","00");
      const search = page.getByRole("button", {
        name: "Kiểm tra phòng khả dụng",
        exact: true,
      });
      await search.click();
      await page.getByText("1 phòng phù hợp", { exact: true }).waitFor();
      assert.equal(await page.getByRole("radio", { name: "Phòng có lịch học" }).count(), 0);
      const roomSearch = page.getByRole("searchbox", { name: "Tìm phòng theo mã hoặc tòa nhà" });
      await roomSearch.fill("Phòng có lịch học");
      assert(await page.getByText("1 phòng phù hợp", { exact: true }).isVisible());
      assert.equal(await page.getByRole("radio", { name: "Phòng có lịch học" }).count(), 0);
      assert.equal(await page.getByRole("radio", { name: "Phòng Demo" }).count(), 0);
      await roomSearch.fill("tòa g2");
      await page.getByRole("radio", { name: "Phòng Demo" }).check();
      assert(await page.getByText("Đã chọn phòng Phòng Demo · 60 người").isVisible());
      assert(
        await page
          .getByRole("button", { name: "Gửi yêu cầu đăng ký", exact: true })
          .isEnabled(),
      );
      availabilityChanged = true;
      await search.click();
      await page.getByText("Không có phòng phù hợp với yêu cầu của bạn.").waitFor();
      assert.equal(await page.locator("input[name=booking-room]").count(), 0);
      assert(await page.getByRole("button", { name: "Gửi yêu cầu đăng ký", exact: true }).isDisabled());
      availabilityChanged = false;
      await search.click();
      await page.getByRole("radio", { name: "Phòng Demo" }).check();
      await page.locator("#attendees").fill("40");
      assert.equal(await page.locator("input[name=booking-room]").count(), 0);
      await page.clock.fastForward(36000);
      assert(await search.isDisabled());
      await clock("startAt","16","00");
      assert(await search.isDisabled());
      await clock("endAt","17","00");
      await search.click();
      await page.locator("input[name=booking-room]").waitFor();
      await field("endAt-minute").selectOption("01");
      assert.equal(await page.locator("input[name=booking-room]").count(),0);
      let resume;
      delayed = new Promise((resolve) => {
        resume = resolve;
      });
      const previousCalls = roomCalls;
      await search.click();
      await page.waitForFunction(() => true);
      // Ensure the request is in flight before changing the criteria.
      for (let i = 0; i < 20 && roomCalls === previousCalls; i++)
        await new Promise((r) => setTimeout(r, 50));
      await field("startAt-minute").selectOption("01");
      const completed = page.waitForResponse((response) =>
        response.url().includes("/api/rooms"),
      );
      resume();
      await completed;
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(
        await page.locator("input[name=booking-room]").count(),
        0,
        "An old response must not restore stale room results",
      );
      await search.click();
      await page.locator("input[name=booking-room]").click();
      await page.clock.setSystemTime(new Date("2026-11-18T09:01:01Z"));
      await page.evaluate(() =>
        document.dispatchEvent(new Event("visibilitychange")),
      );
      await search.and(page.locator(":disabled")).waitFor();
      await page.locator("input[name=booking-room]").waitFor({ state: "hidden" });
      assert.equal(await page.locator("input[name=booking-room]").count(), 0);
      await page.clock.setSystemTime(new Date("2026-11-18T09:00:00Z"));
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await search.and(page.locator(":enabled")).waitFor();
      await page.clock.setSystemTime(new Date("2026-11-18T09:02:01Z"));
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await search.and(page.locator(":disabled")).waitFor();
      await field("first-day").fill("bad");
      assert(await search.isDisabled());
      await field("first-day").fill("2026-11-23");
      await field("booking-mode").selectOption("CONSECUTIVE_DAYS");
      assert(await search.isDisabled());
      await page.getByRole("button",{name:"Chọn ngày kết thúc"}).click();
      for (const day of ["22","23","29","30"])
        assert(await calendar.locator('[data-date="2026-11-'+day+'"]').isDisabled());
      await calendar.locator('[data-date="2026-11-25"]').click();
      await clock("endAt","10","02");
      const preview = page.getByRole("region",{name:"Lịch sử dụng dự kiến"});
      assert.equal(await preview.locator("li").count(),3);
      assert((await preview.innerText()).includes("07:00–19:00"));
      await search.click();
      await page.getByRole("radio",{name:"Phòng Demo"}).check();
      await field("booking-mode").selectOption("DAILY_WINDOW");
      assert(await search.isDisabled());
      assert.equal(await page.getByRole("radio",{name:"Phòng Demo"}).count(),0);
      await clock("endAt","18","03");
      assert.equal(await preview.locator("li").count(),3);
      assert((await preview.locator("li").last().innerText()).endsWith("16:01–18:03"));
      await field("first-day").fill("2026-11-26");
      assert.equal(await field("last-day").inputValue(),"");
      assert(await search.isDisabled());
      await page.getByRole("button",{name:"Chọn ngày kết thúc"}).click();
      assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
      await page.keyboard.press("Escape");
      const notice = page.getByText("Thời khóa biểu cho thời gian này chưa được cập nhật.", {exact:false});
      await field("first-day").fill("2026-12-18");
      await field("last-day").fill("2026-12-21");
      assert(await search.isDisabled(), "Crossing week 15 into week 16 crosses Sunday");
      await field("booking-mode").selectOption("SINGLE_DAY");
      await clock("startAt","15","00");
      await clock("endAt","17","00");
      assert.equal(await notice.count(),0);
      await page.getByRole("button",{name:"Chọn ngày sử dụng"}).click();
      assert(await calendar.locator('[data-date="2026-12-20"]').isDisabled());
      await calendar.locator('[data-date="2026-12-21"]').click();
      await notice.waitFor();
      await search.click();
      await page.getByRole("radio",{name:"Phòng Demo"}).check();
      await page.getByRole("button",{name:"Chọn ngày sử dụng"}).click();
      await calendar.getByRole("button",{name:"Tháng sau"}).click();
      await calendar.locator('[data-date="2027-01-04"]').click();
      for (const kind of ["CONSECUTIVE_DAYS", "DAILY_WINDOW"]) {
        await field("booking-mode").selectOption(kind);
        await field("last-day").fill("2027-01-06");
        await notice.waitFor();
        await search.click();
        await page.getByRole("radio",{name:"Phòng Demo"}).check();
      }
      await page.goto(base + "/create-request?type=room&edit=100");
      await page.getByText(/14:30:25.123456/).waitFor();
      assert(await search.isDisabled());
      assert.equal(postCalls,0);
      await context.close();
      console.log(
        `PASS booking picker interactions ${width}px; foreign OS timezone; stale data and live expiry`,
      );
    }
    assert.deepEqual(failures, []);
    console.log("PASS no browser JavaScript errors");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
