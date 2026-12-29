import React, { useEffect, useState } from "react";
import { Building2, Check, ChevronDown, CircleHelp, TriangleAlert } from "lucide-react";
import { api } from "../lib/api";
import { equipmentStatuses } from "../lib/roomEquipment";
import "./RoomList.css";

function searchText(value) {
  return value.toLocaleLowerCase("vi").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d").trim();
}

export default function RoomList({ rooms, selected, onSelect }) {
  const [search, setSearch] = useState("");
  const [equipment, setEquipment] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    api("/room-equipment/summaries", { signal: controller.signal })
      .then(rows => setEquipment(new Map(rows.map(row => [row.roomId, row]))))
      .catch(() => {});
    return () => controller.abort();
  }, []);
  const query = searchText(search);
  const matches = rooms.filter((room) =>
    searchText(`${room.name} ${room.building ? "Tòa " + room.building : ""}`).includes(query),
  );

  return (
    <div className="room-picker">
      <div className="room-results-heading">
        <strong>{rooms.length} phòng phù hợp</strong>
        <input type="search" aria-label="Tìm phòng theo mã hoặc tòa nhà"
          placeholder="Tìm theo mã phòng hoặc tòa nhà" value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
      </div>
      <div className="room-picker-list" role="radiogroup" aria-label="Danh sách phòng">
        {matches.map((room) => (
          <div key={room.id} className={`room-picker-card ${selected?.id === room.id ? "is-selected" : ""}`}>
            <label className="room-picker-row">
              <Building2 size={20} aria-hidden="true" />
              <span className="room-picker-details">
                <strong>{room.name}{room.recommended && <span className="room-recommendation">Đề xuất</span>}</strong>
                <span>{room.building ? `Tòa ${room.building.replace(/^Tòa\s+/i, "")}` : "Chưa cập nhật tòa nhà"}
                  {room.floorNo != null && ` · Tầng ${room.floorNo}`} · {room.capacity} người</span>
              </span>
              <span className="room-state">Khả dụng</span>
              <input type="radio" name="booking-room" aria-label={room.name}
                checked={selected?.id === room.id}
                onChange={() => onSelect(String(room.id))} />
            </label>
            <EquipmentSummary data={equipment?.get(room.id)} />
          </div>
        ))}
        {!matches.length && <p>Không tìm thấy phòng khớp với từ khóa.</p>}
      </div>
      <div className="room-picker-summary">
        <span aria-live="polite">{selected
          ? <><Check size={16} aria-hidden="true" /> Đã chọn phòng {selected.name} · {selected.capacity} người</>
          : "Chưa chọn phòng"}</span>
      </div>
    </div>
  );
}


function EquipmentSummary({ data }) {
  const status = data?.status ?? "UNVERIFIED";
  const Icon = status === "FULL" ? Check : status === "UNVERIFIED" ? CircleHelp : TriangleAlert;
  const names = data?.items?.map(item => item.code === "MIC" ? "mic" : item.name.toLocaleLowerCase("vi")) || [];
  const text = status === "FULL" ? "Đầy đủ trang thiết bị" : equipmentStatuses[status];
  const label = <><Icon className={status === "FULL" ? "equipment-complete-icon" : undefined} size={17} aria-hidden="true" /> {text}</>;
  if (!names.length) return <p className="room-equipment-summary">{label}</p>;
  return <details className="room-equipment-summary">
    <summary>{label}<ChevronDown className="room-equipment-arrow" size={15} aria-hidden="true" /></summary>
    <p><strong>Bao gồm:</strong> {names[0][0].toLocaleUpperCase("vi") + names.join(", ").slice(1)}.</p>
  </details>;
}
