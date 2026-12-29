import React, { useEffect, useCallback, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  UserRound,
  CalendarDays,
  Building2,
  Search,
  ArrowRight,
  ArrowLeft,
  Clock3,
  Info,
  LoaderCircle,
  Send,
} from "lucide-react";
import { api, items, defaultDates, iso, formatDateTime, localInput } from "../lib/api";
import {
  Notice,
  ErrorBox,
  Modal,
  SubmitButton,
  Loading,
  Empty,
} from "../components/UI";
import RepresentativeFields, { representativePayload, representativeReady } from "../components/RepresentativeFields";
import RoomList from "../components/RoomList";
import BookingDatePicker from "../components/BookingDatePicker";
import BookingTimeField from "../components/BookingTimeField";
import { savedWall } from "../lib/bookingTime";
import { modes, firstAllowed, lastAllowed, outsideTimetable, scheduleError, previewSessions, timeBounds, demoSchedule } from "../lib/bookingSchedule";

function scheduleFields(start, end, mode = "SINGLE_DAY") {
  return { mode, first: start.slice(0,10), last: end.slice(0,10), from: start.slice(11), until: end.slice(11) };
}
export default function CreateRequest({ user, notify }) {
  const [params] = useSearchParams(),
    navigate = useNavigate();
  const editId = params.get("edit");
  const reapply = !!editId && params.get("retry") === "1";
  const [requestType, setRequestType] = useState(
    params.get("type") === "room" || editId ? "room" : "certificate",
  );
  const [representative, setRepresentative] = useState({type:"CLASS"});
  const [profile, setProfile] = useState(null), [profileError, setProfileError] = useState("");
  const [profileRetry, setProfileRetry] = useState(0);
  const unitType = representative.type;
  const ready = representativeReady(representative, profile);
  const [schedule, setSchedule] = useState(() => {
    const { startAt, endAt } = defaultDates();
    return scheduleFields(startAt,endAt);
  }),
    [academicWindow, setAcademicWindow] = useState(null),
    [attendees, setAttendees] = useState("30"),
    [purpose, setPurpose] = useState(""),
    [roomId, setRoomId] = useState("");
  const [rooms, setRooms] = useState(null),
    [searchBusy, setSearchBusy] = useState(false),
    [submitBusy, setSubmitBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [searchError, setSearchError] = useState(""),
    [roomWarning, setRoomWarning] = useState("");
  const [reviewRisk, setReviewRisk] = useState(null);
  const [original, setOriginal] = useState(null),
    [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID()),
    [certType, setCertType] = useState("");
  const [now, setNow] = useState(Date.now);
  const [demoLead, setDemoLead] = useState(null);
  const refreshTime = useCallback(() => setNow(Date.now()), []);
  const lookupVersion = useRef(0);
  const { mode, first, last, from, until } = schedule;
  const single = mode === "SINGLE_DAY", consecutive = mode === "CONSECUTIVE_DAYS";
  const startAt = first + "T" + from, endAt = (single ? first : last) + "T" + until;
  const quick = demoLead !== null;
  const problemAt = instant => quick ? demoSchedule(mode, startAt, endAt, instant, demoLead).error
    : scheduleError(mode, startAt, endAt, instant);
  const timeProblem = problemAt(now);
  const preview = quick ? demoSchedule(mode, startAt, endAt, now, demoLead).sessions : previewSessions(mode, startAt, endAt, now);
  const bounds = timeBounds(first, from, last, mode, now);
  useEffect(() => {
    const timer = setInterval(refreshTime, 1000);
    window.addEventListener("focus", refreshTime);
    document.addEventListener("visibilitychange", refreshTime);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refreshTime);
      document.removeEventListener("visibilitychange", refreshTime);
      lookupVersion.current++;
    };
  }, [refreshTime]);
  useEffect(() => {
    if (timeProblem) {
      lookupVersion.current++;
      setRooms(null);
      setRoomId("");
    }
  }, [timeProblem]);
  const shownRooms = timeProblem ? null : rooms;
  const selectedRoom = shownRooms?.find((r) => String(r.id) === String(roomId));
  useEffect(() => {
    lookupVersion.current++;
    setRooms(null);
    setRoomId("");
    setOriginal(null);
    setError("");
    setRoomWarning("");
    setLoading(true);
    setIdempotencyKey(crypto.randomUUID());
    let mounted = true;
    (async () => {
      try {
        const [policy, r] = await Promise.all([
          api("/time-policy").catch(() => null),
          editId ? api(`/requests/${editId}`) : Promise.resolve(null),
        ]);
        if (!mounted) return;
        setAcademicWindow(policy?.academicWindow);
        if (policy?.quickDemo) {
          setDemoLead(policy.minimumAdvanceMinutes);
          if (!r) {
            const start = new Date(Date.now() + (policy.minimumAdvanceMinutes + 3) * 60000);
            const end = new Date(start.getTime() + 45 * 60000);
            if (localInput(start).slice(0, 10) === localInput(end).slice(0, 10)) {
              setSchedule(scheduleFields(localInput(start), localInput(end)));
            }
          }
        }
        if (r) {
          setOriginal(r);
          setRepresentative({type:r.organizationType,clubId:r.clubId,clubLabel:r.clubId ? r.organizationName : "",
            groupName:r.organizationName,signerName:r.approverName,signerEmail:r.approverEmail,signerRole:r.signerRole});
          setSchedule(scheduleFields(savedWall(r.startAt), savedWall(r.endAt), r.bookingMode));
          setAttendees(String(r.attendees));
          setPurpose(r.purpose);
        }
      } catch (e) {
        if (mounted) setError(e.message);
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [editId, reapply]);
  useEffect(() => {
    let current = true;
    setProfile(null);
    setProfileError("");
    if (unitType==="CLASS" && requestType==="room") {
      api("/academic/students/me").then(p=>{if (current) setProfile(p);})
        .catch(e=>{if (current) setProfileError(e.message);});
    }
    return ()=>{current=false;};
  }, [unitType,requestType,user.id,profileRetry]);
  function invalidateRoomLookup() {
    lookupVersion.current++;
    setRooms(null);
    setRoomId("");
    setSearchError("");
    setRoomWarning("");
  }
  function changeSchedule(patch) {
    const next = { ...schedule, ...patch };
    if (patch.mode || patch.first !== undefined) {
      const firstValid = firstAllowed(next.first,next.mode,Date.now());
      if (next.mode === "SINGLE_DAY" || (!quick && (!firstValid || !lastAllowed(next.first,next.last)))) next.last = "";
    }
    if (patch.until === undefined && next.mode !== "CONSECUTIVE_DAYS" && next.from.length === 5 && next.until <= next.from) next.until = "";
    setSchedule(next);
    invalidateRoomLookup();
  }
  function validate() {
    const temporal = problemAt(Date.now());
    if (temporal) return temporal;
    if (!Number.isInteger(Number(attendees)) || Number(attendees) < 1)
      return "Số người tham gia phải là số nguyên dương.";
    return "";
  }
  async function searchRooms(e) {
    e?.preventDefault();
    const problem = validate();
    if (problem) {
      setSearchError(problem);
      return;
    }
    const preferredRoom = roomId || (reapply ? String(original?.roomId || "") : "");
    const version = ++lookupVersion.current;
    setSearchBusy(true);
    setSearchError("");
    setRoomWarning("");
    setRooms(null);
    setRoomId("");
    try {
      const p = new URLSearchParams({
        bookingMode: mode,
        representativeType: unitType,
        recommend: "true",
        startAt: iso(startAt),
        endAt: iso(endAt),
        attendees,
        ...(editId && !reapply ? { revisionOfId: editId } : {}),
      });
      const response = await api(`/rooms?${p}`);
      if (
        version === lookupVersion.current &&
        !problemAt(Date.now())
      ) {
        const availableRooms = items(response).filter(
          (room) => room.available === true,
        );
        setRooms(availableRooms);
        if (availableRooms.some((room) => String(room.id) === preferredRoom)) {
          setRoomId(preferredRoom);
        } else if (preferredRoom && reapply) {
          setRoomWarning("Phòng đăng ký trước đây không còn phù hợp với lịch hoặc điều kiện hiện tại. Vui lòng chọn phòng khác hoặc đổi lịch sử dụng.");
        }
      }
    } catch (e) {
      if (version === lookupVersion.current) {
        setSearchError(e.message);
        setRooms(null);
      }
    } finally {
      setSearchBusy(false);
    }
  }
  async function submit(e) {
    e.preventDefault();
    await submitRequest(false);
  }
  async function submitRequest(acceptReviewRisk) {
    if (submitBusy) return;
    setReviewRisk(null);
    if (editId && !original) return;
    setError("");
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    if (!ready) {
      setError(
        "Vui lòng chọn đơn vị đại diện và người xác nhận có thẩm quyền.",
      );
      return;
    }
    if (!roomId || !selectedRoom?.available) {
      setError("Vui lòng tra cứu và chọn một phòng khả dụng.");
      return;
    }
    setSubmitBusy(true);
    try {
      const data = await api(editId ? `/requests/${editId}${reapply ? "?reapply=true" : ""}` : "/requests", {
        method: editId ? "PATCH" : "POST",
        body: {
          representative: representativePayload(representative),
          roomId: Number(roomId),
          purpose: purpose.trim(),
          bookingMode: mode,
          startAt: iso(startAt),
          endAt: iso(endAt),
          attendees: Number(attendees),
          idempotencyKey,
          acceptReviewRisk,
        },
      });
      notify(
        editId
          ? "Đã gửi yêu cầu điều chỉnh. Yêu cầu sẽ được xác nhận và xét duyệt lại."
          : "Đã gửi yêu cầu. Trang chi tiết sẽ cập nhật trạng thái xác nhận.",
      );
      navigate(`/requests/${data.id}`);
    } catch (e) {
      if (e.details?.code === "PDT_REVIEW_TIME_RISK") setReviewRisk(e.details.safeConfirmationAt);
      else setError(e.message);
    } finally {
      setSubmitBusy(false);
    }
  }
  return (
    <>
      <h1 className="create-heading">
        {editId ? "Điều chỉnh yêu cầu" : "Tạo yêu cầu"}
      </h1>
      {reviewRisk && <Modal title="Nguy cơ không được xét duyệt kịp thời" onClose={() => setReviewRisk(null)}>
        <p>Thời gian sử dụng phòng bạn lựa chọn có nguy cơ không được xét duyệt kịp thời. Bạn vui lòng điều chỉnh đơn đăng ký hoặc chủ động liên hệ người xác nhận để hoàn tất xác nhận trước <strong>{formatDateTime(reviewRisk)}</strong>, nhằm bảo đảm Phòng Đào tạo có đủ thời gian xét duyệt.</p>
        <div className="form-actions">
          <button type="button" className="button button-secondary" onClick={() => setReviewRisk(null)}>Điều chỉnh đơn</button>
          <SubmitButton type="button" busy={submitBusy} onClick={() => submitRequest(true)}>Tiếp tục đăng ký</SubmitButton>
        </div>
      </Modal>}
      <section className="panel create-panel">
        <div className="request-type-row">
          <label htmlFor="request-type">Loại yêu cầu:</label>
          <select
            id="request-type"
            value={requestType}
            onChange={(e) => setRequestType(e.target.value)}
            disabled={!!editId}
          >
            <option value="certificate">Giấy chứng nhận</option>
            <option value="room">Mượn phòng học/hội trường</option>
          </select>
        </div>
        {requestType === "certificate" ? (
          <div className="certificate-form">
            <Notice>
              Sinh viên chọn loại giấy xác nhận phù hợp theo yêu cầu. Đây là
              giao diện minh họa; chỉ chức năng mượn phòng học / hội trường được
              triển khai trong giai đoạn P1.
            </Notice>
            <h3>Loại giấy xác nhận:</h3>
            {[
              "Xác nhận Sinh viên / HV / NCS",
              "Đã nhận học bổng (Điền chi tiết tên học bổng, năm nhận vào ô Lý do bên dưới)",
              "Hoãn nghĩa vụ quân sự",
              "Chưa hoàn thành khóa học",
              "Giấy giới thiệu thực tập",
              "Xác nhận thứ hạng tốt nghiệp",
            ].map((t) => (
              <label className="radio-row" key={t}>
                <input
                  type="radio"
                  name="certificate"
                  checked={certType === t}
                  onChange={() => setCertType(t)}
                />
                {t}
              </label>
            ))}
            <div className="form-grid two">
              <label>
                Số bản tiếng Việt
                <span className="quantity-input">
                  <small>Số lượng</small>
                  <input type="number" defaultValue="1" min="0" />
                </span>
              </label>
              <label>
                Số bản tiếng Anh
                <span className="quantity-input">
                  <small>Số lượng</small>
                  <input type="number" defaultValue="0" min="0" />
                </span>
              </label>
            </div>
            <label>
              Lý do
              <textarea placeholder="Nhập lý do yêu cầu…" rows="3" />
            </label>
            <div className="form-actions">
              <button
                className="button button-primary"
                onClick={() =>
                  notify(
                    "Giấy chứng nhận là giao diện minh họa. Chọn Mượn phòng học / hội trường để gửi yêu cầu mượn phòng.",
                  )
                }
              >
                Gửi yêu cầu minh họa <ArrowRight size={16} />
              </button>
            </div>
          </div>
        ) : loading ? (
          <Loading text="Đang tải dữ liệu đơn vị đại diện…" />
        ) : (
          <form className="booking-form" onSubmit={submit}>
            <Notice>
              {quick ? `Gửi yêu cầu trước giờ sử dụng ít nhất ${demoLead} phút. ` : "Gửi yêu cầu trước giờ sử dụng ít nhất 48 giờ. "}Chọn đơn vị đại diện
              và thời gian sử dụng để kiểm tra phòng khả dụng.
            </Notice>
            {original && (
              <Notice
                title={`Điều chỉnh từ ${original.code || `MP-${original.id}`}`}
                tone="warning"
              >
                Thông tin mới phải được kiểm tra, xác nhận và xét duyệt lại.
                {reapply ? " Khi gửi, hệ thống tạo hồ sơ mới và giữ nguyên hồ sơ cùng các lượt sử dụng trước đó."
                  : " Lịch đã phê duyệt trước đó được giữ nguyên cho đến khi yêu cầu điều chỉnh có kết quả hợp lệ."}
              </Notice>
            )}
            <div className="form-section">
              <div className="section-heading">
                <div>
                  <h3>Thông tin người đăng ký</h3>
                </div>
              </div>
              <div className="student-summary">
                <div className="student-summary-avatar">
                  <UserRound size={25} />
                </div>
                <div>
                  <small>Họ và tên</small>
                  <strong>{user.fullName}</strong>
                </div>
                <div>
                  <small>{profile?.studentCode ? "Mã sinh viên" : "Mã tài khoản"}</small>
                  <strong>{profile?.studentCode || user.userCode}</strong>
                </div>
                <div>
                  <small>Email liên hệ</small>
                  <strong>{user.email}</strong>
                </div>
              </div>
            </div>
            <RepresentativeFields value={representative} change={value=>{
              if (value.type !== unitType) invalidateRoomLookup();
              setRepresentative(value);
              setError("");
            }}
              profile={profile} profileError={profileError} retryProfile={()=>setProfileRetry(n=>n+1)}/>
            {reapply && original?.organizationType === "CLASS" && unitType === "CLASS" && profile &&
              (profile.classCode !== original.organizationName || profile.advisorEmail !== original.approverEmail) &&
              <Notice tone="warning">
                Đơn trước dùng lớp {original.organizationName}, người xác nhận {original.approverName}. Đơn mới sẽ dùng thông tin học vụ hiện tại ở trên.
              </Notice>}
            <div className="form-section">
              <div className="section-heading">
                <div>
                  <h3>Thời gian & nhu cầu sử dụng</h3>
                </div>
              </div>
              <label htmlFor="purpose">
                Mục đích sử dụng <span className="required">*</span>
                <textarea
                  id="purpose"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="Ví dụ: Tổ chức buổi sinh hoạt chuyên đề cho câu lạc bộ…"
                  rows="3"
                  minLength="10"
                  maxLength="2000"
                  required
                />
              </label>
              <label htmlFor="booking-mode">Hình thức mượn phòng <span className="required">*</span>
                <select id="booking-mode" value={mode} required disabled={submitBusy}
                  onChange={e => changeSchedule({mode:e.target.value})}>
                  {Object.entries(modes).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
              <div className="form-grid two">
                {quick ? <>
                  <label>{single ? "Ngày sử dụng" : "Ngày bắt đầu"}<input type="date" required value={first}
                    onChange={event => changeSchedule({ first: event.target.value })} /></label>
                  {!single && <label>Ngày kết thúc<input type="date" required value={last}
                    onChange={event => changeSchedule({ last: event.target.value })} /></label>}
                </> : <>
                <BookingDatePicker id="first-day" label={single ? "Ngày sử dụng" : "Ngày bắt đầu"}
                  value={first} onChange={first => changeSchedule({first})}
                  allowed={day => firstAllowed(day,mode,Date.now())} disabled={submitBusy}/>
                {!single && <BookingDatePicker id="last-day" label="Ngày kết thúc"
                  value={last} anchor={first} onChange={last => changeSchedule({last})}
                  allowed={day => firstAllowed(first,mode,Date.now()) && lastAllowed(first,day)}
                  disabled={submitBusy || !firstAllowed(first,mode,now)}/>}
                </>}
              </div>
              <div className="form-grid three">
                {quick ? <>
                  <label>Giờ bắt đầu<input type="time" required value={from}
                    onChange={event => changeSchedule({ from: event.target.value })} /></label>
                  <label>Giờ kết thúc<input type="time" required value={until}
                    onChange={event => changeSchedule({ until: event.target.value })} /></label>
                </> : <>
                <BookingTimeField id="startAt" label={single ? "Giờ bắt đầu" : consecutive ? "Giờ bắt đầu ngày đầu tiên" : "Giờ bắt đầu mỗi ngày"}
                  bounds={bounds.start} value={from} onChange={from => changeSchedule({from})} disabled={submitBusy}/>
                <BookingTimeField id="endAt" label={single ? "Giờ kết thúc" : consecutive ? "Giờ kết thúc ngày cuối cùng" : "Giờ kết thúc mỗi ngày"}
                  bounds={bounds.end} value={until} onChange={until => changeSchedule({until})} disabled={submitBusy}/>
                </>}
                <label htmlFor="attendees">
                  Số người tham gia <span className="required">*</span>
                  <div className="input-unit">
                    <input
                      id="attendees"
                      type="number"
                      min="1"
                      max="5000"
                      value={attendees}
                      onChange={(e) => {
                        setAttendees(e.target.value);
                        invalidateRoomLookup();
                      }}
                      required
                    />
                    <span>người</span>
                  </div>
                </label>
              </div>
              <section className="schedule-preview" aria-label="Lịch sử dụng dự kiến">
                <h4>Lịch sử dụng dự kiến</h4>
                <p>{modes[mode]}{preview.length > 0 && ` · ${preview.length} ngày sử dụng`}</p>
                {timeProblem ? <small>{timeProblem}</small> : <ul>
                  {preview.map(s => <li key={s.day}>{s.day.split("-").reverse().join("/")} · {s.from}–{s.until}</li>)}
                </ul>}
              </section>
              <div className="rules-inline">
                <span>
                  <Clock3 size={15} /> {quick ? `Đăng ký trước ít nhất ${demoLead} phút` : "Đăng ký trước ít nhất 48 giờ"}
                </span>
                <span>
                  <CalendarDays size={15} /> {quick ? "Thao tác kiểm thử 24/7" : "07:00–19:00 · Thứ Hai–Thứ Bảy"}
                </span>
              </div>
            </div>
            <div className="form-section">
              <div className="section-heading">
                <div>
                  <h3>Lựa chọn phòng</h3>
                  <p>
                    Vui lòng lựa chọn phòng phù hợp với nhu cầu sử dụng. Phòng chỉ được đặt chính thức sau khi yêu cầu được Phòng Đào tạo phê duyệt và lịch phòng được kiểm tra lại thành công.
                  </p>
                </div>
                <button
                  type="button"
                  className="button button-secondary button-small"
                  disabled={searchBusy || !!timeProblem}
                  onClick={searchRooms}
                >
                  {searchBusy ? (
                    <LoaderCircle size={16} className="spin" />
                  ) : (
                    <Search size={16} />
                  )}
                  Kiểm tra phòng khả dụng
                </button>
              </div>
              {reapply && original && <p className="previous-room">Phòng đã đăng ký: <strong>{original.roomName}</strong>.
                {timeProblem ? " Chọn lại thời gian rồi kiểm tra phòng khả dụng." :
                  " Kiểm tra phòng khả dụng để xác nhận lựa chọn hiện tại."}</p>}
              {roomWarning && <Notice tone="warning">{roomWarning}</Notice>}
              {outsideTimetable(preview, academicWindow) && (
                <Notice icon={<Info size={18} />}>
                  Thời khóa biểu cho thời gian này chưa được cập nhật. Danh sách phòng khả dụng được xác định dựa trên dữ liệu hiện có.
                </Notice>
              )}
              <ErrorBox error={searchError} />
              {shownRooms === null ? (
                <div className="room-search-placeholder">
                  <div>
                    <Building2 size={27} />
                  </div>
                  <strong>Tìm không gian phù hợp cho bạn</strong>
                  <p>
                    Nhập thời gian, số người và nhấn “Kiểm tra phòng khả dụng”.
                  </p>
                </div>
              ) : shownRooms.length ? (
                <RoomList rooms={shownRooms} selected={selectedRoom} onSelect={setRoomId} />
              ) : (
                <Empty
                  title="Không có phòng phù hợp với yêu cầu của bạn."
                  description="Vui lòng điều chỉnh thời gian hoặc số người tham gia."
                />
              )}
            </div>
            <div className="submission-note">
              <Info size={19} />
              <p>
                Sau khi gửi, yêu cầu sẽ được chuyển đến{" "}
                {unitType === "CLASS" ? "GVCN" : unitType === "CLUB" ? "chủ nhiệm CLB" : "giảng viên phụ trách"} để xác nhận,
                sau đó Phòng Đào tạo sẽ xét duyệt.
              </p>
            </div>
            <ErrorBox error={error} />
            <div className="form-actions">
              <Link className="button button-ghost" to="/requests">
                <ArrowLeft size={17} />
                Quay lại
              </Link>
              <SubmitButton
                type="submit"
                busy={submitBusy}
                disabled={
                  !!timeProblem || !selectedRoom || !ready || !purpose.trim()
                }
              >
                <Send size={16} />
                {editId ? "Gửi yêu cầu điều chỉnh" : "Gửi yêu cầu đăng ký"}
              </SubmitButton>
            </div>
          </form>
        )}
      </section>
    </>
  );
}
