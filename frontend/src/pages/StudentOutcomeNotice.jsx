import React from "react";
import { AlertCircle } from "lucide-react";
import { RequestInfoCard } from "../components/RequestInfoCard";
import { formatDateTime } from "../lib/api";

export default function StudentOutcomeNotice({ outcome }) {
  if (!outcome.notices.length) return null;
  const single = outcome.notices.length === 1;
  return <RequestInfoCard className="student-outcome" icon={AlertCircle}
    title={single ? outcome.notices[0].title : "Lý do các lượt không hoàn thành theo lịch"}>
    <div className="student-card-body">
      {outcome.notices.map(item => <div className="student-outcome-item" key={item.sessionId || item.label}>
        {!single && <h3>{item.title}</h3>}
        <dl className="notice-fields">
          {item.sessionId && <div><dt>Lượt sử dụng</dt><dd>{item.roomName} · {formatDateTime(item.startAt)}</dd></div>}
          <div><dt>Giai đoạn</dt><dd>{item.stage}</dd></div>
          {item.actor && <div><dt>Người xử lý</dt><dd>{item.actor}</dd></div>}
          <div><dt>Thời điểm</dt><dd>{item.at ? formatDateTime(item.at) : "Chưa ghi nhận"}</dd></div>
          {!item.hideReason && <div><dt>Lý do</dt><dd>{item.reason?.trim() || "Hồ sơ chưa lưu lý do."}</dd></div>}
        </dl>
      </div>)}
    </div>
  </RequestInfoCard>;
}
