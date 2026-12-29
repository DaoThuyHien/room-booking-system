import HandoverEquipmentTable from "../components/HandoverEquipmentTable";
import React, { useEffect, useState, useRef } from "react";
import ReturnUpload from "./ReturnUpload";
import { Building2, CalendarDays, ClipboardCheck, Clock3, DoorOpen, Flag, KeyRound, Timer } from "lucide-react";
import { InfoField, RequestInfoCard } from "../components/RequestInfoCard";
import { Link } from "react-router-dom";
import { ErrorBox, Notice, StatusBadge } from "../components/UI";
import { api, formatDate, formatDateTime, formatTime, localInput } from "../lib/api";

export const useLabels = {
  IN_USE: "Đang sử dụng",
  SUSPENDED: "Đã dừng sử dụng vì an toàn",
  AWAITING_HANDOVER: "Chờ bàn giao phòng thay thế",
  RETURN_PENDING_INSPECTION: "Chờ kiểm tra trả phòng",
  DAILY_CLOSED: "Đã đóng và kiểm tra phòng",
  COMPLETED: "Đã hoàn tất trả phòng",
};
export const useQueueLabels = {
  HANDED_OVER: "Đã nhận phòng, chờ giờ sử dụng",
  IN_USE: useLabels.IN_USE,
  SUSPENDED: useLabels.SUSPENDED,
  AWAITING_HANDOVER: useLabels.AWAITING_HANDOVER,
  RETURN_OVERDUE: "Quá hạn trả phòng",
  INCIDENT_PENDING: "Còn sự cố cần xử lý",
};
function sessionLabel(row) {
  if (row.returnEvidenceMissingAt) return "Đã kết thúc – Không gửi minh chứng";
  if (row.returnOverdue) return useQueueLabels.RETURN_OVERDUE;
  return useLabels[row.status];
}

const incidentLabels = {
  REPORTED: "Đã báo nhân viên trực",
  MINOR: "Sự cố nhỏ đang xử lý",
  RESOLVED: "Đã xử lý",
  STOPPED: "Đã dừng sử dụng và báo Phòng Đào tạo",
  LOCKED: "Phòng đã khóa do sự cố",
  PROPOSED: "Đã đề xuất phòng thay thế",
  AWAITING_HANDOVER: "Chờ bàn giao phòng thay thế",
  RELOCATED: "Đã bàn giao phòng thay thế",
  ENDED_EARLY: "Đã kết thúc sử dụng sớm",
};
const inspectionFields = {
  identityVerified: "Đã đối chiếu người nhận",
  roomSafe: "Phòng đủ điều kiện an toàn",
  equipmentReady: "Đã kiểm tra thiết bị",
};

