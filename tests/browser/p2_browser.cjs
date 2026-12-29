const { launchBrowser, loginFields } = require("./support.cjs");
// Use the JSON output from p2_workflow.py against its synthetic project.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const base = process.env.BASE_URL || "http://localhost:5173";
const output = process.env.UI_ARTIFACTS || "test-results/p2";
const payload = JSON.parse(process.argv[2]);
async function run() {
  const browser = await launchBrowser();
  fs.mkdirSync(output,{recursive:true});
  async function login(email) {
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    await page.goto(base);
    await page.getByRole("button",{name:"Đăng nhập với tài khoản"}).click();
    await loginFields(page, email);
    await page.getByRole("button",{name:"Đăng nhập",exact:true}).click();
    await page.locator(".sidebar").waitFor();
    return page;
  }
  try {
    const route=base+"/handovers/"+payload.uiHandover;
    const staff=await login("staff.demo@example.invalid");
    await staff.getByRole("link",{name:"Quản lý bàn giao phòng"}).click();
    await staff.locator("#p2-date").fill(payload.date);
    await staff.locator("#p2-status").selectOption("READY");
    const entry=staff.getByRole("link",{name:new RegExp(payload.code)});
    await entry.waitFor();
    await staff.locator(".toast").waitFor({state:"hidden"});
    await staff.screenshot({path:output+"/management.png"});
    await entry.click();
    for(const label of ["Đã đối chiếu người nhận","Phòng đủ điều kiện an toàn","Đã kiểm tra thiết bị"])
      await staff.getByRole("checkbox",{name:label,exact:true}).check();
    const confirm=staff.getByRole("button",{name:"Xác nhận bàn giao",exact:true});
    await confirm.scrollIntoViewIfNeeded();
    await staff.screenshot({path:output+"/confirmation.png"});
    await confirm.click();
    await staff.getByRole("heading",{name:"Biên bản bàn giao"}).waitFor();

    const student=await login("demo@vnu.edu.vn");
    await student.goto(route);
    await student.getByRole("heading",{name:"Biên bản bàn giao"}).waitFor();
    assert.equal(await student.getByRole("button",{name:"Xác nhận bàn giao",exact:true}).count(),0);

    const pdt=await login("pdt.demo@vnu.edu.vn");
    await pdt.goto(base+"/handovers/"+payload.overdueHandover);
    await pdt.getByText("Hủy lượt do quá hạn bàn giao.",{exact:true}).first().waitFor();
    assert.equal(await pdt.getByRole("button",{name:"Xác nhận bàn giao",exact:true}).count(),0);
    console.log("PASS staff list and confirmation, student record and PDT overdue view");
  } finally { await browser.close(); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
