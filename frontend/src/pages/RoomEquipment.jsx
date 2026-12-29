import OperatorRoomLock from "../components/OperatorRoomLock";
import React, { useEffect, useState } from "react";
import { Building2, CircleCheck, CircleHelp, TriangleAlert } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { api, formatDateTime } from "../lib/api";
import { equipmentStatuses } from "../lib/roomEquipment";
import { Empty, ErrorBox, Loading, PageHeading, SubmitButton } from "../components/UI";
import "./RoomEquipment.css";

const scopes = { STANDARD: "Phòng thông thường", ACADEMIC_ONLY: "Địa điểm học thuật" };
const attention = room => room.status === "CHECK" || room.status === "MISSING";
const pageSize = 12;
const pendingInspection = room => !room.inspectedAt;

export default function RoomEquipment({ role }) {
  const [params, setParams] = useSearchParams();
  const staff = role === "LECTURE_STAFF";
  const [rooms, setRooms] = useState(null);
  const [detail, setDetail] = useState(null);
  const [building, setBuilding] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState("");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const room = params.get("room") || "";
  const source = staff && (params.has("incident") ? { incidentId: Number(params.get("incident")) } :
    params.has("return") ? { returnSessionId: Number(params.get("return")) } : null);
  useEffect(() => {
    const controller = new AbortController();
    api("/room-equipment", { signal: controller.signal }).then(setRooms)
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [version]);
  useEffect(() => {
    if (!room) return;
    const controller = new AbortController();
    api("/room-equipment/" + encodeURIComponent(room), { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setDetail({ room, ...data }); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [room, version]);
  const buildings = Array.from(new Set(rooms?.map(item => item.building).filter(Boolean)));
  const matches = rooms?.filter(item =>
    (!building || item.building === building) && (!scope || item.roomScope === scope) &&
    (!status || (status === "UNINSPECTED" ? pendingInspection(item) : status === "ATTENTION" ? attention(item) : item.status === status)) &&
    item.name.toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi")),
  ) || [];
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const currentPage = Math.min(page, pages);
  const visible = matches.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const selected = rooms?.find(item => String(item.id) === room);
  function choose(value) {
    setError("");
    setDetail(null);
    setParams(value ? { room: value } : {});
  }
  function changeFilter(setFilter, value) {
    setFilter(value);
    setPage(1);
    choose("");
  }
  function refresh() { setVersion(value => value + 1); }
  return <>
    <PageHeading title={staff ? "Kiểm kê thiết bị" : "Quản lý thiết bị phòng"} />
    {rooms && <div className="equipment-metrics" aria-label="Thống kê thiết bị">
      {[
        ["", "Tổng số phòng", rooms.length, Building2],
        ["FULL", "Đầy đủ thiết bị", rooms.filter(item => item.status === "FULL").length, CircleCheck],
        ["ATTENTION", "Cần xử lý", rooms.filter(attention).length, TriangleAlert],
        ["UNINSPECTED", "Chưa kiểm kê", rooms.filter(pendingInspection).length, CircleHelp],
      ].map(([value, label, count, Icon]) =>
        <button type="button" key={label} className="panel equipment-metric" aria-pressed={status === value}
          onClick={() => changeFilter(setStatus,value)}>
          <Icon size={20} aria-hidden="true" /><span>{label}<strong>{count}</strong></span>
        </button>)}
    </div>}
    <section className="panel equipment-panel equipment-directory">
      <div className="equipment-filters">
        <label>Tìm mã phòng<input type="search" value={search} placeholder="Ví dụ 201-A"
          onChange={event => changeFilter(setSearch,event.target.value)} /></label>
        <label>Tòa nhà<select id="equipment-building" aria-label="Tòa nhà" value={building} onChange={event => changeFilter(setBuilding,event.target.value)}>
          <option value="">Tất cả tòa</option>
          {buildings.map(item => <option key={item}>{item}</option>)}
        </select></label>
        <label>Tình trạng<select id="equipment-status" aria-label="Tình trạng" value={status} onChange={event => changeFilter(setStatus,event.target.value)}>
          <option value="">Tất cả tình trạng</option>
          <option value="ATTENTION">Cần xử lý</option>
          <option value="UNINSPECTED">Chưa kiểm kê</option>
          {Object.entries(equipmentStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Phạm vi phòng<select value={scope} onChange={event => changeFilter(setScope,event.target.value)}>
          <option value="">Tất cả địa điểm</option>
          {Object.entries(scopes).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Phòng<select id="equipment-room" aria-label="Phòng" value={room} onChange={event => choose(event.target.value)}>
          <option value="">Chọn phòng</option>
          {matches?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          {selected && !matches?.includes(selected) && <option value={room}>{selected.name}</option>}
        </select></label>
      </div>
      <ErrorBox error={error} onRetry={() => { setError(""); refresh(); }} />
      {!error && !rooms && <Loading />}
      {room && <button className="button button-secondary button-small equipment-back" type="button"
        onClick={() => choose("")}>Về danh sách phòng</button>}
      {!error && rooms && !room && <div className="p2-table-scroll">
        <table className="requests-table">
          <thead><tr><th scope="col">Phòng</th><th scope="col">Tòa nhà</th><th scope="col">Tình trạng</th>
            {["Tốt","Hỏng","Thiếu","Bảo trì"].map(label => <th key={label} scope="col">{label}</th>)}
            <th scope="col">Kiểm kê gần nhất</th></tr></thead>
          <tbody>{visible.map(item => <tr key={item.id}>
            <td><button type="button" className="text-button" onClick={() => choose(String(item.id))}>{item.name}</button>
              <small className="equipment-room-scope">{scopes[item.roomScope]}</small></td>
            <td>{item.building || "—"}</td><td><span className="equipment-status">
              {item.status === "FULL" && <CircleCheck className="equipment-complete-icon" size={17} aria-hidden="true" />}
              {equipmentStatuses[item.status]}</span></td>
            {["goodCount","damagedCount","missingCount","maintenanceCount"].map(key =>
              <td key={key}>{item[key] ?? "—"}</td>)}
            <td>{item.inspectedAt ? formatDateTime(item.inspectedAt) : "Chưa kiểm kê"}</td>
          </tr>)}</tbody>
        </table>
        {!matches.length && <Empty title="Không tìm thấy phòng phù hợp" description="Thử đổi mã phòng hoặc bộ lọc thiết bị." />}
      </div>}
      {!room && matches.length > 0 && <nav className="equipment-pages" aria-label="Phân trang phòng">
        <span>{matches.length} địa điểm · Trang {currentPage}/{pages}</span>
        <button type="button" className="button button-secondary button-small" disabled={currentPage===1} onClick={() => setPage(currentPage-1)}>Trang trước</button>
        <button type="button" className="button button-secondary button-small" disabled={currentPage===pages} onClick={() => setPage(currentPage+1)}>Trang sau</button>
      </nav>}
    </section>
    {!error && room && (detail?.room !== room ? <Loading /> : <EquipmentDetail key={room}
      room={selected} detail={detail} staff={staff} source={source} refresh={refresh} />)}
  </>;
}

function displayCount(item, key) {
  if (item?.[key] != null) return item[key];
  if (item?.illustrativeCount == null || key === "actualCount") return "—";
  return key === "goodCount" ? item.illustrativeCount : 0;
}

function EquipmentDetail({ room, detail, staff, source, refresh }) {
  const [editing, setEditing] = useState(null);
  const items = new Map(detail.items.map(item => [item.code, item]));
  const visible = staff ? detail.types.filter(type => items.has(type.code)) : detail.types;
  const issues = detail.items.filter(item => item.missingCount || item.damagedCount || item.maintenanceCount);
  return <>
    {!staff && <OperatorRoomLock roomId={detail.room} onChange={refresh} />}
    <section className="panel equipment-panel equipment-directory">
      <h2>{room?.name} · {equipmentStatuses[room?.status]}</h2>
      {source && <p>{source.incidentId ? "Kiểm kê sau xử lý sự cố" : "Kiểm kê sau kiểm tra trả phòng"}</p>}
      {issues.length > 0 && <div className="equipment-issues">
        <h3>Thiết bị cần xử lý</h3>
        <ul>{issues.map(item => <li key={item.code}>{item.name} · {
          [["Thiếu",item.missingCount],["Hỏng",item.damagedCount],["Bảo trì",item.maintenanceCount]]
            .filter(([,count]) => count>0).map(([label,count]) => label+" "+count).join(" · ")
        }</li>)}</ul>
      </div>}
      {!visible.length && <Empty title="Chưa có danh mục thiết bị cho phòng này" description="Danh mục sẽ hiển thị khi thiết bị của phòng được cập nhật." />}
      {!!visible.length && <div className="p2-table-scroll"><table className="requests-table equipment-table">
        <thead><tr>{["Thiết bị", "Danh mục", "Thực tế", "Tốt", "Hỏng", "Bảo trì", "Thiếu", "Kiểm kê", "Ghi chú", "Thao tác"].map(label =>
          <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{visible.map(type => {
          const item = items.get(type.code);
          return <tr key={type.code}>
            <th scope="row">{type.name}<small>{type.unit}</small></th>
            {["standardCount","actualCount","goodCount","damagedCount","maintenanceCount","missingCount"].map(key =>
              <td key={key}>{displayCount(item, key)}</td>)}
            <td>{item?.inspectedAt ? <>{formatDateTime(item.inspectedAt)}<small>{item.inspectedBy}</small></> :
              "Chưa kiểm kê"}{item?.countSource === "MANAGEMENT" &&
              <small>Cập nhật quản lý · {formatDateTime(item.managedAt)}</small>}</td>
            <td>{item?.note || "—"}</td>
            <td><div className="equipment-actions">
              <button className="text-button" type="button" onClick={() => setEditing({ code: type.code, mode: staff ? "inventory" : "catalog" })}>
                {staff ? "Cập nhật" : item ? "Sửa danh mục" : "Thêm vào danh mục"}
              </button>
              {!staff && item && <button className="text-button" type="button"
                onClick={() => setEditing({ code: type.code, mode: "management" })}>Chỉnh sửa thiết bị</button>}
            </div></td>
          </tr>;
        })}</tbody>
      </table></div>}
      {editing && <EquipmentForm key={editing.code + editing.mode} room={detail.room} mode={editing.mode} source={source} item={items.get(editing.code)}
        type={visible.find(type => type.code === editing.code)}
        close={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} refresh={refresh} />}
    </section>
    {!!detail.history.length && <section className="panel equipment-panel equipment-directory">
      <h2>Lịch sử kiểm kê và danh mục</h2>
      <ul>{detail.history.map(record => {
        const value = JSON.parse(record.snapshot);
        return <li key={record.id}>
          <strong>{record.name}</strong> · {({ CATALOG: "Danh mục", INVENTORY: "Kiểm kê thực tế", MANAGEMENT: "Cập nhật quản lý" })[record.eventKind]} · {record.actor} · {formatDateTime(record.recordedAt)}
          <small>Danh mục {value.standardCount}{value.actualCount != null &&
            ` · Thực tế ${value.actualCount} · Tốt ${value.goodCount} · Hỏng ${value.damagedCount} · Bảo trì ${value.maintenanceCount} · Thiếu ${value.missingCount}`}
            {value.note && " · " + value.note}
            {record.incidentId && " · Sau xử lý sự cố"}
            {record.returnSessionId && " · Sau kiểm tra trả phòng"}</small>
        </li>;
      })}</ul>
    </section>}
  </>;
}

function EquipmentForm({ room, mode, source, item, type, close, onSaved, refresh }) {
  const staff = mode === "inventory";
  const managing = mode === "management";
  const labels = staff ? { actualCount: "Thực tế", goodCount: "Tốt", damagedCount: "Hỏng", maintenanceCount: "Bảo trì" }
    : managing ? { goodCount: "Tốt", damagedCount: "Hỏng", missingCount: "Thiếu", maintenanceCount: "Bảo trì" }
      : { standardCount: "Số lượng danh mục" };
  const [values, setValues] = useState(() => Object.fromEntries(
    Object.keys(labels).map(key => [key, item?.[key] ?? (managing ? (key === "goodCount" ? item.illustrativeCount ?? 0 : key === "missingCount" && item.illustrativeCount == null ? item.standardCount : 0) : "")]),
  ));
  const [note, setNote] = useState(item?.note ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision] = useState(item?.revision || 0);
  const stale = revision !== (item?.revision || 0);
  const missing = staff && values.actualCount !== "" ? Math.max(0, item.standardCount - values.actualCount) : null;
  async function save(event) {
    event.preventDefault();
    if (busy || stale) return;
    setError(""); setBusy(true);
    const counts = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Number(value)]));
    try {
      await api(`/room-equipment/${room}/${mode}/${type.code}`, {
        method: "PUT", body: { ...counts, ...(staff ? { note, ...source } : {}), revision },
      });
      onSaved();
    } catch (failure) {
      setError(failure.message);
      refresh();
    } finally { setBusy(false); }
  }
  return <form className="equipment-form" onSubmit={save}>
    <h3>{staff ? "Kiểm kê" : managing ? "Chỉnh sửa thiết bị" : "Danh mục"} · {type.name} ({type.unit})</h3>
    <div className="form-grid two">{Object.entries(labels).map(([key, label]) => <label key={key}>{label}
      <input type="number" required min="0" max="999" value={values[key]} disabled={busy || stale}
        onChange={event => setValues({ ...values, [key]: event.target.value })} />
    </label>)}</div>
    {staff && <>
      <p>Số lượng danh mục {item.standardCount} · Thiếu {missing ?? "—"}</p>
      <label>Ghi chú<textarea maxLength={1000} rows={2} value={note} disabled={busy || stale}
        onChange={event => setNote(event.target.value)} /></label>
    </>}
    {managing && <p>Số lượng chuẩn: {item.standardCount}. Thay đổi được lưu vào lịch sử quản lý.</p>}
    <ErrorBox error={stale ? "Dữ liệu đã thay đổi. Hãy đóng và mở lại biểu mẫu." : error} />
    <div className="p2-actions">
      <button type="button" className="button button-secondary" onClick={close} disabled={busy}>Đóng</button>
      <SubmitButton type="submit" busy={busy} disabled={stale}>{staff ? "Lưu kiểm kê" : managing ? "Lưu cập nhật quản lý" : "Lưu danh mục"}</SubmitButton>
    </div>
  </form>;
}
