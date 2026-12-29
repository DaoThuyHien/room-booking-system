import React from "react";
import { formatDateTime } from "../lib/api";
import { StatusBadge } from "./UI";

export default function ReviewSla({ row }) {
  const minutes = row.pdtRemainingWorkingMinutes;
  if (row.status !== "PENDING_REVIEW" || row.decisionPending || minutes == null)
    return null;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const remaining =
    [hours && hours + " giờ", rest && rest + " phút"]
      .filter(Boolean)
      .join(" ") || "0 phút";
  return (
    <div>
      {row.pdtUrgent && <StatusBadge status="GẤP" tone="red" />}
      <span className="table-sub">Còn {remaining} làm việc</span>
      <span className="table-sub">
        Hạn xét duyệt: {formatDateTime(row.pdtOverdueAt)}
      </span>
    </div>
  );
}
