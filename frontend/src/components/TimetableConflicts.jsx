import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CalendarDays,
  Search,
  RotateCw,
  ArrowRight,
  LoaderCircle,
} from "lucide-react";
import { api, items, iso, localInput, formatDateTime } from "../lib/api";
import { ErrorBox, Loading, Notice, Modal, SubmitButton } from "./UI";

/** EX14 changes a teaching occurrence, preserving every approved booking. */
export default function TimetableConflicts() {
  const [conflicts, setConflicts] = useState([]);
  const [roomNames, setRoomNames] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [selected, setSelected] = useState(null);
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [reason, setReason] = useState("");
  const [rooms, setRooms] = useState(null);
  const [roomId, setRoomId] = useState("");
  const [searching, setSearching] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const [rows, allRooms] = await Promise.all([
        api("/timetable-conflicts"),
        api("/rooms"),
      ]);
      setConflicts(items(rows));
      setRoomNames(
        Object.fromEntries(items(allRooms).map((room) => [room.id, room.name])),
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, []);
  const pending = conflicts.filter(
    (conflict) => conflict.status === "PENDING_RESOLUTION",
  );

  function open(conflict) {
    setSelected(conflict);
    setStartAt(localInput(conflict.startAt));
    setEndAt(localInput(conflict.endAt));
    setRoomId("");
    setRooms(null);
    setReason("");
    setModalError("");
    setSuccess("");
  }
  function changeTime(setter, value) {
    setter(value);
    setRoomId("");
    setRooms(null);
    setModalError("");
  }
  function validateSlot() {
    if (!startAt || !endAt) return "Vui lòng nhập đầy đủ thời gian thay thế.";
    const start = new Date(iso(startAt)),
      end = new Date(iso(endAt));
    if (
      !Number.isFinite(start.getTime()) ||
      !Number.isFinite(end.getTime()) ||
      end <= start
    ) {
      return "Thời gian kết thúc phải sau thời gian bắt đầu.";
    }
    if (start <= new Date()) return "Thời gian thay thế phải thuộc tương lai.";
    if (
      startAt.slice(0, 10) !== endAt.slice(0, 10) ||
      startAt.slice(11) < "07:00" ||
      endAt.slice(11) > "19:00" ||
      new Date(`${startAt.slice(0, 10)}T00:00:00Z`).getUTCDay() === 0
    )
      return "Chọn cùng ngày, trong khoảng 07:00–19:00, thứ Hai đến thứ Bảy.";
    return "";
  }
  async function search() {
    const problem = validateSlot();
    if (problem) {
      setModalError(problem);
      return;
    }
    setSearching(true);
    setModalError("");
    setRoomId("");
    try {
      const query = new URLSearchParams({
        startAt: iso(startAt),
        endAt: iso(endAt),
        attendees: "1",
      });
      setRooms(items(await api(`/rooms?${query}`)));
    } catch (e) {
      setModalError(e.message);
    } finally {
      setSearching(false);
    }
  }
  async function resolve(e) {
    e.preventDefault();
    const problem = validateSlot();
    if (problem) {
      setModalError(problem);
      return;
    }
    if (
      !roomId ||
      !rooms?.some(
        (room) => String(room.id) === String(roomId) && room.available,
      )
    ) {
      setModalError(
        "Vui lòng tra cứu và chọn phòng khả dụng cho lịch học thay thế.",
      );
      return;
    }
    if (!reason.trim()) {
      setModalError("Vui lòng ghi rõ phương án và lý do xử lý.");
      return;
    }
    setSubmitting(true);
    setModalError("");
    try {
      await api(`/timetable-conflicts/${selected.id}/resolve`, {
        method: "POST",
        body: {
          roomId: Number(roomId),
          startAt: iso(startAt),
          endAt: iso(endAt),
          reason: reason.trim(),
        },
      });
      setSelected(null);
      setSuccess(
        "Đã bố trí lịch học thay thế và ghi nhận kết quả xử lý. Lịch mượn đã phê duyệt được giữ nguyên.",
      );
      await load();
    } catch (e) {
      setModalError(e.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="panel timetable-panel">
      <div className="panel-heading">
        <div>
          <h2>
            <AlertTriangle size={19} />
            Xung đột thời khóa biểu
          </h2>
          <p>
            Phối hợp xử lý lịch học thay đổi sau khi đã chốt lịch mượn phòng
          </p>
        </div>
        <button
          className="icon-button bordered"
          onClick={load}
          disabled={loading}
          aria-label="Làm mới xung đột thời khóa biểu"
        >
          <RotateCw size={16} className={loading ? "spin" : ""} />
        </button>
      </div>
      <div className="timetable-content">
        {success && (
          <Notice tone="success" icon={<CheckCircle2 size={19} />}>
            {success}
          </Notice>
        )}
        <ErrorBox error={error} onRetry={load} />
        {loading ? (
          <Loading text="Đang tải xung đột thời khóa biểu…" />
        ) : pending.length ? (
          <div className="timetable-conflicts">
            {pending.map((conflict) => (
              <article className="timetable-conflict" key={conflict.id}>
                <div className="timetable-conflict-icon">
                  <CalendarDays size={21} />
                </div>
                <div className="timetable-conflict-main">
                  <div className="timetable-conflict-title">
                    <strong>
                      {conflict.title || `Lịch học điều chỉnh #${conflict.id}`}
                    </strong>
                    <span className="badge badge-amber">
                      <span />
                      Chờ phối hợp xử lý
                    </span>
                  </div>
                  <p>
                    <Building2 size={13} />
                    {conflict.roomName ||
                      roomNames[conflict.roomId] ||
                      `Phòng #${conflict.roomId}`}
                    <span>·</span>
                    {formatDateTime(conflict.startAt)} –{" "}
                    {formatDateTime(conflict.endAt)}
                  </p>
                  {conflict.reason && (
                    <div className="timetable-conflict-reason">
                      {conflict.reason}
                    </div>
                  )}
                  <button className="text-link" onClick={() => open(conflict)}>
                    Bố trí lịch học thay thế <ArrowRight size={14} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          !error && (
            <div className="timetable-clear">
              <CheckCircle2 size={20} />
              <div>
                <strong>Không có xung đột đang chờ xử lý.</strong>
              </div>
            </div>
          )
        )}
      </div>
      {selected && (
        <Modal
          title="Bố trí lịch học thay thế"
          wide
          onClose={() => !submitting && setSelected(null)}
        >
          <form onSubmit={resolve} className="timetable-form">
            <Notice title={selected.title || `Lịch học #${selected.id}`}>
              Chỉ bố trí lại buổi học đang xung đột. Lịch mượn đã phê duyệt được giữ nguyên.
            </Notice>
            <div className="form-grid two">
              <label htmlFor="replacement-start">
                Thời gian bắt đầu <span className="required">*</span>
                <input
                  id="replacement-start"
                  type="datetime-local"
                  value={startAt}
                  onChange={(e) => changeTime(setStartAt, e.target.value)}
                  required
                />
              </label>
              <label htmlFor="replacement-end">
                Thời gian kết thúc <span className="required">*</span>
                <input
                  id="replacement-end"
                  type="datetime-local"
                  value={endAt}
                  onChange={(e) => changeTime(setEndAt, e.target.value)}
                  required
                />
              </label>
            </div>
            <div className="timetable-search-row">
              <button
                type="button"
                className="button button-secondary button-small"
                disabled={searching || submitting}
                onClick={search}
              >
                {searching ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <Search size={15} />
                )}
                Kiểm tra phòng thay thế
              </button>
              <span>07:00–19:00 · Thứ Hai–Thứ Bảy · Đệm 15 phút</span>
            </div>
            {rooms && (
              <label htmlFor="replacement-room">
                Phòng cho lớp học phần <span className="required">*</span>
                <select
                  id="replacement-room"
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value)}
                  required
                >
                  <option value="">Chọn phòng khả dụng</option>
                  {rooms.map((room) => (
                    <option
                      key={room.id}
                      value={room.id}
                      disabled={!room.available}
                    >
                      {room.name} —{" "}
                      {room.available
                        ? `${room.capacity} chỗ`
                        : room.reason || "Không khả dụng"}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {rooms && !rooms.some((room) => room.available) && (
              <Notice tone="warning">
                Chưa có phòng phù hợp. Hãy thử khung giờ khác; xung đột được giữ
                ở trạng thái chờ xử lý.
              </Notice>
            )}
            <label htmlFor="replacement-reason">
              Phương án và lý do xử lý <span className="required">*</span>
              <textarea
                id="replacement-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength="2000"
                rows="3"
                required
                placeholder="Ghi rõ phương án đã phối hợp với giảng viên và các bên liên quan…"
              />
            </label>
            <ErrorBox error={modalError} />
            <div className="modal-actions">
              <button
                type="button"
                className="button button-secondary"
                disabled={submitting}
                onClick={() => setSelected(null)}
              >
                Quay lại
              </button>
              <SubmitButton
                type="submit"
                busy={submitting}
                disabled={!roomId || searching}
              >
                Xác nhận bố trí lịch học
              </SubmitButton>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
