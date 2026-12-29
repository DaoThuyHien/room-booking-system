import HandoverEquipmentTable from "../components/HandoverEquipmentTable";
import CancelSchedule from "../components/CancelSchedule";
import React, { useCallback, useEffect, useState } from "react";
import { Building2, CalendarDays, ClipboardCheck, Clock3, FileText, KeyRound, PackageCheck, UserRound, UsersRound } from "lucide-react";
import { InfoField, RequestInfoCard, timeRange } from "../components/RequestInfoCard";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { formatOrganizationName } from "../lib/clubName";
import { api, formatDate, formatDateTime, formatTime, localInput } from "../lib/api";
import { Empty, ErrorBox, Loading, Notice, PageHeading, StatusBadge, SubmitButton } from "../components/UI";
import { RoomReturnPanel } from "./ReturnsPage";
import DayField from "../components/DayField";
import RoomUsePanel, { useLabels, useQueueLabels } from "./RoomUsePanel";
import "./HandoverPage.css";

const states = {
  PENDING: "Chưa đến giờ bàn giao", READY: "Đến giờ bàn giao", DAILY_OPEN: "Chờ mở phòng ngày tiếp theo", INCIDENT: "Đang xử lý bất thường",
  HANDED_OVER: "Đã bàn giao", IN_USE: "Đã bàn giao · Đang sử dụng", FAILED: "Không thể bàn giao",
  OVERDUE: "Hủy do quá hạn bàn giao", EXPIRING: "Đang xử lý quá hạn", WITHDRAWN: "Đã hủy lịch", STUDENT_CANCELLED: "Sinh viên đã hủy",
};
const handoverTone = {
  PENDING: "gray", READY: "blue", INCIDENT: "amber", HANDED_OVER: "green", IN_USE: "green",
  FAILED: "red", OVERDUE: "red", EXPIRING: "amber", WITHDRAWN: "gray", STUDENT_CANCELLED: "gray", COMPLETED: "green",
  SUSPENDED: "red", AWAITING_HANDOVER: "amber", RETURN_PENDING_INSPECTION: "blue", DAILY_CLOSED: "green",
  DAILY_OPEN: "blue", RETURN_OVERDUE: "amber", INCIDENT_PENDING: "amber",
};
const dateToday = () => localInput(new Date()).slice(0, 10);

function useData(path, poll = true) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const refresh = useCallback(async (signal) => {
    if (!path) return;
    try {
      setData(await api(path, { signal }));
      setError("");
    } catch (failure) {
      if (failure.name !== "AbortError") setError(failure.message);
    }
  }, [path]);
  useEffect(() => {
    setData(null);
    const controller = new AbortController();
    refresh(controller.signal);
    const timer = path && poll ? setInterval(() => refresh(controller.signal), 5000) : null;
    return () => { clearInterval(timer); controller.abort(); };
  }, [path, poll, refresh]);
  return { data, error, refresh };
}

