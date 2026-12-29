import assert from "node:assert/strict";
import test from "node:test";
import { clubSearchKey, formatClubName, formatOrganizationName } from "../src/lib/clubName.js";

test("club display preserves Vietnamese accents", () => {
  assert.equal(formatClubName("Câu lạc bộ Vi mạch bán dẫn"), "CÂU LẠC BỘ VI MẠCH BÁN DẪN");
  assert.equal(formatClubName("CLB Hàng không vũ trụ"), "CLB HÀNG KHÔNG VŨ TRỤ");
  assert.equal(formatClubName("CLB Thiết kế Hệ thống và Vi mạch"), "CLB THIẾT KẾ HỆ THỐNG VÀ VI MẠCH");
});

test("club search matches case, accents and the Vietnamese letter đ", () => {
  const key = clubSearchKey("Câu lạc bộ Điện tử Viễn thông");
  for (const query of ["Điện Tử", "DIEN TU", "diện tử"]) {
    assert.ok(key.includes(clubSearchKey(query)));
  }
});

test("organization display respects known types and recognizes club prefixes on legacy records", () => {
  assert.equal(formatOrganizationName("Vi mạch bán dẫn", "CLUB"), "VI MẠCH BÁN DẪN");
  assert.equal(formatOrganizationName("CLB Thiết kế", "OTHER"), "CLB Thiết kế");
  assert.equal(formatOrganizationName("Câu lạc bộ Demo"), "CÂU LẠC BỘ DEMO");
  assert.equal(formatOrganizationName("CLB Demo"), "CLB DEMO");
  assert.equal(formatOrganizationName("CLB123"), "CLB123");
  assert.equal(formatOrganizationName("Nhóm Vi mạch"), "Nhóm Vi mạch");
  assert.equal(formatOrganizationName(null), null);
});