function BorrowerActions({ row, send, disabled }) {
  const [end, setEnd] = useState("");
  const [report, setReport] = useState("");
  const [action, setAction] = useState(null);
  if (row.status !== "IN_USE") return null;
  const lastTime = Date.parse(row.serverTime) >= Date.parse(row.endAt);
  const day = localInput(new Date(row.startAt)).slice(0, 10);
  const actions = [
    ...(!lastTime ? [["extend", "Gia hạn", Timer]] : []),
    ["report", "Báo cáo sự cố", Flag],
    ...(row.evidenceDeadlineAt && Date.parse(row.serverTime) < Date.parse(row.evidenceDeadlineAt)
      ? [["return", "Trả phòng", DoorOpen]] : []),
  ];
  const selected = action === "extend" && lastTime ? null : action;
  return <>
    <div className="student-room-actions">{actions.map(([id, label, Icon]) =>
      <button key={id} type="button" className="button button-secondary button-small"
        aria-expanded={selected === id} aria-controls={`room-action-${row.sessionId}-${id}`}
        onClick={() => setAction(selected === id ? null : id)}>
        <Icon size={16} aria-hidden="true" />{label}
      </button>)}</div>
    {!lastTime && <div id={`room-action-${row.sessionId}-extend`} className="student-action-form" hidden={selected !== "extend"}>
      <form onSubmit={event => {
        event.preventDefault();
        send("EXTEND", { endAt: day + "T" + end + ":00+07:00" });
      }}>
        <label>Giờ kết thúc mới<input type="time" value={end} required max={row.maximumEndTime || "19:00"}
          onChange={event => setEnd(event.target.value)} /></label>
        <button className="button button-secondary" disabled={disabled}>Gửi yêu cầu gia hạn</button>
      </form>
    </div>}
    <div id={`room-action-${row.sessionId}-report`} className="student-action-form" hidden={selected !== "report"}>
      <form onSubmit={event => {
        event.preventDefault();
        send("REPORT", { note: report }).then(result => { if (result) setReport(""); });
      }}>
        <label>Mô tả sự cố<textarea required rows={2} maxLength={2000} value={report}
          onChange={event => setReport(event.target.value)} /></label>
        <button className="button button-secondary" disabled={disabled}>Gửi báo cáo sự cố</button>
      </form>
    </div>
    {actions.some(([id]) => id === "return") && <div id={`room-action-${row.sessionId}-return`} className="student-action-form" hidden={selected !== "return"}>
      <ReturnUpload row={row} send={send} disabled={disabled} />
    </div>}
  </>;
}

function ReplacementInspection({ inspection, setInspection }) {
  const equipment = inspection.equipment;
  const editEquipment = (index, key, value) => setInspection({
    ...inspection,
    equipment: equipment.map((item, i) => i === index ? { ...item, [key]: value } : item),
  });
  return <fieldset className="p2-checklist">
    <legend>Kiểm tra bàn giao phòng thay thế</legend>
    {Object.entries(inspectionFields).map(([key, label]) => <label key={key} className="radio-row">
      <input type="checkbox" checked={!!inspection[key]}
        onChange={event => setInspection({ ...inspection, [key]: event.target.checked })} />{label}
    </label>)}
    <label>Ghi chú (không bắt buộc)<textarea rows={2} maxLength={2000} value={inspection.notes || ""}
      onChange={event => setInspection({ ...inspection, notes: event.target.value })} /></label>
    <h4>Thiết bị bàn giao</h4>
    {equipment.map((item, index) => <div key={index} className="form-grid three">
      <label>Tên thiết bị<input maxLength={150} value={item.name}
        onChange={event => editEquipment(index, "name", event.target.value)} /></label>
      <label>Số lượng<input type="number" min={0} max={999} value={item.quantity}
        onChange={event => editEquipment(index, "quantity", Number(event.target.value))} /></label>
      <label>Tình trạng<input maxLength={500} value={item.condition}
        onChange={event => editEquipment(index, "condition", event.target.value)} />
        <button type="button" className="text-button" onClick={() => setInspection({
          ...inspection, equipment: equipment.filter((_, i) => i !== index),
        })}>Bỏ thiết bị</button>
      </label>
    </div>)}
    <button type="button" className="button button-secondary" disabled={equipment.length >= 50}
      onClick={() => setInspection({
        ...inspection, equipment: [...equipment, { name: "", quantity: 1, condition: "" }],
      })}>Thêm thiết bị</button>
  </fieldset>;
}

