import test from "node:test";
import assert from "node:assert/strict";
import { awaitingConfirmation, confirmationStatus } from "../src/lib/roleWorkspace.js";

test("the signer sees their own accepted decision even after the second review ends", () => {
  for (const status of ["PENDING_REVIEW", "APPROVED", "REJECTED", "REVIEW_EXPIRED"]) {
    const row = { status, levelOneApproved: true };
    assert.equal(confirmationStatus(row), "CONFIRMATION_ACCEPTED");
    assert.equal(awaitingConfirmation(row), false);
  }
});

test("rejected, expired and cancelled requests do not return to the confirmation queue", () => {
  for (const [row, status] of [
    [{ status: "REJECTED", levelOneApproved: false }, "CONFIRMATION_DECLINED"],
    [{ status: "EXPIRED" }, "EXPIRED"],
    [{ status: "CANCELLED" }, "CANCELLED"],
    [{ status: "PENDING_CONFIRMATION", levelOneApproved: false, decisionPending: true }, "CONFIRMATION_DECLINED"],
  ]) {
    assert.equal(confirmationStatus(row), status);
    assert.equal(awaitingConfirmation(row), false);
  }
  assert.equal(awaitingConfirmation({ status: "PENDING_CONFIRMATION" }), true);
});
