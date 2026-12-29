export const TOKEN_KEY = "studenthub_demo_token";
export async function api(path, options = {}) {
  const token = localStorage.getItem(TOKEN_KEY);
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
    ...(options.body && typeof options.body !== "string"
      ? { body: JSON.stringify(options.body) }
      : {}),
  });
  const receivedAt = Date.now();
  let data;
  const raw = await response.text();
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    if (
      response.status === 401 &&
      !options.signal?.aborted &&
      path !== "/auth/login" &&
      token &&
      token === localStorage.getItem(TOKEN_KEY)
    )
      window.dispatchEvent(new Event("session-expired"));
    const message =
      data?.message ||
      data?.error ||
      (response.status === 502
        ? "Chưa kết nối được với dịch vụ. Vui lòng thử lại."
        : `Không thể hoàn tất thao tác. Vui lòng thử lại.`);
    const error = new Error(
      typeof message === "string" ? message : JSON.stringify(message),
    );
    error.status = response.status;
    error.details = data;
    throw error;
  }
  if (!data && raw)
    throw new Error(
      "Dịch vụ chưa sẵn sàng. Vui lòng thử lại.",
    );
  if (path === "/auth/login" || path === "/auth/me") {
    const remaining = response.headers.get("X-Session-Remaining-Millis");
    if (
      remaining === null ||
      !/^\d+$/.test(remaining) ||
      !Number.isSafeInteger(Number(remaining))
    )
      throw new Error("Chưa thể kiểm tra thời hạn đăng nhập. Vui lòng thử lại.");
    return { ...data, sessionDeadline: receivedAt + Number(remaining) };
  }
  return data;
}
export const items = (data) =>
  Array.isArray(data)
    ? data
    : data?.content || data?.items || data?.requests || [];
export const STATUS = {
  SUBMITTING: ["Đang tiếp nhận yêu cầu", "blue"],
  PENDING_CONFIRMATION: ["Chờ xác nhận", "amber"],
  PENDING_REVIEW: ["Chờ PĐT xét duyệt", "blue"],
  APPROVED: ["Đã phê duyệt", "green"],
  COMPLETED: ["Đã hoàn tất", "green"],
  REJECTED: ["Bị từ chối", "red"],
  EXPIRED: ["Quá hạn xác nhận", "gray"],
  REVIEW_EXPIRED: ["Quá hạn", "red"],
  CONFIRMATION_ACCEPTED: ["Đã đồng ý", "green"],
  CONFIRMATION_DECLINED: ["Đã từ chối", "red"],
  CONFIRMATION_UNKNOWN: ["Chưa có quyết định cấp 1", "gray"],
  CONFLICT: ["Xung đột lịch", "red"],
  STUDENT_CANCELLED: ["Sinh viên đã hủy", "gray"],
  CANCELLED: ["Đã hủy", "gray"],
  REVISION_PENDING: ["Đang điều chỉnh", "purple"],
  SUPERSEDED: ["Đã được thay thế", "gray"],
};
export const ROLE = {
  STUDENT: "Sinh viên",
  ADVISOR: "Cố vấn học tập",
  CLUB_MANAGER: "Chủ nhiệm CLB",
  PDT: "Phòng Đào tạo",
  LECTURE_STAFF: "Nhân viên phòng chờ giảng",
};
export const formatDate = (value, options = {}) =>
  value
    ? new Intl.DateTimeFormat("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        ...options,
      }).format(new Date(value))
    : "—";
export const formatTime = (value) =>
  value
    ? new Intl.DateTimeFormat("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(value))
    : "—";
export const formatDateTime = (value) =>
  value ? `${formatTime(value)} · ${formatDate(value)}` : "—";
export const iso = (value) => (value ? `${value}:00+07:00` : "");
export const localInput = (value) => {
  if (!value) return "";
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
  return parts.replace(" ", "T").slice(0, 16);
};
export function defaultDates() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 4);
  d.setUTCHours(2, 0, 0, 0);
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  return {
    startAt: localInput(d),
    endAt: localInput(new Date(d.getTime() + 2 * 3600000)),
  };
}