function IncidentActions({ row, incident, role, path, send, disabled }) {
  const [note, setNote] = useState("");
  const [equipmentCondition, setEquipment] = useState("");
  const [rooms, setRooms] = useState(null);
  const [candidate, setCandidate] = useState("");
  const [searchError, setSearchError] = useState("");
  const [searching, setSearching] = useState(false);
  const [inspection, setInspection] = useState({ equipment: [] });
  const [reference, setReference] = useState([]);
  useEffect(() => {
    if (role !== "LECTURE_STAFF" || incident.status !== "AWAITING_HANDOVER") return;
    const controller = new AbortController();
    api("/room-equipment/" + incident.proposedRoomId, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setReference(data.items.filter(item => item.standardCount > 0 || item.actualCount > 0)); })
      .catch(() => {});
    return () => controller.abort();
  }, [role, incident.status, incident.proposedRoomId]);
  const state = incident.status;
  const pdt = role === "PDT";
  const staff = role === "LECTURE_STAFF";
  const classification = staff && (state === "REPORTED" || state === "MINOR");
  const find = staff && ["LOCKED", "PROPOSED"].includes(state);
  const handingOver = staff && state === "AWAITING_HANDOVER";
  const evidence = staff && state === "ENDED_EARLY";
  const canClear = pdt && ["RELOCATED", "ENDED_EARLY"].includes(state) && incident.lockedAt && !incident.clearedAt;
  if (!classification && !find && !handingOver && !evidence && !(pdt && state === "STOPPED") && !canClear) return null;

  const button = (label, type, fields = {}) => <button type="button" className="button button-secondary"
    disabled={disabled} onClick={() => send(type, { incidentId: incident.id, note, equipmentCondition, ...fields }).then(result => {
      if (result) {
        setNote("");
        setRooms(null);
        setCandidate("");
      }
    })}>{label}</button>;
  async function search() {
    setSearchError("");
    setSearching(true);
    try {
      setRooms(await api(path + "/replacement-rooms?incidentId=" + incident.id));
    } catch (failure) {
      setSearchError(failure.message);
    } finally {
      setSearching(false);
    }
  }
  return <div className="p3-actions">
    <label>{evidence ? "Biên bản hoặc dẫn chiếu minh chứng khi đã an toàn" : "Kết quả kiểm tra, xử lý hoặc ý kiến người mượn"}
      <textarea rows={2} maxLength={2000} value={note} onChange={event => setNote(event.target.value)} />
    </label>
    {classification && <label>Tình trạng thiết bị<textarea rows={2} maxLength={2000} value={equipmentCondition}
      onChange={event => setEquipment(event.target.value)} /></label>}
    {find && <>
      <ErrorBox error={searchError} />
      <button type="button" className="button button-secondary" disabled={disabled || searching} onClick={search}>
        Tìm phòng thay thế
      </button>
      {rooms?.length > 0 && <label>Phòng thay thế
        <select value={candidate} onChange={event => setCandidate(event.target.value)}>
          <option value="">Chọn phòng</option>
          {rooms.map(room => <option key={room.id} value={room.id}>{room.name} · {room.capacity} người</option>)}
        </select>
        {candidate && button("Ghi nhận đề xuất", "PROPOSE", { roomId: Number(candidate) })}
      </label>}
    </>}
    {handingOver && <>
      {reference.length > 0 && <ul>{reference.map(item => <li key={item.code}>
        {item.name} · {item.standardCount} {item.unit} theo danh mục{item.demoCatalog && " minh họa"} · {item.actualCount ?? "Chưa kiểm kê"}
      </li>)}</ul>}
      <ReplacementInspection inspection={inspection} setInspection={setInspection} />
    </>}
    <div className="p2-actions">
      {staff && state === "REPORTED" && button("Ghi nhận sự cố nhỏ", "CLASSIFY_MINOR")}
      {staff && state === "MINOR" && button("Lưu kết quả xử lý", "RESOLVE_MINOR")}
      {classification && row.status === "IN_USE" && button("Dừng sử dụng vì an toàn và báo Phòng Đào tạo", "STOP_UNSAFE")}
      {pdt && state === "STOPPED" && button("Khóa phòng do sự cố", "LOCK")}
      {canClear && button("Xác nhận phòng an toàn và gỡ khóa", "CLEAR")}
      {find && rooms?.length === 0 && button("Kết thúc sớm vì không có phòng phù hợp", "NO_REPLACEMENT")}
      {staff && state === "PROPOSED" && button("Người mượn đồng ý đổi phòng", "ACCEPT", { roomId: incident.proposedRoomId })}
      {staff && state === "PROPOSED" && button("Người mượn từ chối đổi phòng", "DECLINE", { roomId: incident.proposedRoomId })}
      {handingOver && button("Xác nhận bàn giao phòng thay thế", "HANDOVER_REPLACEMENT", {
        roomId: incident.proposedRoomId, inspection,
      })}
      {evidence && button("Lưu biên bản thay thế", "ADD_SAFETY_EVIDENCE")}
    </div>
  </div>;
}

