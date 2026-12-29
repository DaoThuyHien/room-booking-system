import React, { useCallback, useEffect, useRef, useState } from "react";
import { Building2, CircleCheck, ClipboardCheck, Clock3, DoorOpen, FileText, KeyRound, PackageCheck, UserRound } from "lucide-react";
import EvidenceZoom from "../components/EvidenceZoom";
import HandoverEquipmentTable from "../components/HandoverEquipmentTable";
import { InfoField, RequestInfoCard } from "../components/RequestInfoCard";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { formatOrganizationName } from "../lib/clubName";
import { api, formatDateTime, TOKEN_KEY } from "../lib/api";
import { Empty, ErrorBox, Loading, Notice, PageHeading, Modal, StatusBadge } from "../components/UI";
import "./ReturnsPage.css";
import RoomUsePanel from "./RoomUsePanel";

const conditions = { OK: "Tốt", DAMAGED: "Hư hỏng", MISSING: "Thất lạc", OTHER: "Bất thường khác" };

function useReturnData(path) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const refresh = useCallback(async signal => {
    try {
      const value = await api(path, { signal });
      if (!signal?.aborted) { setData(value); setError(""); }
    } catch (failure) {
      if (!signal?.aborted) setError(failure.message);
    }
  }, [path]);
  useEffect(() => {
    setData(null);
    const controller = new AbortController();
    refresh(controller.signal);
    const timer = setInterval(() => refresh(controller.signal), 4000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [refresh]);
  return { data, error, refresh };
}

function EvidencePhoto({ sessionId, position }) {
  const [visible, setVisible] = useState(false);
  const [image, setImage] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let url;
    const headers = { Authorization: "Bearer " + localStorage.getItem(TOKEN_KEY) };
    fetch(`/api/returns/${sessionId}/photos/${position}`, { headers, signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error("Không mở được ảnh minh chứng.");
        return response.blob();
      })
      .then(blob => { if (!controller.signal.aborted) { url = URL.createObjectURL(blob); setImage(url); } })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [sessionId, position]);
  return <div>
    {image && <button type="button" className="return-thumbnail" onClick={() => setVisible(true)}
      aria-label={"Xem ảnh minh chứng " + position}>
      <img src={image} alt={"Ảnh minh chứng " + position} />
    </button>}
    <ErrorBox error={error} />
    {visible && image && <Modal wide title={"Ảnh minh chứng " + position} onClose={() => setVisible(false)}>
      <EvidenceZoom key={image} src={image} alt={"Ảnh minh chứng " + position} />
    </Modal>}
  </div>;
}