function HandoverList({ user, usage }) {
  const [params] = useSearchParams();
  const requestId = params.get("requestId");
  const [cancel, setCancel] = useState(null);
  const [date, setDate] = useState(requestId || usage ? "" : dateToday);
  const [roomId, setRoomId] = useState("");
  const [state, setState] = useState("");
  const [rooms, setRooms] = useState([]);
  const query = new URLSearchParams();
  if (date) query.set("date", date);
  if (usage) {
    query.set("usage", "true");
    if (state) query.set("useStatus", state);
  }
  if (roomId) query.set("roomId", roomId);
  if (requestId) query.set("requestId", requestId);
  const { data, error, refresh } = useData("/handovers?" + query);
  useEffect(() => {
    const controller = new AbortController();
    api("/rooms", { signal: controller.signal }).then(setRooms).catch(() => {});
    return () => controller.abort();
  }, []);
  const filtered = data?.filter(row => usage || !state || (row.studentCancelled ? "STUDENT_CANCELLED" : row.displayStatus) === state);
  const title = usage
    ? user.role === "PDT" ? "Quản lý sự cố" : "Sử dụng phòng và xử lý sự cố"
    : user.role === "LECTURE_STAFF" ? "Quản lý bàn giao phòng" : "Theo dõi bàn giao";
  const path = usage ? "/room-use" : "/handovers";
  const showActions = !usage && user.role === "PDT";
  const filterOptions = usage ? useQueueLabels : requestId ? states :
    Object.fromEntries(Object.entries(states).filter(([key]) => !["HANDED_OVER", "IN_USE"].includes(key)));
  return <>
    <PageHeading title={title} />
    <section className="panel create-panel p2-panel">
      <div className="form-grid three">
        <DayField id="p2-date" label="Ngày sử dụng" value={date} onChange={setDate} />
        <label htmlFor="p2-room">Phòng<select id="p2-room" value={roomId} onChange={e=>setRoomId(e.target.value)}>
          <option value="">Tất cả phòng</option>{rooms.map(room=><option key={room.id} value={room.id}>{room.name}</option>)}
        </select></label>
        <label htmlFor="p2-status">Trạng thái<select id="p2-status" value={state} onChange={e=>setState(e.target.value)}>
          <option value="">Tất cả trạng thái</option>{Object.entries(filterOptions).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
      </div>
      {cancel && <CancelSchedule requestId={cancel.requestId} preferredSession={cancel.displayStatus === "DAILY_OPEN" ? cancel.dailySessionId : cancel.sessionId}
        onClose={() => setCancel(null)} onCancelled={() => { setCancel(null); refresh(); }} />}
      {error ? <ErrorBox error={error}/> : !data ? <Loading/> : !filtered.length ? <Empty title={usage ? "Chưa có lượt sử dụng phù hợp" : "Chưa có lượt bàn giao phù hợp"} description="Thử chọn ngày hoặc phòng khác." /> :
        <div className="p2-table-scroll"><table className="requests-table p2-table">
          <thead><tr><th scope="col">Yêu cầu / Phiên</th><th scope="col">Đăng ký</th><th scope="col">Phòng</th>
            <th scope="col">{usage ? "Lịch sử dụng" : "Lịch và cửa sổ nhận"}</th><th scope="col">Trạng thái</th>{showActions && <th scope="col">Thao tác</th>}</tr></thead>
          <tbody>{filtered.map(row=><tr key={row.useSessionId && usage ? row.useSessionId : row.sessionId}>
            <td><Link to={path+"/"+row.sessionId+(usage && row.useSessionId ? "?sessionId="+row.useSessionId : "")}>{row.code} · {formatDateTime(usage ? row.useStartAt || row.startAt : row.displayStatus === "DAILY_OPEN" ? row.dailyStartAt : row.startAt)}</Link></td>
            <td><strong>{row.studentName}</strong><small>{formatOrganizationName(row.unitName, row.organizationType)} · {row.attendees} người</small><small>{row.purpose}</small></td>
            <td>{row.useRoomName || row.actualRoom}<small>{(row.useRoomName || row.actualRoom) !== row.originalRoom ? "Ban đầu: " + row.originalRoom : ""}</small></td>
            <td>{formatDateTime(usage ? row.useStartAt || row.startAt : row.displayStatus === "DAILY_OPEN" ? row.dailyStartAt : row.startAt)} – {formatDateTime(usage ? row.useEndAt || row.endAt : row.displayStatus === "DAILY_OPEN" ? row.dailyEndAt : row.endAt)}{!usage && row.displayStatus !== "DAILY_OPEN" && <small>{formatDateTime(row.opensAt)} – {formatDateTime(row.deadlineAt)}</small>}</td>
            <td><StatusBadge status={usage && useQueueLabels[row.useStatus] || states[row.studentCancelled ? "STUDENT_CANCELLED" : row.displayStatus]}
                tone={handoverTone[usage ? row.useStatus : row.displayStatus]} />
              {row.incidentDetail && <small>{row.incidentDetail}</small>}
              {row.failureReason && <small>{row.failureReason}</small>}
              {row.proposedRoomId && <small>Đề xuất {rooms.find(room=>room.id===row.proposedRoomId)?.name || row.proposedRoomId}</small>}</td>
            {showActions && <td className="handover-action-cell">{row.scheduleCancellable &&
              <button type="button" className="button button-small handover-cancel-button" onClick={() => setCancel(row)}>Hủy lịch</button>}</td>}
          </tr>)}</tbody>
        </table></div>}
    </section>
  </>;
}

const labels = {
  identityVerified: "Đã đối chiếu người nhận",
  roomSafe: "Phòng đủ điều kiện an toàn", equipmentReady: "Đã kiểm tra thiết bị",
};
const eventLabels = {
  AUTHORIZE:"Ủy quyền người nhận", CHECK_PRIOR:"Kiểm tra ca trước", RECEIVE:"Xác nhận bàn giao",
  INCIDENT:"Ghi nhận sự cố", ESCALATE:"Báo Phòng Đào tạo", REASSESS:"Đánh giá lại sự cố",
  REPAIR:"Xác nhận khắc phục", CLEAR_SAFETY:"Xác nhận an toàn", PROPOSE:"Đề xuất phòng",
  DECIDE:"Quyết định đổi phòng", NO_REPLACEMENT:"Không có phòng thay thế",
  DAILY_OPEN:"Mở phòng", DAILY_CLOSE:"Đóng và kiểm tra phòng", OVERDUE:"Quá hạn", IN_USE:"Bắt đầu sử dụng",
};

function HandoverActions({ user, row, refresh }) {
  const [receiver, setReceiver] = useState(row.authorizedCode || (user.role === "STUDENT" ? "" : row.studentCode) || "");
  const [note, setNote] = useState("");
  const [repairPossible, setRepairPossible] = useState(true);
  const [checks, setChecks] = useState({});
  const [equipment, setEquipment] = useState([]);
  const [candidates, setCandidates] = useState(null);
  const [candidate, setCandidate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [operation, setOperation] = useState(null);
  const waiting = ["PENDING", "INCIDENT"].includes(row.status);
  const within = Date.parse(row.serverTime) >= Date.parse(row.opensAt) && Date.parse(row.serverTime) < Date.parse(row.deadlineAt);
  const onTime = waiting && within;
  const staff = user.role === "LECTURE_STAFF";
  const canAuthorize = waiting && user.role === "STUDENT" && Date.parse(row.serverTime) < Date.parse(row.deadlineAt);
  const active = ["HANDED_OVER","IN_USE"].includes(row.status);
  const checklistReady = Object.keys(labels).every(key => checks[key]);
  const inspection = { ...checks, notes: note, equipment };
  async function act(type, fields = {}) {
    if (busy) return;
    const payload = { type, note, ...fields };
    const signature = JSON.stringify(payload);
    const operationId = operation?.signature === signature ? operation.id : crypto.randomUUID();
    setOperation({ signature, id: operationId });
    setBusy(true);
    setError("");
    try {
      await api("/handovers/" + row.sessionId + "/actions", {
        method: "POST", body: { ...payload, operationId },
      });
      setOperation(null);
      setNote("");
      setCandidates(null);
      setCandidate("");
      await refresh();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  async function search() {
    setBusy(true);
    setError("");
    try { setCandidates(await api("/handovers/"+row.sessionId+"/replacement-rooms")); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  const action = (label,type,fields={}) => <button type="button" className="button button-secondary" disabled={busy}
    onClick={()=>act(type,fields)}>{label}</button>;
  function equipmentField(index,key,value) {
    setEquipment(rows=>rows.map((item,i)=>i===index?{...item,[key]:value}:item));
  }
  const checklist = <fieldset className="p2-checklist">
    <legend>Kiểm tra điều kiện</legend>
    {Object.entries(labels).map(([key,label])=><label key={key} className="radio-row">
      <input type="checkbox" checked={!!checks[key]} onChange={e=>setChecks({...checks,[key]:e.target.checked})}/>{label}
    </label>)}
    {row.equipmentReference?.length > 0 && <>
      <h4>Danh mục để đối chiếu</h4>
      <ul>{row.equipmentReference.map(item => <li key={item.code}>
        {item.name} · {item.standardCount} {item.unit} theo danh mục{item.demoCatalog && " minh họa"}
        {item.actualCount == null ? " · Chưa kiểm kê" :
          ` · Kiểm kê ${item.actualCount}, tốt ${item.goodCount}, hỏng ${item.damagedCount}, bảo trì ${item.maintenanceCount}`}
      </li>)}</ul>
    </>}
    <h4>Thiết bị bàn giao thực tế</h4>
    {equipment.map((item,index)=><div key={index} className="form-grid three">
      <label>Thiết bị<input maxLength="150" value={item.name} onChange={e=>equipmentField(index,"name",e.target.value)}/></label>
      <label>Số lượng<input type="number" min="0" max="999" value={item.quantity} onChange={e=>equipmentField(index,"quantity",Number(e.target.value))}/></label>
      <label>Tình trạng<input maxLength="500" value={item.condition} onChange={e=>equipmentField(index,"condition",e.target.value)}/>
        <button type="button" className="text-button" onClick={()=>setEquipment(rows=>rows.filter((_,i)=>i!==index))}>Bỏ thiết bị</button></label>
    </div>)}
    <button type="button" className="button button-secondary" disabled={equipment.length>=50}
      onClick={()=>setEquipment([...equipment,{name:"",quantity:1,condition:""}])}>Thêm thiết bị</button>
  </fieldset>;
  const daily = staff && active && row.bookingMode==="CONSECUTIVE_DAYS";
  const canClear = user.role==="PDT" && row.incidents?.some(incident=>!incident.resolvedAt);
  if (canAuthorize) return <RequestInfoCard title="Ủy quyền nhận phòng" icon={UserRound} className="student-booking-card">
    <div className="student-card-body">
      <p>Nếu bạn không thể đến, nhập mã sinh viên của người sẽ nhận phòng thay bạn.</p>
      <form className="student-authorization" onSubmit={event => {
        event.preventDefault();
        if (receiver.trim()) act("AUTHORIZE", { recipientCode: receiver });
      }}>
        <label htmlFor={`p2-recipient-${row.sessionId}`}>Mã sinh viên của người được ủy quyền
          <input id={`p2-recipient-${row.sessionId}`} value={receiver} maxLength={64} required
            onChange={event => setReceiver(event.target.value)} />
        </label>
        <SubmitButton type="submit" busy={busy} disabled={busy || !receiver.trim()}>Lưu ủy quyền</SubmitButton>
      </form>
      {row.authorizedName && <p>Đã ủy quyền cho <strong>{row.authorizedName} · {row.authorizedCode}</strong>.</p>}
      <ErrorBox error={error} />
    </div>
  </RequestInfoCard>;
  if (!(staff && onTime) && !daily && !canClear) return null;
  return <RequestInfoCard title="Thao tác bàn giao" icon={KeyRound}><div className="student-card-body">
    <ErrorBox error={error}/>
    {(staff || canClear) && <label htmlFor="p2-note">Ghi chú (không bắt buộc)
      <textarea id="p2-note" rows="2" value={note} maxLength="2000" onChange={e=>setNote(e.target.value)}/>
    </label>}
    {staff && onTime && <>
      {row.priorCheckRequired && <Notice tone="warning">Ca trước chưa có xác nhận kiểm tra trả phòng. Sau khi đối chiếu thực tế, ghi nhận kết quả bên dưới.</Notice>}
      {row.priorCheckRequired && action("Ghi nhận đã kiểm tra ca trước","CHECK_PRIOR")}
      {row.status==="PENDING" && <>
        <label htmlFor="p2-recipient">Mã người đến nhận
          <input id="p2-recipient" value={receiver} maxLength={64} onChange={e=>setReceiver(e.target.value)}/>
        </label>
        {checklist}
        <SubmitButton type="button" busy={busy} disabled={!checklistReady || !receiver.trim()} onClick={()=>act("RECEIVE",{roomId:row.actualRoomId,recipientCode:receiver,inspection})}>
          Xác nhận bàn giao
        </SubmitButton>
      </>}
      <fieldset className="p2-checklist">
        <legend>Xử lý bất thường</legend>
        <label className="radio-row"><input type="checkbox" checked={repairPossible} onChange={e=>setRepairPossible(e.target.checked)}/> Có thể khắc phục tại chỗ</label>
        <div className="p2-actions">
          {row.status==="PENDING" && action("Ghi nhận sự cố","INCIDENT",{repairPossible})}
          {row.status==="INCIDENT" && <>
            {action("Báo Phòng Đào tạo","ESCALATE")}
            {action("Lưu đánh giá lại","REASSESS",{repairPossible})}
            {row.repairPossible ? action("Đã khắc phục","REPAIR")
              : <button type="button" className="button button-secondary" disabled={busy} onClick={search}>Tìm phòng thay thế</button>}
          </>}
        </div>
        {row.status==="INCIDENT" && !row.repairPossible && <>
          {candidates?.length>0 && <label>Phòng phù hợp
            <select value={candidate} onChange={e=>setCandidate(e.target.value)}>
              <option value="">Chọn phòng</option>
              {candidates.map(room=><option key={room.id} value={room.id}>{room.name} · {room.capacity} người{room.recommended?" · Đề xuất":""}</option>)}
            </select>
            {candidate && action("Ghi nhận đề xuất","PROPOSE",{roomId:Number(candidate)})}
          </label>}
          {candidates?.length===0 && <>
            <Notice tone="warning">Không có phòng phù hợp với các phiên còn lại.</Notice>
            {action("Ghi nhận không thể bàn giao","NO_REPLACEMENT")}
          </>}
          {row.proposedRoomId && <div className="p2-actions">
            {action("Người mượn đồng ý đổi phòng","DECIDE",{roomId:row.proposedRoomId,accepted:true})}
            {action("Người mượn từ chối đổi phòng","DECIDE",{roomId:row.proposedRoomId,accepted:false})}
          </div>}
        </>}
      </fieldset>
    </>}
    {daily && <>
      <h3>Đóng / mở phòng giữa các ngày</h3>
      {checklist}
      {row.slots.filter(slot => slot.active).map((slot,index,activeSlots)=><div key={slot.sessionId} className="p2-actions">
        <span>#{slot.sessionId} · {formatDateTime(slot.startAt)} – {formatDateTime(slot.endAt)}</span>
        {slot.openedAt && !slot.closedAt && (index < activeSlots.length - 1 || row.status === "HANDED_OVER") && Date.parse(row.serverTime)>=Date.parse(slot.endAt) &&
          action("Đã đóng và kiểm tra","DAILY_CLOSE",{sessionId:slot.sessionId})}
        {!slot.openedAt && Date.parse(row.serverTime)>=Date.parse(slot.startAt) &&
          Date.parse(row.serverTime)<Date.parse(slot.endAt) && action("Ghi nhận mở phòng","DAILY_OPEN",{sessionId:slot.sessionId,inspection})}
      </div>)}
    </>}
    {canClear && row.incidents.filter(incident=>!incident.resolvedAt).map(incident=><div key={incident.id} className="p2-actions">
      <span>{incident.roomName} · {incident.detail}</span>
      {action("Đã kiểm tra phòng an toàn","CLEAR_SAFETY",{roomId:incident.roomId})}
    </div>)}
  </div></RequestInfoCard>;
}

function StudentReception({ row }) {
  const single = row.slots.length === 1;
  const slot = row.slots[0];
  const receivedAt = row.record?.handedOverAt;
  const useName = row.useRoomName || row.actualRoom;
  const equipment = row.status === "HANDED_OVER" ? row.record?.inspection?.equipment : null;
  return <RequestInfoCard title="Thông tin nhận phòng" icon={KeyRound} className="student-booking-card">
    <div className="details-fields">
      <InfoField icon={Building2} label="Phòng được phê duyệt" value={row.originalRoom} />
      {useName !== row.originalRoom && <InfoField icon={Building2} label={receivedAt ? "Phòng thực tế" : "Phòng nhận"} value={useName} />}
      {single && <>
        <InfoField icon={CalendarDays} label="Ngày sử dụng" value={formatDate(slot.startAt)} />
        <InfoField icon={Clock3} label="Khung giờ sử dụng" value={timeRange(slot.startAt, slot.endAt)} />
      </>}
      <InfoField icon={Clock3} label="Thời gian nhận phòng" value={timeRange(row.opensAt, row.deadlineAt)} />
      <InfoField icon={ClipboardCheck} label="Trạng thái nhận phòng" value={receivedAt ? "Đã nhận phòng" : states[row.displayStatus]} />
      {receivedAt && row.status !== "IN_USE" &&
        <InfoField icon={KeyRound} label="Đã nhận lúc" value={formatDateTime(receivedAt)} />}
      {!!equipment?.length && <InfoField icon={ClipboardCheck} label="Thiết bị bàn giao"
        value={equipment.map(item => item.name).join(", ")} />}
    </div>
    {row.slots.length > 1 && <div className="student-card-body student-card-divider">
      <h3>Các phiên sử dụng</h3>
      <ul>{row.slots.map(item => <li key={item.sessionId}>
        {formatDate(item.startAt)} · {timeRange(item.startAt, item.endAt)}{item.roomName !== useName && ` · ${item.roomName}`}
        {item.closedAt ? " · Đã đóng phòng" : item.openedAt ? " · Đã mở phòng" : ""}
      </li>)}</ul>
    </div>}
    {(!receivedAt && ["PENDING","READY"].includes(row.displayStatus) || row.proposedRoomId) &&
      <div className="student-card-body student-card-divider">
        {!receivedAt && ["PENDING","READY"].includes(row.displayStatus) &&
          <p>Đến gặp nhân viên phòng chờ giảng trong thời gian nhận phòng.</p>}
        {row.proposedRoomId && <Notice>Phòng thay thế được đề xuất: {row.proposedRoomName}. Hãy liên hệ nhân viên để phản hồi.</Notice>}
      </div>}
  </RequestInfoCard>;
}

function operatorTimeRange(start, end, includeStartDate = false) {
  const crossesDate = formatDate(start) !== formatDate(end);
  if (!crossesDate) return timeRange(start, end);
  return (includeStartDate ? formatDateTime(start) : formatTime(start)) + " – " + formatDateTime(end);
}

function OperatorUseOverview({ row }) {
  const usedRoom = row.useRoomName || row.actualRoom;
  const slots = row.requestSlots || row.slots;
  const multi = slots.length > 1;
  const first = slots[0];
  return <>
    <RequestInfoCard title="Thông tin lượt sử dụng" icon={Building2}>
      <div className="details-fields">
        <InfoField icon={UserRound} label="Người đăng ký" value={row.studentName} />
        <InfoField icon={UserRound} label="Mã sinh viên" value={row.studentCode} />
        <InfoField icon={UsersRound} label="Đơn vị đại diện" value={formatOrganizationName(row.unitName, row.organizationType)} />
        <InfoField icon={Building2} label="Phòng sử dụng" value={usedRoom} />
        {row.originalRoom !== usedRoom && <InfoField icon={Building2} label="Phòng ban đầu" value={row.originalRoom} />}
        <InfoField icon={UsersRound} label="Số người tham gia" value={row.attendees + " người"} />
        {!multi && first && <>
          <InfoField icon={CalendarDays} label="Ngày sử dụng" value={formatDate(first.startAt)} />
          <InfoField icon={Clock3} label="Giờ sử dụng" value={operatorTimeRange(first.startAt, first.endAt)} />
        </>}
        <InfoField icon={KeyRound} label="Cửa sổ nhận phòng" value={operatorTimeRange(row.opensAt, row.deadlineAt, true)} />
        {row.authorizedName && <InfoField icon={UserRound} label="Người được ủy quyền" value={[row.authorizedName, row.authorizedCode].filter(Boolean).join(" · ")} />}
      </div>
      <div className="student-card-body student-card-divider">
        <h3>Mục đích sử dụng</h3><p>{row.purpose}</p>
        {row.failureReason && <Notice tone="warning">{row.failureReason}</Notice>}
        {multi && <>
          <h3>Các phiên sử dụng</h3>
          <div className="operator-slots">
            {slots.map(slot => <div key={slot.sessionId}>
              <strong><time dateTime={slot.startAt}>{formatDate(slot.startAt)}</time> · {slot.roomName}</strong>
              <p>{operatorTimeRange(slot.startAt, slot.endAt)}</p>
              {slot.openedAt && <p>Mở phòng · {formatDateTime(slot.openedAt)}</p>}
              {slot.closedAt && <p>Đóng phòng · {formatDateTime(slot.closedAt)}</p>}
              {slot.cancelledAt && <p>{slot.initiatedByStudent ? "Sinh viên đã hủy" : "Đã hủy"} · {formatDateTime(slot.cancelledAt)}</p>}
            </div>)}
          </div>
        </>}
      </div>
    </RequestInfoCard>
    {row.record && <RequestInfoCard title="Thông tin bàn giao thiết bị" icon={PackageCheck}>
      <div className="details-fields">
        <InfoField icon={UserRound} label="Người nhận" value={row.record.recipientName} />
        <InfoField icon={Clock3} label="Thời điểm bàn giao" value={formatDateTime(row.record.handedOverAt)} />
        <InfoField icon={UserRound} label="Nhân viên bàn giao" value={row.record.staffName} />
        {row.record.inspection.roomCondition && <InfoField icon={FileText} label="Tình trạng phòng" value={row.record.inspection.roomCondition} />}
      </div>
      <div className="student-card-body student-card-divider">
        {row.record.inspection.notes && <p>{row.record.inspection.notes}</p>}
        <HandoverEquipmentTable devices={row.record.inspection.equipment || []} />
      </div>
    </RequestInfoCard>}
  </>;
}

function HandoverDetail({ user, id, embedded = false, usage = false }) {
  const [params] = useSearchParams();
  const useSession = usage ? params.get("sessionId") : undefined;
  const [cancel, setCancel] = useState(false);
  const { data: row, error, refresh } = useData("/handovers/"+id);
  if (error) return <ErrorBox error={error}/>;
  if (!row) return <Loading/>;
  const events = (row.events || []).filter(event => Object.hasOwn(eventLabels, event.kind));
  return <div className={embedded ? undefined : "operator-detail"}>
    {!embedded && <PageHeading eyebrow={usage ? "Sử dụng phòng" : "Bàn giao phòng"}
      title="Chi tiết lượt sử dụng"
      description={<span className="operator-detail-status"><strong>{row.code}</strong>
        {row.illustrationKey && <span className="illustration-tag">Dữ liệu lịch sử minh họa</span>}
        <StatusBadge status={useLabels[row.useStatus] || states[row.studentCancelled ? "STUDENT_CANCELLED" : row.displayStatus]}
          tone={handoverTone[row.useStatus || row.displayStatus]} /></span>}
      action={<Link to={usage ? "/room-use" : "/handovers"} className="button button-secondary">Về danh sách</Link>}/>}
    {embedded ? <StudentReception row={row} /> : <OperatorUseOverview row={row} />}
    {!usage && user.role === "PDT" && row.scheduleCancellable &&
      <button type="button" className="button button-danger-ghost button-small" onClick={() => setCancel(true)}>Hủy lịch sử dụng</button>}
    {cancel && <CancelSchedule requestId={row.requestId} preferredSession={row.sessionId}
      onClose={() => setCancel(false)} onCancelled={() => { setCancel(false); refresh(); }} />}
    <HandoverActions key={id} user={user} row={row} refresh={refresh}/>
    {row.status === "IN_USE" && <>
      <RoomUsePanel handoverId={id} sessionId={useSession} role={user.role} receivedAt={row.record?.handedOverAt} refreshHandover={refresh} />
      <RoomReturnPanel handoverId={id} role={user.role} />
    </>}
    {!embedded && user.role === "LECTURE_STAFF" && <RequestInfoCard title="Lịch sử bàn giao" icon={ClipboardCheck}><div className="student-card-body">
      <details>
        <summary>Xem thao tác đã ghi nhận</summary>
        {events.length ? <ul>{events.map((event,index)=><li key={index}>
          <strong>{eventLabels[event.kind]}</strong> · {formatDateTime(event.occurredAt)}
          {event.actorName && " · "+event.actorName}<p>{event.details}</p>
        </li>)}</ul> : <p>Chưa có thao tác bàn giao.</p>}
      </details>
    </div></RequestInfoCard>}
  </div>;
}

export function useRequestHandovers(requestId, completed) {
  return useData(requestId ? "/handovers?requestId=" + requestId : null, !completed);
}

export function RequestHandovers({ user, handovers }) {
  const { data, error, refresh } = handovers;
  const { hash } = useLocation();
  const count = data?.length;
  useEffect(() => {
    if (count === undefined || !/^#room-handover(-\d+)?$/.test(hash)) return;
    document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [count, hash]);
  return <section className="request-handovers" id="room-handover" aria-label="Nhận và sử dụng phòng">
    {error ? <ErrorBox error={error} onRetry={() => refresh()} /> : !data ? <Loading /> : !count ?
      <RequestInfoCard title="Thông tin nhận phòng" icon={KeyRound} className="student-booking-card"><Empty title="Chưa có lượt sử dụng được ghi nhận" /></RequestInfoCard> :
      data.map(row => <div className="request-handovers" id={"room-handover-" + row.sessionId} key={row.sessionId}>
        <HandoverDetail user={user} id={row.sessionId} embedded />
      </div>)}
  </section>;
}

export default function HandoverPage({ user, usage = false }) {
  const { id } = useParams();
  return id ? <HandoverDetail key={id} user={user} id={id} usage={usage} /> : <HandoverList user={user} usage={usage} />;
}
