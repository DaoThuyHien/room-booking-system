import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { LockKeyhole } from "lucide-react";
import { api, formatDateTime, iso } from "../lib/api";
import { RequestInfoCard } from "./RequestInfoCard";
import { ErrorBox, Modal, Notice, SubmitButton } from "./UI";

export default function OperatorRoomLock({ roomId, onChange }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [expected, setExpected] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const path = "/room-equipment/" + roomId + "/lock";
  useEffect(() => {
    const controller = new AbortController();
    api(path, { signal: controller.signal }).then(setData)
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [path]);
  const action = data?.operatorLock ? "Mở khóa phòng" : "Khóa phòng";
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const updated = await api(path, {
        method: "PUT",
        body: { locked: !data.operatorLock, reason, expectedUntil: iso(expected) || null },
      });
      setData(updated);
      setReason("");
      setExpected("");
      setOpen(false);
      onChange();
    } catch (failure) {
      setError(failure.message);
    } finally { setBusy(false); }
  }
  return <RequestInfoCard title="Tình trạng sử dụng phòng" icon={LockKeyhole}>
    <div className="student-card-body">
      {!open && <ErrorBox error={error} />}
      {data && <>
        <p><strong>{data.status === "LOCKED" ? "Đang khóa" : data.status === "MAINTENANCE" ? "Đang bảo trì" : "Đang mở"}</strong>
          {data.reason && " · " + data.reason}</p>
        {data.lockedAt && <p>Khóa bởi {data.lockedBy} · {formatDateTime(data.lockedAt)}
          {data.expectedUntil && " · Dự kiến đến " + formatDateTime(data.expectedUntil)}</p>}
        {(data.status !== "LOCKED" || data.operatorLock) && <div>
          <button type="button" className="button button-secondary button-small" onClick={() => { setError(""); setOpen(true); }}>{action}</button>
        </div>}
        {!!data.affectedBookings.length && <div className="lock-bookings">
          <h3>{data.status === "LOCKED" ? "Lịch đã chốt bị ảnh hưởng" : "Lịch sẽ bị ảnh hưởng nếu khóa phòng"}</h3>
          <ul>{data.affectedBookings.map(row => <li key={row.id}>
            <Link to={"/requests/" + row.requestId}>{row.code}</Link> · {row.roomName} · {formatDateTime(row.startAt)} – {formatDateTime(row.endAt)}
          </li>)}</ul>
        </div>}
      </>}
    </div>
    {open && <Modal title={action} onClose={() => !busy && setOpen(false)}>
      <form className="schedule-cancel-form" onSubmit={submit}>
        <p><strong>{data.name}</strong></p>
        {!data.operatorLock && <>
          <Notice tone="warning">Phòng sẽ dừng nhận lịch mới. Các lượt đã chốt cần được xử lý riêng.</Notice>
          <label>Lý do khóa<textarea required maxLength={2000} value={reason}
            onChange={event => setReason(event.target.value)} /></label>
          <label>Dự kiến kết thúc bảo trì (giờ Việt Nam)<input type="datetime-local" value={expected}
            onChange={event => setExpected(event.target.value)} /></label>
        </>}
        <ErrorBox error={error} />
        <SubmitButton type="submit" busy={busy}>{action}</SubmitButton>
      </form>
    </Modal>}
  </RequestInfoCard>;
}
