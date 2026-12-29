import React, { useEffect, useState } from "react";
import { api, formatDateTime } from "../lib/api";
import { ErrorBox, Loading, Modal, Notice, SubmitButton } from "./UI";

export default function CancelSchedule({ requestId, preferredSession, onClose, onCancelled }) {
  const [request, setRequest] = useState(null);
  const [selection, setSelection] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [operationId] = useState(() => crypto.randomUUID());

  useEffect(() => {
    const controller = new AbortController();
    api("/requests/" + requestId, { signal: controller.signal }).then(row => {
      setRequest(row);
      setSelection(String(row.cancellableSessions.find(slot => slot.id === preferredSession)?.id ||
        row.cancellableSessions[0]?.id || ""));
    }).catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [requestId, preferredSession]);

  const targets = request?.cancellableSessions.filter(slot => selection === "all" || String(slot.id) === selection) || [];
  async function submit(event) {
    event.preventDefault();
    if (!targets.length || !reason.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await api("/requests/" + requestId + "/cancel-schedule", {
        method: "POST", body: { sessionId: selection === "all" ? null : Number(selection), reason: reason.trim(), operationId },
      });
      onCancelled();
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  }

  return <Modal title="Hủy lịch sử dụng" onClose={() => !busy && onClose()}>
    <ErrorBox error={error} />
    {!request && !error && <Loading />}
    {request && <form className="schedule-cancel-form" onSubmit={submit}>
      <p><strong>{request.code}</strong> · {request.studentName}</p>
      {!!request.cancellableSessions.length ? <>
        <label>Chọn lượt hủy<select value={selection} onChange={event => setSelection(event.target.value)} disabled={busy}>
          {request.cancellableSessions.map(slot => <option value={slot.id} key={slot.id}>
            {slot.roomName} · {formatDateTime(slot.startAt)}
          </option>)}
          {request.cancellableSessions.length > 1 && <option value="all">Tất cả lượt chưa bàn giao</option>}
        </select></label>
        <ul>{targets.map(slot => <li key={slot.id}>{slot.roomName} · {formatDateTime(slot.startAt)} – {formatDateTime(slot.endAt)}</li>)}</ul>
        <Notice tone="warning">Các lượt đã chọn sẽ được giải phóng và sinh viên nhận thông báo cùng lý do hủy.</Notice>
        <label>Lý do hủy<textarea required maxLength={2000} rows={3} value={reason}
          onChange={event => setReason(event.target.value)} disabled={busy} /></label>
        <SubmitButton type="submit" busy={busy} disabled={!reason.trim()}>Xác nhận hủy lịch</SubmitButton>
      </> : <p>Yêu cầu hiện không có lượt nào đủ điều kiện hủy.</p>}
    </form>}
  </Modal>;
}