function InspectionForm({ row, send, busy }) {
  const source = row.transfers.at(-1) || row.dailyHandover || row.handover;
  const [conditionKind, setConditionKind] = useState("GOOD");
  const [condition, setCondition] = useState("");
  const [conditionError, setConditionError] = useState("");
  const [safe, setSafe] = useState("");
  const [evidence, setEvidence] = useState(false);
  const [abnormality, setAbnormality] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [equipment, setEquipment] = useState(() => (source?.inspection?.equipment || [])
    .map(item => ({ name: item.name, quantity: item.quantity, condition: "OK", note: "" })));
  const updateEquipment = (index, key, value) =>
    setEquipment(rows => rows.map((item, i) => i === index ? { ...item, [key]: value } : item));
  const issue = safe === "no" || equipment.some(item => item.condition !== "OK");
  return <form className="return-form" onSubmit={event => {
    event.preventDefault();
    if (conditionKind === "OTHER" && !condition.trim()) {
      setConditionError("Nhập mô tả tình trạng phòng khi chọn Khác.");
      return;
    }
    send("INSPECT", { roomConditionKind: conditionKind, roomCondition: conditionKind === "OTHER" ? condition.trim() : null,
      roomSafe: safe === "yes", evidenceChecked: evidence, abnormality, followUp, equipment });
  }}>
    <h3>Kết quả kiểm tra</h3>
    <label className="radio-row"><input type="checkbox" checked={evidence} required
      onChange={event => setEvidence(event.target.checked)} />Đã đối chiếu biên bản bàn giao và minh chứng</label>
    <div className="form-grid two">
      <label>Tình trạng phòng thực tế<select value={conditionKind}
        onChange={event => { setConditionKind(event.target.value); setConditionError(""); }}>
        <option value="GOOD">Tốt</option><option value="OTHER">Khác</option>
      </select></label>
      <label>Điều kiện an toàn<select value={safe} required onChange={event => setSafe(event.target.value)}>
        <option value="">Chọn kết quả</option><option value="yes">Đủ điều kiện</option><option value="no">Chưa đủ điều kiện</option>
      </select></label>
    </div>
    {conditionKind === "OTHER" && <>
      <label>Mô tả tình trạng phòng<textarea rows={2} maxLength={2000} value={condition}
        aria-required="true" aria-invalid={!!conditionError}
        onChange={event => { setCondition(event.target.value); setConditionError(""); }} /></label>
      <ErrorBox error={conditionError} />
    </>}
    <fieldset className="p2-checklist">
      <legend>Thiết bị đã đối chiếu</legend>
      {equipment.map((item, index) => <div className="form-grid two" key={index}>
        <label>Tên thiết bị<input required maxLength={150} value={item.name}
          onChange={event => updateEquipment(index, "name", event.target.value)} /></label>
        <label>Số lượng<input type="number" min={0} max={999} required value={item.quantity}
          onChange={event => updateEquipment(index, "quantity", Number(event.target.value))} /></label>
        <label>Tình trạng<select value={item.condition} onChange={event => updateEquipment(index, "condition", event.target.value)}>
          {Object.entries(conditions).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select></label>
        <label>Ghi chú thiết bị<input maxLength={500} value={item.note}
          onChange={event => updateEquipment(index, "note", event.target.value)} /></label>
      </div>)}
      <button type="button" className="button button-secondary" disabled={equipment.length >= 50}
        onClick={() => setEquipment([...equipment, { name: "", quantity: 1, condition: "OK", note: "" }])}>Thêm thiết bị</button>
    </fieldset>
    <div className="form-grid two">
      <label>Hỏng hóc, thất lạc hoặc bất thường<textarea rows={2} maxLength={2000} value={abnormality}
        required={issue} onChange={event => setAbnormality(event.target.value)} /></label>
      <label>Cách xử lý hoặc bộ phận tiếp nhận<textarea rows={2} maxLength={2000} value={followUp}
        required={issue || !!abnormality.trim()} onChange={event => setFollowUp(event.target.value)} /></label>
    </div>
    <button className="button button-primary" disabled={busy}>Lưu kết quả kiểm tra</button>
  </form>;
}

function ReturnRegistration({ row }) {
  const entry = row.registration;
  return <RequestInfoCard title="Thông tin đăng ký" icon={FileText}>
    <div className="details-fields">
      <InfoField icon={FileText} label="Mã yêu cầu" value={row.code} />
      <InfoField icon={UserRound} label="Người đăng ký" value={row.studentName + " · " + entry.studentCode} />
      <InfoField icon={Building2} label="Phòng đăng ký" value={entry.requestedRoom} />
      <InfoField icon={UserRound} label="Đơn vị đại diện" value={formatOrganizationName(entry.unitName, entry.organizationType)} />
      <InfoField icon={UserRound} label="Số người tham gia" value={entry.attendees + " người"} />
      <InfoField icon={FileText} label="Mục đích sử dụng" value={entry.purpose} />
    </div>
    <div className="student-card-body student-card-divider">
      <h3>Lịch sử dụng</h3>
      <ul>{row.schedule.map(slot => <li key={slot.startAt}>{slot.roomName || entry.requestedRoom} · {formatDateTime(slot.startAt)} – {formatDateTime(slot.endAt)}</li>)}</ul>
    </div>
  </RequestInfoCard>;
}

function ReturnHandover({ row }) {
  return <RequestInfoCard title="Biên bản bàn giao" icon={KeyRound}>
    {[row.handover, row.dailyHandover, ...row.transfers].filter(Boolean).map((entry, index) => <div className="student-card-body" key={entry.handedOverAt}>
      <h3>{index === 0 ? "Nhận phòng" : entry === row.dailyHandover ? "Mở phòng ngày sử dụng" : "Bàn giao phòng thay thế"} · {entry.roomName}</h3>
      <p>{formatDateTime(entry.handedOverAt)}{entry.recipientName && " · Người nhận: " + entry.recipientName}</p>
      {entry.inspection?.roomCondition && <p>{entry.inspection.roomCondition}</p>}
      {entry.inspection?.notes && <p>{entry.inspection.notes}</p>}
      <HandoverEquipmentTable devices={entry.inspection?.equipment || []} />
    </div>)}
  </RequestInfoCard>;
}

const returnOutcomes = {
  ON_TIME: "Trả đúng hạn", LATE: "Trả muộn", NO_EVIDENCE: "Không gửi minh chứng", SAFETY_EXCEPTION: "Kết thúc vì sự cố an toàn",
};
const returnStates = {
  CHECK: "Chờ kiểm tra", CONFIRM: "Chờ xác nhận", COMPLETED: "Đã hoàn tất", NO_EVIDENCE: "Đã kết thúc – Không gửi minh chứng",
};

function returnState(row) {
  if (row.returnOutcome === "NO_EVIDENCE") return "NO_EVIDENCE";
  if (row.status === "COMPLETED") return "COMPLETED";
  return row.checkedAt ? "CONFIRM" : "CHECK";
}

function lateDuration(seconds) {
  if (seconds == null) return null;
  if (!seconds) return "Dưới 1 giây";
  const minutes = Math.floor(seconds / 60), remainder = seconds % 60;
  return [minutes && `${minutes} phút`, remainder && `${remainder} giây`].filter(Boolean).join(" ");
}

function ReturnRecord({ id, role, standalone = false }) {
  const { data: row, error, refresh } = useReturnData("/returns/" + id);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [safetyNote, setSafetyNote] = useState("");
  const pendingOperation = useRef(null);

  async function send(type, fields = {}) {
    const input = { type, ...fields };
    const key = JSON.stringify(input);
    const operationId = pendingOperation.current?.key === key ? pendingOperation.current.id : crypto.randomUUID();
    pendingOperation.current = { key, id: operationId };
    setFeedback(""); setBusy(true);
    try {
      await api(`/returns/${id}/actions`, { method: "POST", body: { ...input, operationId } });
      pendingOperation.current = null;
      await refresh();
    } catch (failure) {
      setFeedback(failure.message);
    } finally { setBusy(false); }
  }

  if (error) return <ErrorBox error={error} onRetry={() => refresh()} />;
  if (!row) return <Loading />;
  const staff = role === "LECTURE_STAFF";
  const checked = !!row.checkedAt;
  const state = returnState(row);
  const complete = row.status === "COMPLETED";
  const missingEvidence = state === "NO_EVIDENCE";
  const detailState = state === "COMPLETED" ? "Đã hoàn tất trả phòng" : returnStates[state];
  const late = lateDuration(row.lateSeconds);
  const handed = (row.transfers.at(-1) || row.dailyHandover || row.handover)?.inspection?.equipment || [];
  const verified = handed.length > 0 &&
    handed.every(item => row.equipment?.some(result => equipmentKey(result) === equipmentKey(item) &&
      result.condition === "OK" && result.quantity === item.quantity)) &&
    row.equipment.every(item => item.condition === "OK") && row.roomSafe;
  if (role === "STUDENT") return <RequestInfoCard title="Trả phòng" icon={DoorOpen}
    className="student-booking-card return-record" aria-label="Kết quả trả phòng">
    <div className="details-fields">
      <InfoField icon={ClipboardCheck} label="Trạng thái trả phòng" value={detailState} />
      <InfoField icon={Building2} label="Phòng trả" value={row.roomName} />
      <InfoField icon={ClipboardCheck} label="Kết quả trả phòng" value={returnOutcomes[row.returnOutcome]} />
      {row.submittedAt && <InfoField icon={Clock3} label="Thời điểm gửi yêu cầu" value={formatDateTime(row.submittedAt)} />}
      {late && <InfoField icon={Clock3} label="Thời gian trả muộn" value={late} />}
      {missingEvidence && <InfoField icon={Clock3} label="Thời điểm kết thúc ca" value={formatDateTime(row.returnEvidenceMissingAt)} />}
      {complete && !missingEvidence && <>
        <InfoField icon={Clock3} label="Xác nhận hoàn tất" value={formatDateTime(row.completedAt)} />
        <InfoField icon={ClipboardCheck} label="Tình trạng phòng" value="Đã kiểm tra và tiếp nhận lại phòng" />
        {!!row.equipment?.length && <InfoField icon={PackageCheck} label="Kết quả kiểm tra thiết bị"
          value={row.equipment.map(item => item.name + " · " + conditions[item.condition]).join(", ")} />}
      </>}
    </div>
    {complete && !missingEvidence && <div className="student-card-body student-card-divider">
      {verified && <p className="equipment-complete-icon equipment-status"><CircleCheck size={18} /> Thiết bị bàn giao đầy đủ và hoạt động tốt</p>}
      {row.abnormality && <p>{row.abnormality}{row.followUp && " · " + row.followUp}</p>}
    </div>}
    {(!complete || !!row.photos.length || row.incidentId) && <div className="student-card-body student-card-divider">
      {!complete && <p>Vui lòng chờ nhân viên kiểm tra phòng và thiết bị.</p>}
      {row.illustrationKey && row.evidenceNote && <p>{row.evidenceNote}</p>}
      {!!row.photos.length && <>
        <h3>Ảnh minh chứng</h3>
        <div className="return-photos">{row.photos.map(photo =>
          <EvidencePhoto key={photo.position} sessionId={id} position={photo.position} />)}</div>
      </>}
      {row.incidentId && <p>Kết thúc sớm vì sự cố an toàn.</p>}
    </div>}
  </RequestInfoCard>;
  return <div className="return-history">
    {standalone && row.registration && <>
      {row.illustrationKey && <span className="illustration-tag">Dữ liệu lịch sử minh họa</span>}
      <ReturnRegistration row={row} />
      <ReturnHandover row={row} />
      <RoomUsePanel handoverId={row.handoverId} sessionId={row.sessionId} role={role} readOnly />
    </>}
    <RequestInfoCard title="Thông tin trả phòng" icon={DoorOpen} className="return-record" aria-label="Hồ sơ trả phòng">
      <div className="details-fields">
        <InfoField icon={Building2} label="Phòng sử dụng" value={row.roomName} />
        {row.submittedAt && <InfoField icon={Clock3} label="Gửi trả phòng" value={formatDateTime(row.submittedAt)} />}
        {row.actualEndAt && <InfoField icon={Clock3} label="Kết thúc thực tế" value={formatDateTime(row.actualEndAt)} />}
        <InfoField icon={ClipboardCheck} label="Kết quả trả phòng" value={returnOutcomes[row.returnOutcome]} />
        {late && <InfoField icon={Clock3} label="Thời gian trả muộn" value={late} />}
        {missingEvidence && <InfoField icon={Clock3} label="Thời điểm kết thúc ca" value={formatDateTime(row.returnEvidenceMissingAt)} />}
        <InfoField icon={Clock3} label="Giờ kết thúc đã chốt" value={formatDateTime(row.effectiveEndAt)} />
        {checked && <InfoField icon={ClipboardCheck} label="Kiểm tra thực tế"
          value={[formatDateTime(row.checkedAt), row.checkedBy].filter(Boolean).join(" · ")} />}
        {row.confirmedAt && <InfoField icon={KeyRound} label="Xác nhận tiếp nhận"
          value={[formatDateTime(row.confirmedAt), row.confirmedBy].filter(Boolean).join(" · ")} />}
        {row.completedAt && <InfoField icon={Clock3} label="Hoàn tất" value={formatDateTime(row.completedAt)} />}
      </div>
      <div className="student-card-body student-card-divider">
        <h3>{detailState}</h3>
        {missingEvidence && <p>Ca đã kết thúc theo hạn gửi minh chứng. Chưa có biên bản kiểm tra trả phòng.</p>}
        {!standalone && <Link className="text-link" to={`/returns/${id}`}>Xem hồ sơ trả phòng</Link>}
        {row.priority && !complete && <Notice tone="warning">Có ca tiếp theo. Ưu tiên kiểm tra trả phòng.</Notice>}
        {!missingEvidence && <h3>Minh chứng</h3>}
        {row.illustrationKey && row.evidenceNote && <p>{row.evidenceNote}</p>}
        {row.incidentId && <p>{row.evidenceNote || "Biên bản thay thế sẽ được ghi khi đủ điều kiện an toàn."}</p>}
        <div className="return-evidence">{row.photos.map(item =>
          <EvidencePhoto key={item.position} position={item.position} sessionId={row.sessionId} />
        )}</div>
        {staff && !standalone && <details>
          <summary>Đối chiếu các lần bàn giao</summary>
          <ReturnHandover row={row} />
        </details>}
        {checked && <div className="return-result">
          <h3>Kết quả kiểm tra</h3>
          {complete && <p><StatusBadge status="Đã kiểm tra và tiếp nhận lại phòng" tone="green" /></p>}
          <p>{row.roomCondition} · {row.roomSafe ? "Đủ điều kiện an toàn" : "Chưa đủ điều kiện an toàn"}</p>
          {verified && <p className="equipment-complete-icon equipment-status"><CircleCheck size={18} /> Thiết bị bàn giao đầy đủ và hoạt động tốt</p>}
          {(row.equipment.length > 0 || handed.length > 0) && <EquipmentComparison row={row} />}
          {staff && !complete && <Link className="text-link" to={`/room-equipment?room=${row.roomId}&return=${id}`}>Cập nhật kiểm kê phòng đã trả</Link>}
          {row.abnormality && <p>{row.abnormality} · {row.followUp}</p>}
          {row.clearedAt && <p>Đã xác nhận lại điều kiện an toàn lúc {formatDateTime(row.clearedAt)}.</p>}
        </div>}
        {row.affectedBookings?.length > 0 && <details>
          <summary>Lịch phòng cần phối hợp</summary>
          <ul>{row.affectedBookings.map((item, index) =>
            <li key={index}><Link to={`/handovers?requestId=${item.requestId}`}>{item.code}</Link> · {formatDateTime(item.startAt)}</li>
          )}</ul>
        </details>}
        <ErrorBox error={feedback} />
        {staff && !complete && !checked && !row.illustrationKey && <InspectionForm row={row} send={send} busy={busy} />}
        {staff && !complete && checked && !row.confirmedAt && !row.illustrationKey &&
          <button className="button button-primary" type="button" disabled={busy}
            onClick={() => send("CONFIRM")}>Xác nhận tiếp nhận lại phòng và thiết bị</button>}
        {!complete && row.confirmedAt && <Notice>Đã ghi nhận xác nhận tiếp nhận. Hồ sơ đang được hoàn tất.</Notice>}
        {role === "PDT" && complete && row.blockedAt && !row.clearedAt && !row.illustrationKey && <form className="return-form" onSubmit={event => {
          event.preventDefault(); send("CLEAR_SAFETY", { note: safetyNote });
        }}>
          <label>Kết quả kiểm tra an toàn<textarea required maxLength={2000} value={safetyNote}
            onChange={event => setSafetyNote(event.target.value)} /></label>
          <button className="button button-secondary" disabled={busy}>Gỡ chặn do kiểm tra trả phòng</button>
        </form>}
      </div>
    </RequestInfoCard>
  </div>;
}

const equipmentKey = item => item.name.trim().toLocaleLowerCase("vi");

function EquipmentComparison({ row }) {
  const prior = (row.transfers.at(-1) || row.dailyHandover || row.handover)?.inspection?.equipment || [];
  const received = new Map(prior.map(item => [equipmentKey(item), item]));
  const returned = new Map(row.equipment.map(item => [equipmentKey(item), item]));
  const keys = new Set([...received.keys(), ...returned.keys()]);
  return <div className="p2-table-scroll"><table className="requests-table">
    <thead><tr><th scope="col">Thiết bị</th><th scope="col">Nhận</th><th scope="col">Trả</th>
      <th scope="col">Tình trạng</th><th scope="col">Ghi chú</th></tr></thead>
    <tbody>{Array.from(keys, key => {
      const before = received.get(key);
      const after = returned.get(key);
      return <tr key={key}>
        <th scope="row">{after?.name || before?.name}</th><td>{before?.quantity ?? "—"}</td>
        <td>{after?.quantity ?? "—"}</td><td>{after ? <StatusBadge status={conditions[after.condition] || after.condition}
          tone={after.condition === "OK" ? "green" : "amber"} /> : "Chưa ghi nhận đối chiếu"}</td>
        <td>{after?.note || "—"}</td>
      </tr>;
    })}</tbody>
  </table></div>;
}

export function RoomReturnPanel({ handoverId, role }) {
  const { data, error } = useReturnData("/returns?handoverId=" + handoverId);
  if (error) return <ErrorBox error={error} />;
  return data?.map(row => <ReturnRecord key={row.sessionId} id={row.sessionId} role={role} />);
}

const returnPageSize = 12;

function ReturnList() {
  const [params, setParams] = useSearchParams();
  const state = params.get("state") || (params.get("completed") === "true" ? "COMPLETED" : "");
  const outcome = params.get("outcome") || "";
  const search = params.get("q") || "";
  const page = Math.max(1, Number.parseInt(params.get("page"), 10) || 1);
  const { data, error } = useReturnData("/returns");
  const query = search.trim().toLocaleLowerCase("vi");
  const matches = (data || []).filter(row => (!state || returnState(row) === state)
    && (!outcome || row.returnOutcome === outcome)
    && [row.code, row.roomName].some(value => value.toLocaleLowerCase("vi").includes(query)));
  if (state === "COMPLETED" || state === "NO_EVIDENCE")
    matches.sort((a, b) => Date.parse(b.submittedAt || b.returnEvidenceMissingAt) - Date.parse(a.submittedAt || a.returnEvidenceMissingAt));
  const pages = Math.max(1, Math.ceil(matches.length / returnPageSize));
  const current = Math.min(page, pages);
  function change(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== "page") next.delete("page");
    if (key === "state") next.delete("completed");
    setParams(next, { replace: true });
  }
  return <>
    <PageHeading title="Trả phòng" />
    <section className="panel create-panel p2-panel">
      <div className="form-grid three">
        <label>Trạng thái hồ sơ<select value={state} onChange={event => change("state", event.target.value)}>
          <option value="">Tất cả trạng thái</option>
          {Object.entries(returnStates).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        </select></label>
        <label>Kết quả trả phòng<select value={outcome} onChange={event => change("outcome", event.target.value)}>
          <option value="">Tất cả kết quả</option>
          {Object.entries(returnOutcomes).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        </select></label>
        <label>Tìm mã yêu cầu hoặc phòng<input type="search" value={search}
          onChange={event => change("q", event.target.value)} /></label>
      </div>
      {error ? <ErrorBox error={error} /> : !data ? <Loading /> : !matches.length ?
        <Empty title="Chưa có hồ sơ trả phòng phù hợp" /> :
        <div className="p2-table-scroll return-table"><table className="requests-table">
          <thead><tr>{["Mã yêu cầu", "Người đăng ký", "Phòng sử dụng", "Thời gian gửi trả phòng", "Trạng thái", "Kết quả", "Thao tác"].map(label =>
            <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{matches.slice((current - 1) * returnPageSize, current * returnPageSize).map(row => {
            const target = { pathname: "/returns/" + row.sessionId, search: params.toString() };
            return <tr key={row.sessionId}>
              <td><Link to={target}>{row.code}</Link>{row.illustrationKey && <small>Minh họa</small>}</td>
              <td>{row.studentName}</td><td>{row.roomName}</td><td>{formatDateTime(row.submittedAt)}</td>
              <td>{returnStates[returnState(row)]}{returnState(row) === "CHECK" && row.priority && <small>Ưu tiên kiểm tra</small>}</td>
              <td>{returnOutcomes[row.returnOutcome]}</td>
              <td><Link className="button button-secondary button-small" to={target}
                aria-label={"Xem chi tiết " + row.code}>Xem chi tiết</Link></td>
            </tr>;
          })}</tbody>
        </table></div>}
      {pages > 1 && <nav className="return-pages" aria-label="Phân trang hồ sơ">
        <span>Trang {current}/{pages} · {matches.length} hồ sơ</span>
        <button className="button button-secondary button-small" disabled={current === 1}
          onClick={() => change("page", current - 1)}>Trang trước</button>
        <button className="button button-secondary button-small" disabled={current === pages}
          onClick={() => change("page", current + 1)}>Trang sau</button>
      </nav>}
    </section>
  </>;
}

export default function ReturnsPage({ role }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  return id ? <>
    <PageHeading title="Hồ sơ trả phòng" action={role === "LECTURE_STAFF" ?
      <Link className="button button-secondary" to={{ pathname: "/returns", search: params.toString() }}>Danh sách trả phòng</Link> : null} />
    <ReturnRecord key={id} id={id} role={role} standalone />
  </> : <ReturnList />;
}
