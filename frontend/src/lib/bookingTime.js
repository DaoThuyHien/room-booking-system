// Wall-clock strings belong to Vietnam, never to the browser's operating-system zone.
export const MINUTE = 60000;
export const NOTICE = 48 * 60 * MINUTE;
const OFFSET = 7 * 60 * MINUTE;
export const pad = (value) => String(value).padStart(2, "0");
export function vietnamDay(instant) {
  return new Date(instant + OFFSET).toISOString().slice(0, 10);
}
export function parseDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return NaN;
  const stamp = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(stamp) &&
    new Date(stamp).toISOString().slice(0, 10) === day
    ? stamp
    : NaN;
}
export function parseWall(value) {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})$/.exec(value || "");
  if (
    !match ||
    !Number.isFinite(parseDay(match[1])) ||
    +match[2] > 23 ||
    +match[3] > 59
  )
    return NaN;
  return parseDay(match[1]) - OFFSET + (+match[2] * 60 + +match[3]) * MINUTE;
}
export function earliestStart(now) {
  return Math.ceil((now + NOTICE) / MINUTE) * MINUTE;
}
export function operatingDay(day) {
  const stamp = parseDay(day);
  return Number.isFinite(stamp) && new Date(stamp).getUTCDay() !== 0;
}
export function startError(value, now) {
  const stamp = parseWall(value);
  if (!Number.isFinite(stamp))
    return "Chọn ngày, giờ và phút bắt đầu hợp lệ.";
  if (!operatingDay(value.slice(0, 10)))
    return "Không sử dụng phòng vào Chủ nhật.";
  const minutes = +value.slice(11, 13) * 60 + +value.slice(14, 16);
  if (minutes < 7 * 60 || minutes >= 19 * 60)
    return "Bắt đầu từ 07:00 đến 18:59 để có thời gian kết thúc trước hoặc lúc 19:00.";
  if (stamp < now + NOTICE)
    return "Thời gian bắt đầu không còn đủ 48 giờ. Vui lòng chọn lại.";
  return "";
}
export function endError(value, start) {
  if (!Number.isFinite(parseWall(start)))
    return "Chọn thời gian bắt đầu hợp lệ trước.";
  if (!Number.isFinite(parseWall(value)))
    return "Chọn đầy đủ thời gian kết thúc đến phút.";
  if (
    !operatingDay(value.slice(0, 10)) ||
    value.slice(0, 10) !== start.slice(0, 10)
  )
    return "Kết thúc phải cùng ngày với thời gian bắt đầu, thứ Hai–thứ Bảy.";
  const minutes = +value.slice(11, 13) * 60 + +value.slice(14, 16);
  if (minutes < 7 * 60 || minutes > 19 * 60)
    return "Thời gian kết thúc phải nằm trong 07:00–19:00.";
  if (parseWall(value) <= parseWall(start))
    return "Thời gian kết thúc phải sau thời gian bắt đầu.";
  return "";
}
export function dateAllowed(day, now, kind = "start", start = "") {
  if (kind === "end")
    return day === start.slice(0, 10) && !startError(start, now);
  return operatingDay(day) && !startError(`${day}T18:59`, now);
}
export function minuteAllowed(
  day,
  hour,
  minute,
  now,
  kind = "start",
  start = "",
) {
  if (!dateAllowed(day, now, kind, start)) return false;
  const value = `${day}T${pad(hour)}:${pad(minute)}`;
  return !(kind === "start" ? startError(value, now) : endError(value, start));
}
export function hourAllowed(day, hour, now, kind = "start", start = "") {
  return Array.from({ length: 60 }, (_, minute) => minute).some((minute) =>
    minuteAllowed(day, hour, minute, now, kind, start),
  );
}
export function rangeError(start, end, now) {
  return startError(start, now) || endError(end, start);
}

export function endAfterStartChange(start, end) {
  const day = start.slice(0, 10);
  if (!Number.isFinite(parseDay(day))) return "";
  const candidate = Number.isFinite(parseWall(end))
    ? `${day}T${end.slice(11)}`
    : `${day}T`;
  if (!Number.isFinite(parseWall(start))) return candidate;
  return endError(candidate, start) ? `${day}T` : candidate;
}

// A legacy timestamp with seconds must not be silently rounded during amendment.
// Keep its exact fractional text visible; minute-only validation then requires an explicit choice.
export function savedWall(instant) {
  const stamp = Date.parse(instant);
  if (!Number.isFinite(stamp)) return String(instant || "");
  const shifted = new Date(stamp + OFFSET);
  const minute = shifted.toISOString().slice(0, 16);
  const fraction = /\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/.exec(instant)?.[1] || "";
  const seconds = shifted.getUTCSeconds();
  if (seconds || /[1-9]/.test(fraction))
    return `${minute}:${pad(seconds)}${fraction ? `.${fraction}` : ""}`;
  return minute;
}
