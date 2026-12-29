import test from "node:test";
import assert from "node:assert/strict";
import {
  firstAllowed,
  outsideTimetable,
  lastAllowed,
  previewSessions,
  scheduleError,
  timeBounds,
} from "../src/lib/bookingSchedule.js";
const now = Date.parse("2026-11-23T15:00+07:00");
const start = "2026-11-25T15:00",
  end = "2026-11-27T10:02";

test("three modes produce the same daily boundaries as P1", () => {
  assert.deepEqual(
    previewSessions("SINGLE_DAY", start, "2026-11-25T15:01", now),
    [{ day: "2026-11-25", from: "15:00", until: "15:01" }],
  );
  assert.deepEqual(previewSessions("CONSECUTIVE_DAYS", start, end, now), [
    { day: "2026-11-25", from: "15:00", until: "19:00" },
    { day: "2026-11-26", from: "07:00", until: "19:00" },
    { day: "2026-11-27", from: "07:00", until: "10:02" },
  ]);
  assert.ok(scheduleError("DAILY_WINDOW", start, end, now));
  const daily = previewSessions("DAILY_WINDOW", start, "2026-11-27T17:11", now);
  assert.equal(daily.length, 3);
  assert.ok(daily.every((s) => s.from === "15:00" && s.until === "17:11"));
});
test("exclude Sundays inside the range, allow valid month and year transitions", () => {
  assert.ok(lastAllowed("2026-11-30", "2026-12-04"));
  assert.ok(!lastAllowed("2026-11-28", "2026-11-30"));
  assert.ok(!lastAllowed("2026-11-27", "2026-11-27"));
  assert.ok(!firstAllowed("2026-11-28", "DAILY_WINDOW", now));
  assert.ok(lastAllowed("2026-12-31", "2027-01-01"));
  assert.ok(!lastAllowed("2026-12-19", "2026-12-21"));
});
test("timetable coverage warns without invalidating sessions", () => {
  const term = { firstDay: "2026-09-07", lastDay: "2026-12-20" };
  const dates = [
    ["2026-12-18T15:00", "2026-12-18T17:00", false],
    ["2026-12-21T15:00", "2026-12-21T17:00", true],
    ["2027-01-04T15:00", "2027-01-04T17:00", true],
  ];
  for (const [start, end, incomplete] of dates) {
    const sessions = previewSessions("SINGLE_DAY", start, end, now);
    assert.equal(sessions.length, 1);
    assert.equal(outsideTimetable(sessions, term), incomplete);
    assert.equal(outsideTimetable(sessions, null), true);
  }
  for (const mode of ["CONSECUTIVE_DAYS", "DAILY_WINDOW"]) {
    const sessions = previewSessions(mode, start, "2026-11-27T17:00", now);
    assert.equal(sessions.length, 3);
    assert.equal(
      outsideTimetable(sessions, { ...term, lastDay: "2026-11-26" }),
      true,
    );
  }
});
test("minute controls respect exact 48 hours and non-empty first and last sessions", () => {
  const bounds = (mode, instant) =>
    timeBounds("2026-11-25", "15:00", "2026-11-27", mode, instant);
  assert.deepEqual(bounds("CONSECUTIVE_DAYS", now), {
    start: [900, 1139],
    end: [421, 1140],
  });
  assert.deepEqual(bounds("DAILY_WINDOW", now), {
    start: [900, 1139],
    end: [901, 1140],
  });
  assert.deepEqual(bounds("DAILY_WINDOW", now + 1), {
    start: [901, 1139],
    end: null,
  });
});