function ExtensionHistory({ entries, operator }) {
  const timeline = <ul className="extension-history">{entries.map((item, index) => {
    const accepted = item.outcome === "ACCEPTED";
    const minutes = Math.round((Date.parse(item.requestedEndAt) - Date.parse(item.previousEndAt)) / 60000);
    return <li key={index}>
      <strong>Ngày {formatDate(item.occurredAt)}</strong>
      {operator ? <>
        <dl className="operator-facts">
          <div><dt>Kết thúc ban đầu</dt><dd>{formatTime(item.previousEndAt)}</dd></div>
          <div><dt>{accepted ? "Kết thúc sau gia hạn" : "Giờ đề nghị"}</dt><dd>{formatTime(item.requestedEndAt)}</dd></div>
          {accepted && Number.isFinite(minutes) && <div><dt>Thời lượng</dt><dd>{minutes} phút</dd></div>}
          <div><dt>Kết quả</dt><dd><StatusBadge status={accepted ? "Đã gia hạn" : "Không gia hạn"} tone={accepted ? "green" : "red"} /></dd></div>
        </dl>
        {item.message && <p>{item.message}</p>}
      </> : accepted && Number.isFinite(minutes) ? <>
        <div>Giờ kết thúc ban đầu: {formatTime(item.previousEndAt)} → Giờ kết thúc sau gia hạn: {formatTime(item.requestedEndAt)}</div>
        <div className="equipment-complete-icon">Gia hạn thành công thêm {minutes} phút.</div>
      </> : <div><strong>Gia hạn không thành công.</strong> {item.message}</div>}
    </li>;
  })}</ul>;
  return operator ? <section className="operator-section"><h4>Kết quả gia hạn</h4>{timeline}</section> :
    <details><summary>Kết quả gia hạn</summary>{timeline}</details>;
}

function OperatorIncident({ incident, role }) {
  const tone = ["RESOLVED","RELOCATED"].includes(incident.status) ? "green" :
    ["STOPPED","LOCKED","ENDED_EARLY"].includes(incident.status) ? "red" : "amber";
  return <>
    <div className="operator-detail-status"><h4>Sự cố tại {incident.roomName}</h4>
      <StatusBadge status={incidentLabels[incident.status]} tone={tone} /></div>
    <dl className="operator-facts">
      <div><dt>Thời điểm báo cáo</dt><dd>{formatDateTime(incident.reportedAt)}</dd></div>
      {incident.receivedAt && <div><dt>Tiếp nhận</dt><dd>{formatDateTime(incident.receivedAt)}</dd></div>}
      {incident.resolvedAt && <div><dt>Xử lý lúc</dt><dd>{formatDateTime(incident.resolvedAt)}</dd></div>}
      {incident.equipmentCondition && <div><dt>Thiết bị liên quan</dt><dd>{incident.equipmentCondition}</dd></div>}
    </dl>
    <div className="operator-notes">
      <p><strong>Báo cáo</strong> {incident.report}</p>
      {role === "LECTURE_STAFF" && incident.inspection && <p><strong>Kiểm tra</strong> {incident.inspection}</p>}
      {incident.response && <p><strong>Xử lý</strong> {incident.response}</p>}
      {incident.proposedRoom && <p><strong>Phòng thay thế</strong> {incident.proposedRoom}</p>}
      {incident.clearedAt && <p><strong>Xác nhận an toàn</strong> {formatDateTime(incident.clearedAt)}</p>}
    </div>
  </>;
}

