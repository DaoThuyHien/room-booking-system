import {
  dateAllowed,
  parseDay,
  startError,
  endError,
  earliestStart,
} from "./bookingTime.js";

export const modes = {
  SINGLE_DAY: "Mượn phòng trong một ngày",
  CONSECUTIVE_DAYS: "Mượn phòng nhiều ngày liên tiếp",
  DAILY_WINDOW: "Mượn phòng theo khung giờ cố định mỗi ngày",
};
const DAY = 86400000;
export function outsideTimetable(sessions, window) {
  return sessions.some(
    ({ day }) => !window || day < window.firstDay || day > window.lastDay,
  );
}

export function firstAllowed(day, mode, now) {
  return (
    dateAllowed(day, now) &&
    (mode === "SINGLE_DAY" || new Date(parseDay(day)).getUTCDay() !== 6)
  );
}
export function lastAllowed(first, last) {
  const start = parseDay(first),
    end = parseDay(last);
  const weekday = new Date(start).getUTCDay();
  return weekday > 0 && end > start && end < start + (7 - weekday) * DAY;
}
export function scheduleError(mode, start, end, now) {
  const first = start.slice(0, 10),
    last = end.slice(0, 10);
  const problem = startError(start, now);
  if (problem) return problem;
  if (mode === "SINGLE_DAY") return endError(end, start);
  if (!lastAllowed(first, last))
    return "Chọn ngày kết thúc sau ngày bắt đầu, trong khoảng không chứa Chủ nhật.";
  return endError(
    end,
    last + "T" + (mode === "CONSECUTIVE_DAYS" ? "07:00" : start.slice(11)),
  );
}
export function previewSessions(mode, start, end, now) {
  if (scheduleError(mode, start, end, now)) return [];
  const first = parseDay(start.slice(0, 10)),
    last = parseDay(end.slice(0, 10));
  const sessions = [];
  for (let ts = first; ts <= last; ts += DAY) {
    const day = new Date(ts).toISOString().slice(0, 10);
    sessions.push({
      day,
      from:
        mode === "CONSECUTIVE_DAYS" && ts !== first ? "07:00" : start.slice(11),
      until:
        mode === "CONSECUTIVE_DAYS" && ts !== last ? "19:00" : end.slice(11),
    });
  }
  return sessions;
}
// Inclusive minute bounds for the clock controls, expressed in Vietnam wall time.
export function timeBounds(first, startTime, last, mode, now) {
  const threshold = new Date(earliestStart(now) + 7 * 3600000);
  const day = threshold.toISOString().slice(0, 10);
  const minute = threshold.getUTCHours() * 60 + threshold.getUTCMinutes();
  const start = firstAllowed(first, mode, now)
    ? [first === day ? Math.max(420, minute) : 420, 1139]
    : null;
  const validStart = start && !startError(first + "T" + startTime, now);
  const validEndDay = mode === "SINGLE_DAY" || lastAllowed(first, last);
  const [h, m] = startTime.split(":").map(Number);
  const end =
    validStart && validEndDay
      ? [mode === "CONSECUTIVE_DAYS" ? 421 : h * 60 + m + 1, 1140]
      : null;
  return { start, end };
}

export function demoSchedule(mode, start, end, now, leadMinutes) {
  const first = start.slice(0, 10), last = end.slice(0, 10);
  const from = start.slice(11), until = end.slice(11);
  const startMs = Date.parse(start + ":00+07:00");
  if (!Number.isFinite(startMs) || startMs < now + leadMinutes * 60000) {
    return { error: "Chọn giờ bắt đầu cách hiện tại ít nhất " + leadMinutes + " phút.", sessions: [] };
  }
  const a = parseDay(first), b = parseDay(last);
  if (!Number.isFinite(b) || (mode !== "SINGLE_DAY" && (b <= a || b > a + 6 * DAY))) {
    return { error: "Chọn ngày kết thúc trong vòng bảy ngày kể từ ngày bắt đầu.", sessions: [] };
  }
  if (!/^\d{2}:\d{2}$/.test(until) || until <= (mode === "CONSECUTIVE_DAYS" ? "00:00" : from)) {
    return { error: "Chọn giờ kết thúc sau giờ bắt đầu của phiên.", sessions: [] };
  }
  const sessions = [];
  for (let ts = a; ts <= b; ts += DAY) sessions.push({
    day: new Date(ts).toISOString().slice(0, 10),
    from: mode === "CONSECUTIVE_DAYS" && ts !== a ? "00:00" : from,
    until: mode === "CONSECUTIVE_DAYS" && ts !== b ? "23:59" : until,
  });
  return { error: "", sessions };
}
