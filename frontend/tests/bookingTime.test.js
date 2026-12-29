import test from "node:test";
import assert from "node:assert/strict";
import {
  MINUTE,
  NOTICE,
  parseWall,
  earliestStart,
  startError,
  endError,
  endAfterStartChange,
  dateAllowed,
  hourAllowed,
  minuteAllowed,
  vietnamDay,
  savedWall,
} from "../src/lib/bookingTime.js";
const now = Date.parse("2026-11-18T14:30:25+07:00");
test("48h boundary rounds upward to the next minute, including seconds/milliseconds", () => {
  assert.equal(earliestStart(now), parseWall("2026-11-20T14:31"));
  assert.notEqual(startError("2026-11-20T14:30", now), "");
  assert.equal(startError("2026-11-20T14:31", now), "");
  const exact = Date.parse("2026-11-18T14:30:00+07:00");
  assert.equal(startError("2026-11-20T14:30", exact), "");
  assert.notEqual(startError("2026-11-20T14:30", exact + 1), "");
  assert.equal(earliestStart(exact + 1), parseWall("2026-11-20T14:31"));
});
test("past days, complete unavailable days and Sunday cannot be selected", () => {
  for (const day of ["2026-11-17", "2026-11-18", "2026-11-19", "2026-11-22"])
    assert.equal(dateAllowed(day, now), false, day);
  assert.equal(dateAllowed("2026-11-20", now), true);
  assert.equal(
    dateAllowed("2026-11-20", Date.parse("2026-11-18T18:59:01+07:00")),
    false,
  );
});
test("hours and individual minutes are disabled independently without 15-minute rounding", () => {
  assert.equal(hourAllowed("2026-11-20", 13, now), false);
  assert.equal(hourAllowed("2026-11-20", 14, now), true);
  assert.equal(minuteAllowed("2026-11-20", 14, 30, now), false);
  assert.equal(minuteAllowed("2026-11-20", 14, 31, now), true);
  assert.equal(minuteAllowed("2026-11-20", 14, 32, now), true);
  assert.equal(hourAllowed("2026-11-20", 6, now), false);
  assert.equal(hourAllowed("2026-11-20", 19, now), false);
  assert.equal(minuteAllowed("2026-11-20", 18, 59, now), true);
});
test("end is strictly later on the same day, latest 19:00", () => {
  const start = "2026-11-20T14:31";
  for (const end of [
    start,
    "2026-11-20T14:30",
    "2026-11-21T15:00",
    "2026-11-20T19:01",
    "2026-11-20T06:59",
  ])
    assert.notEqual(endError(end, start), "");
  for (const end of ["2026-11-20T14:32", "2026-11-20T19:00"])
    assert.equal(endError(end, start), "");
  assert.equal(minuteAllowed("2026-11-20", 19, 0, now, "end", start), true);
  assert.equal(minuteAllowed("2026-11-20", 19, 1, now, "end", start), false);
  assert.equal(dateAllowed("2026-11-21", now, "end", start), false);
});
test("an existing selection expires as real time passes", () => {
  const selected = "2026-11-20T14:31",
    boundary = parseWall(selected) - NOTICE;
  assert.equal(startError(selected, boundary), "");
  assert.notEqual(startError(selected, boundary + 1), "");
});
test("Vietnam wall-clock parsing is strict and independent of host timezone", () => {
  assert.equal(
    parseWall("2026-11-20 14:31"),
    Date.parse("2026-11-20T07:31:00Z"),
  );
  assert.equal(vietnamDay(Date.parse("2026-11-19T18:00:00Z")), "2026-11-20");
  for (const input of [
    "2026-02-30T10:00",
    "2026-13-01T10:00",
    "2026-11-20T25:00",
    "2026-11-20T10:60",
    "bad",
    "2026-11-20T",
  ])
    assert.ok(Number.isNaN(parseWall(input)));
  assert.equal(MINUTE, 60000);
});

test("moving the start date keeps only a valid end time on the new date", () => {
  assert.equal(
    endAfterStartChange("2026-11-28T17:00", "2026-11-27T17:50"),
    "2026-11-28T17:50",
  );
  for (const end of ["2026-11-27T17:00", "2026-11-27T19:01", "2026-11-27T"]) {
    assert.equal(endAfterStartChange("2026-11-28T17:00", end), "2026-11-28T");
  }
  assert.equal(endAfterStartChange("2026-11-2", "2026-11-27T17:50"), "");
});

test("legacy seconds and fractions are visible and require explicit minute selection", () => {
  assert.equal(
    savedWall("2026-11-20T07:30:25.123456Z"),
    "2026-11-20T14:30:25.123456",
  );
  assert.equal(savedWall("2026-11-20T07:30:00.000Z"), "2026-11-20T14:30");
  assert.ok(Number.isNaN(parseWall(savedWall("2026-11-20T07:30:25Z"))));
});