function UseSession({ row, role, base, receivedAt, refresh, readOnly }) {
  const path = base + "/" + row.sessionId;
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const retry = useRef(null);
  async function send(type, fields) {
    setBusy(true);
    setFeedback(null);
    const body = { type, ...fields };
    const signature = JSON.stringify(body);
    const operationId = retry.current?.signature === signature ? retry.current.id : crypto.randomUUID();
    retry.current = { signature, id: operationId };
    try {
      const result = await api(path + "/actions", { method: "POST", body: { ...body, operationId } });
      retry.current = null;
      setFeedback(result);
      await refresh();
      return result;
    } catch (failure) {
      setFeedback({ outcome: "REJECTED", message: failure.message });
      return null;
    } finally {
      setBusy(false);
    }
  }
  const student = role === "STUDENT";
  const showActions = !readOnly && row.status !== "COMPLETED" && row.status !== "DAILY_CLOSED";
  const latestHandover = row.incidents.findLast(incident => incident.handedOverAt)?.handedOverAt
    || row.openedAt || receivedAt;
  const content = <>
    {feedback && <div role="status"><Notice tone={["REJECTED", "REPLACEMENT_CONFLICT"].includes(feedback.outcome)
      ? "warning" : undefined}>{feedback.message}</Notice></div>}
    {role !== "STUDENT" && row.return && <p>Đã tiếp nhận trả phòng lúc {formatDateTime(row.return.submittedAt)}.
      {row.return.incidentId && " Kết thúc sớm vì sự cố an toàn."}
      {row.return.evidenceNote && " Biên bản: " + row.return.evidenceNote}</p>}
    {student && row.returnOverdue && <Notice title="Đã quá hạn trả phòng" tone="warning">
      Thời gian sử dụng phòng đã kết thúc. Vui lòng gửi ảnh minh chứng và thực hiện trả phòng trước {formatDateTime(row.evidenceDeadlineAt)} để không ảnh hưởng đến ca sử dụng tiếp theo.
    </Notice>}
    {student && showActions && <BorrowerActions row={row} send={send} disabled={busy} />}
    {row.extensions.length > 0 && <ExtensionHistory entries={row.extensions} operator={!student} />}
    {row.incidents.map(incident => <div className="p3-incident operator-section" key={incident.id}>
      {student ? <>
        <h4>Sự cố tại {incident.roomName}</h4>
        <p><strong>{incidentLabels[incident.status]}</strong>{incident.clearedAt && " · Đã xác nhận an toàn"}</p>
        <p>{incident.report}</p>
        {incident.response && <p>Xử lý: {incident.response}</p>}
        {incident.equipmentCondition && <p>Thiết bị: {incident.equipmentCondition}</p>}
        {incident.proposedRoom && <p>Phòng thay thế: {incident.proposedRoom}
          {incident.status === "PROPOSED" && " · Phản hồi đồng ý hoặc từ chối với nhân viên phòng chờ giảng."}
        </p>}
      </> : <OperatorIncident incident={incident} role={role} />}
      {showActions && role === "LECTURE_STAFF" && incident.status !== "REPORTED" &&
        <Link className="text-link" to={`/room-equipment?room=${incident.roomId}&incident=${incident.id}`}>
          Cập nhật kiểm kê phòng gặp sự cố
        </Link>}
      {(showActions || (!readOnly && role === "LECTURE_STAFF" && ["REPORTED","MINOR"].includes(incident.status)) || (!readOnly && role === "PDT" && ["RELOCATED", "ENDED_EARLY"].includes(incident.status))) &&
        <IncidentActions row={row} incident={incident} role={role} path={path} send={send} disabled={busy} />}
    </div>)}
    {row.affectedBookings?.length > 0 && <details>
      <summary>Lịch mượn cần phối hợp</summary>
      <ul>{row.affectedBookings.map((booking, index) => <li key={index}>
        <Link to={"/handovers?requestId=" + booking.requestId}>{booking.code}</Link> · {formatDateTime(booking.startAt)}
      </li>)}</ul>
    </details>}
  </>;
  if (student) return <RequestInfoCard icon={Building2} title="Thông tin sử dụng phòng" className="student-booking-card p3-session">
    <div className="details-fields">
      <InfoField icon={Building2} label="Phòng thực tế" value={row.roomName} />
      <InfoField icon={KeyRound} label="Thời gian nhận phòng" value={formatDateTime(latestHandover)} />
      <InfoField icon={CalendarDays} label="Thời gian bắt đầu" value={formatDateTime(row.startedAt)} />
      <InfoField icon={Clock3} label="Giờ kết thúc hiện hành" value={formatDateTime(row.endAt)} />
      <InfoField icon={ClipboardCheck} label="Trạng thái sử dụng" value={sessionLabel(row)} />
      {!!row.equipmentNames?.length && <InfoField icon={ClipboardCheck} label="Thiết bị bàn giao" value={row.equipmentNames.join(", ")} />}
    </div>
    {(feedback || row.status === "IN_USE" || row.extensions.length > 0 || row.incidents.length > 0) &&
      <div className="student-card-body student-card-divider">{content}</div>}
  </RequestInfoCard>;
  return <section className="p3-session operator-session">
    <div className="operator-detail-status">
      <h3>{row.roomName} · {formatDate(row.startAt)}</h3>
      <StatusBadge status={sessionLabel(row)} tone={row.returnOverdue || row.returnEvidenceMissingAt ? "amber" : row.status === "COMPLETED" ? "green" : "blue"} />
    </div>
    <dl className="operator-facts">
      <div><dt>Bắt đầu sử dụng</dt><dd>{formatDateTime(row.startedAt)}</dd></div>
      <div><dt>Kết thúc theo lịch</dt><dd>{formatDateTime(row.endAt)}</dd></div>
    </dl>
    {!!row.equipment?.length && row.incidents.some(incident => incident.handedOverAt) && <section className="operator-section">
      <h4>Thiết bị bàn giao tại phòng thay thế</h4>
      <HandoverEquipmentTable devices={row.equipment} />
    </section>}
    {content}
  </section>;
}

