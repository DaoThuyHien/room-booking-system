import test from "node:test";
import assert from "node:assert/strict";
import { studentOutcomes } from "../src/lib/studentOutcome.js";

test("student rejection follows the recorded decision and review reason", () => {
  for (const [organizationType, label] of [["CLASS", "CVHT từ chối"], ["CLUB", "Chủ nhiệm CLB từ chối"], ["OTHER", "Giảng viên từ chối"]]) {
    const row = { status: "REJECTED", organizationType, levelOneApproved: false,
      approvals: [{ level: 1, approved: false, reason: "Không phù hợp", actorName: "Người xác nhận", createdAt: "2026-12-02T01:00:00Z" }] };
    const { notices, stopped } = studentOutcomes(row);
    assert.equal(notices[0].reason, "Không phù hợp");
    assert.equal(stopped.label, label);
    assert.equal(stopped.step, 1);
  }
  assert.equal(studentOutcomes({ status: "REJECTED", levelTwoApproved: false }).label, "PĐT từ chối");
  assert.equal(studentOutcomes({ status: "REJECTED", levelTwoApproved: false, reviewRejectedConflict: true }).label, "Xung đột lịch");
});

test("expiry cards omit actors while human decisions keep their recorded names", () => {
  const createdAt = "2026-12-02T01:00:00Z";
  for (const [status, action] of [["EXPIRED", "CONFIRMATION_EXPIRED"], ["REVIEW_EXPIRED", "REVIEW_EXPIRED"]]) {
    const { notices } = studentOutcomes({ status,
      history: [{ action, createdAt, actorName: "Hệ thống Camunda", reason: "Hết hạn", performedByUser: true }] });
    assert.equal(notices[0].actor, null);
    assert.equal(notices[0].at, createdAt);
  }
  const { notices } = studentOutcomes({ status: "REJECTED", levelOneApproved: false,
    approvals: [{ level: 1, approved: false, actorName: "Giảng viên mẫu" }] });
  assert.equal(notices[0].actor, "Giảng viên mẫu");
});

test("partial cancellation preserves aggregate status even after completed return", () => {
  const row = { status: "APPROVED", sessionCount: 2,
    sessionOutcomes: [{ sessionId: 2, outcome: "PDT_CANCELLED", reason: "Bảo trì", actorName: "Nhân viên PĐT mẫu" }] };
  assert.equal(studentOutcomes(row).label, null);
  assert.equal(studentOutcomes(row).stopped, null);
  assert.equal(studentOutcomes(row).notices[0].actor, "Nhân viên PĐT mẫu");
  assert.equal(studentOutcomes({ ...row, completedAt: "2026-12-02" }).partial, true);
  assert.equal(studentOutcomes({ ...row, status: "CANCELLED", sessionCount: 1 }).label, "PĐT hủy lịch");
});

test("handover and early return keep their own stages", () => {
  const noShow = studentOutcomes({ status: "APPROVED", sessionCount: 1, sessionOutcomes: [{ outcome: "NO_SHOW" }] });
  assert.equal(noShow.stopped.step, 3);
  assert.equal(noShow.label, "Không nhận phòng đúng hạn");
  const early = studentOutcomes({ status: "APPROVED", sessionCount: 1, completedAt: "2026-12-02",
    sessionOutcomes: [{ outcome: "ENDED_EARLY" }] });
  assert.equal(early.label, null);
  assert.equal(early.early.step, 4);
});

test("student cancellation stops at the recorded stage and omits a reason", () => {
  const time = "2026-12-02T04:00:00Z";
  const row = { status: "CANCELLED", studentCancelledAt: time,
    history: [{action: "STUDENT_CANCELLED", fromStatus: "PENDING_REVIEW", createdAt: time, actorName: "Sinh viên mẫu"}] };
  const outcome = studentOutcomes(row);
  assert.equal(outcome.label, "Sinh viên đã hủy");
  assert.equal(outcome.stopped.step, 2);
  assert.equal(outcome.notices[0].at, time);
  assert.equal(outcome.notices[0].hideReason, true);
  const partial = studentOutcomes({status:"APPROVED",completedAt:time,sessionCount:2,
    sessionOutcomes:[{outcome:"STUDENT_CANCELLED",handoverOutcomeAt:time,sessionId:15}]});
  assert.equal(partial.label,null);
  assert.equal(partial.partial,true);
  assert.equal(partial.notices[0].hideReason,true);
});
