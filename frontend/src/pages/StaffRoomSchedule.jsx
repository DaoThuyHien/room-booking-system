import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Empty, ErrorBox, Loading, PageHeading } from "../components/UI";
import DayField from "../components/DayField";
import { api, formatDate, formatTime, items, localInput } from "../lib/api";
import { useLabels } from "./RoomUsePanel";

const sources = {
  OFFICIAL_TIMETABLE: "Lịch học chính thức",
  TEACHING: "Lịch dạy bổ sung",
  BOOKING: "Lịch mượn phòng",
  ROOM_CHANGE: "Lịch đổi phòng đột xuất",
};

function scheduleStatus(row) {
  if (row.kind !== "BOOKING") return "Đã xếp lịch";
  return useLabels[row.useStatus] || "Đã phê duyệt";
}

export default function StaffRoomSchedule({ role }) {
  const [rooms, setRooms] = useState(null);
  const [roomId, setRoomId] = useState("");
  const [day, setDay] = useState(() => localInput(new Date()).slice(0, 10));
  const [calendar, setCalendar] = useState(null);
  const [error, setError] = useState("");
  const [roomError, setRoomError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api("/rooms", { signal: controller.signal }).then(rows => setRooms(items(rows)))
      .catch(failure => { if (!controller.signal.aborted) setRoomError(failure.message); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setCalendar(null);
    setError("");
    const query = new URLSearchParams({ date: day });
    if (roomId) query.set("roomId", roomId);
    api("/calendar?" + query, { signal: controller.signal })
      .then(rows => { if (!controller.signal.aborted) setCalendar(items(rows)); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [day, roomId]);

  return <>
    <PageHeading title="Tra cứu lịch phòng" />
    <section className="panel create-panel">
      <div className="form-grid two">
        <div>
          <label htmlFor="staff-room">Phòng</label>
          <select id="staff-room" value={roomId} onChange={event => setRoomId(event.target.value)}>
            <option value="">Tất cả phòng</option>
            {rooms?.map(room => <option value={room.id} key={room.id}>{room.name}{room.roomScope === "ACADEMIC_ONLY" ? " · Học thuật" : ""}</option>)}
          </select>
        </div>
        <DayField id="staff-day" label="Ngày xem lịch" value={day} onChange={setDay} required />
      </div>
      <ErrorBox error={roomError} />
      {error ? <ErrorBox error={error} /> : !calendar ? <Loading /> : !calendar.length ?
        <Empty title="Không có lịch phòng trong ngày đã chọn" description="Thử chọn ngày khác hoặc xem tất cả phòng." /> :
        <div className="p2-table-scroll room-schedule-table">
          <table className="requests-table p2-table">
            <thead><tr><th scope="col">Giờ</th><th scope="col">Phòng</th><th scope="col">Loại lịch</th>
              <th scope="col">Thông tin sử dụng</th><th scope="col">Trạng thái</th></tr></thead>
            <tbody>{calendar.map(row => <tr key={row.id}>
              <td><strong>{formatTime(row.startAt)} – {formatTime(row.endAt)}</strong><small>{formatDate(row.startAt)}</small>
                {row.bookingEndAt && Date.parse(row.endAt) > Date.parse(row.bookingEndAt) &&
                  <small>Đã gia hạn · Giờ cũ {formatTime(row.bookingEndAt)}</small>}</td>
              <td><strong>{row.roomName}</strong>
                {row.originalRoomName && <small>{row.useStatus === "AWAITING_HANDOVER" ? "Phòng đang được giữ thay thế" : "Đã đổi từ " + row.originalRoomName}</small>}</td>
              <td>{sources[row.sourceType] || sources[row.kind] || "Lịch sử dụng"}</td>
              <td>{row.bookingId ? <>
                <Link to={role === "PDT" ? `/requests/${row.bookingId}` : `/handovers?requestId=${row.bookingId}`}>
                  {row.bookingCode || row.title}
                </Link>
                {row.purpose && <small>{row.purpose}</small>}
              </> : row.title}</td>
              <td>{scheduleStatus(row)}</td>
            </tr>)}</tbody>
          </table>
        </div>}
    </section>
  </>;
}