export default function RoomUsePanel({ handoverId, role, receivedAt, refreshHandover, sessionId, readOnly }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const base = "/handovers/" + handoverId + "/use";
  async function load(signal) {
    try {
      const result = await api(base, { signal });
      if (!signal?.aborted) {
        setRows(sessionId == null ? result : result.filter(row => String(row.sessionId) === String(sessionId)));
        setError("");
      }
    } catch (failure) {
      if (!signal?.aborted) setError(failure.message);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    const timer = readOnly ? null : setInterval(() => load(controller.signal), 5000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [base, sessionId, readOnly]);
  if (!rows.length && !error) return null;
  const sessions = rows.map(row => <UseSession key={row.sessionId} row={row} role={role} base={base} readOnly={readOnly}
    receivedAt={receivedAt} refresh={() => Promise.all([load(), refreshHandover()])} />);
  if (role === "STUDENT") return <><ErrorBox error={error} />{sessions}</>;
  if (readOnly) return <RequestInfoCard title="Lịch sử sử dụng phòng" icon={Building2}>
    <div className="student-card-body"><ErrorBox error={error} />{sessions}</div>
  </RequestInfoCard>;
  return <RequestInfoCard title="Sử dụng phòng và xử lý phát sinh" icon={Building2} className="p3-panel">
    <div className="student-card-body"><ErrorBox error={error} />{sessions}</div>
  </RequestInfoCard>;
}
