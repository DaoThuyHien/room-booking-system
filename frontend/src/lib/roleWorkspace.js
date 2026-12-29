export const signerRoles = ["ADVISOR", "CLUB_MANAGER"];

export const workspaceMenus = {
  ADVISOR: [
    ["Yêu cầu cần xác nhận", "/requests?view=confirmation"],
    ["Lịch sử xác nhận", "/requests?view=history"],
  ],
  CLUB_MANAGER: [
    ["Yêu cầu cần xác nhận", "/requests?view=confirmation"],
    ["Lịch sử xác nhận", "/requests?view=history"],
  ],
  PDT: [["Quản lý mượn phòng", "/requests"]],
  LECTURE_STAFF: [["Quản lý mượn phòng", "/room-schedule"]],
};

export const roomManagementTabs = {
  PDT: [
    ["Xét duyệt yêu cầu", "/requests"],
    ["Lịch phòng", "/room-schedule"],
    ["Theo dõi bàn giao", "/handovers"],
    ["Xử lý xung đột", "/conflicts"],
    ["Quản lý sự cố", "/room-use"],
    ["Quản lý thiết bị phòng", "/room-equipment"],
  ],
  LECTURE_STAFF: [
    ["Lịch phòng", "/room-schedule"],
    ["Bàn giao phòng", "/handovers"],
    ["Sử dụng phòng và xử lý sự cố", "/room-use"],
    ["Trả phòng", "/returns"],
    ["Kiểm kê thiết bị", "/room-equipment"],
  ],
};

export const inRoomManagement = (role, pathname) =>
  (role === "PDT" && pathname.startsWith("/returns/")) ||
  (roomManagementTabs[role]?.some(([, path]) => pathname === path || pathname.startsWith(path + "/")) ?? false);

export const awaitingConfirmation = (row) =>
  row.status === "PENDING_CONFIRMATION" && !row.decisionPending;

export const scopedRequests = (role, rows) =>
  role === "CLUB_MANAGER" ? rows.filter(row => row.organizationType === "CLUB") : rows;

export function confirmationStatus(row) {
  if (row.studentCancelledAt) return "STUDENT_CANCELLED";
  if (row.levelOneApproved === true) return "CONFIRMATION_ACCEPTED";
  if (row.levelOneApproved === false) return "CONFIRMATION_DECLINED";
  return ["SUBMITTING", "PENDING_CONFIRMATION", "EXPIRED", "CANCELLED"].includes(row.status)
    ? row.status : "CONFIRMATION_UNKNOWN";
}
