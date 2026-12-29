import ReviewSla from "../components/ReviewSla";
import StudentOutcomeNotice from "./StudentOutcomeNotice";
import { formatOrganizationName } from "../lib/clubName";
import { studentOutcomes } from "../lib/studentOutcome";
import CancelSchedule from "../components/CancelSchedule";
import { RequestHandovers, useRequestHandovers } from "./HandoverPage";
import "./RequestDetail.css";
import { InfoField, RequestInfoCard } from "../components/RequestInfoCard";
import { useLabels } from "./RoomUsePanel";
import StudentProgress from "./StudentProgress";
import { modes } from "../lib/bookingSchedule";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  UsersRound,
  UserRound,
  Mail,
  FileText,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  Pencil,
  Ban,
  RotateCw,
  ChevronRight,
  Info,
  ExternalLink,
} from "lucide-react";
import {
  api,
  TOKEN_KEY,
  items,
  formatDate,
  formatTime,
  formatDateTime,
} from "../lib/api";
import {
  StatusBadge,
  Loading,
  ErrorBox,
  Notice,
  Modal,
  SubmitButton,
} from "../components/UI";
import { confirmationStatus } from "../lib/roleWorkspace";
export default function RequestDetail({ user, notify }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { hash, pathname, key } = useLocation();
  const navigate = useNavigate();
  const token = new URLSearchParams(hash.slice(1)).get("token") ||
    params.get("token") || params.get("confirmationToken") || "";
  const [scheduleCancel, setScheduleCancel] = useState(false);
  const [r, setR] = useState(null),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [modal, setModal] = useState(""),
    [reason, setReason] = useState(""),
    [actionBusy, setActionBusy] = useState(false),
    [actionError, setActionError] = useState("");
  const loadSequence = useRef(0);
  const actionContext = useRef(0);
  const cancelOperation = useRef(null);
  const signerRole = ["ADVISOR", "CLUB_MANAGER"].includes(user.role);
  const [mailBusy, setMailBusy] = useState(false);
  const [mailError, setMailError] = useState("");
  const isStudent = user.role === "STUDENT";
  const approvedAt = r?.approvedAt || (r?.history || r?.audit || []).find(
    event => event.action === "BOOKING_COMMITTED" || event.toStatus === "APPROVED",
  )?.createdAt;
  const handovers = useRequestHandovers(isStudent && String(r?.id) === id &&
    (approvedAt || r.status === "APPROVED") ? id : null, !!r?.completedAt);
  function captureActionContext() {
    const context = actionContext.current;
    const sessionToken = localStorage.getItem(TOKEN_KEY);
    return () => actionContext.current === context && localStorage.getItem(TOKEN_KEY) === sessionToken;
  }
  async function openDemoLink() {
    setMailBusy(true);
    setMailError("");
    const current = captureActionContext();
    try {
      const outbox = items(await api("/outbox"));
      if (!current()) return;
      const link = outbox.find(message => String(message.requestId) === id &&
        message.expiresAt === r.linkExpiresAt &&
        message.confirmationToken && r.linkExpiresAt);
      if (!link) throw new Error("Chưa có liên kết demo còn hiệu lực cho yêu cầu này.");
      navigate({ hash: "#token=" + encodeURIComponent(link.confirmationToken) }, { replace: true });
    } catch (error) {
      if (current()) setMailError(error.message);
    } finally {
      setMailBusy(false);
    }
  }
  function load(silent = false) {
    if (!silent) setBusy(true);
    setError("");
    const sequence = ++loadSequence.current;
    const headers = signerRole && token && /^[A-Za-z0-9_-]{1,100}$/.test(token)
      ? { "X-Confirmation-Token": token } : {};
    return api(`/requests/${id}`, { headers })
      .then(detail => {
        if (sequence === loadSequence.current) setR({ ...detail, checkedLink: token });
      })
      .catch(e => { if (sequence === loadSequence.current) setError(e.message); })
      .finally(() => { if (sequence === loadSequence.current) setBusy(false); });
  }
  useEffect(() => {
    load();
    return () => { loadSequence.current++; };
  }, [id, token]);
  useLayoutEffect(() => () => { actionContext.current++; }, [key]);
  useEffect(() => {
    if (
      ![
        "SUBMITTING",
        "PENDING_CONFIRMATION",
        "PENDING_REVIEW",
        "REVISION_PENDING",
      ].includes(r?.status) && !(r?.status === "APPROVED" && !r.completedAt && ["STUDENT","PDT"].includes(user.role))
    )
      return;
    const t = setTimeout(() => load(true), 3500);
    return () => clearTimeout(t);
  }, [r, id, token]);
  function openAction(action) {
    setModal(action);
    setReason("");
    setActionError("");
  }
  async function execute(e) {
    e.preventDefault();
    if (actionBusy) return;
    const isReject = modal.startsWith("reject-");
    const scheduleConflict = modal === "reject-conflict";
    if (isReject && !scheduleConflict && !reason.trim()) {
      setActionError("Vui lòng nhập lý do từ chối.");
      return;
    }
    setActionBusy(true);
    setActionError("");
    const current = captureActionContext();
    try {
      const path =
        modal === "cancel"
          ? "cancel"
          : modal.includes("confirm")
            ? "confirm"
            : "review";
      const body =
        path === "cancel"
          ? { operationId: (cancelOperation.current ??= crypto.randomUUID()) }
          : {
              approved: !isReject,
              reason: reason.trim(),
              ...(path === "confirm" ? { token } : {}),
              ...(scheduleConflict ? { scheduleConflict: true } : {}),
            };
      const result = await api(`/requests/${id}/${path}`, { method: "POST", body });
      if (!current()) return;
      if (path === "confirm" || path === "cancel") {
        loadSequence.current++;
        setR(result);
      }
      setModal("");
      cancelOperation.current = null;
      notify(
        path === "cancel"
          ? (result.status === "CANCELLED" ? "Sinh viên đã hủy yêu cầu." : "Đã hủy các lượt sử dụng còn đủ điều kiện.")
          : isReject
            ? "Đã ghi nhận kết quả từ chối."
            : "Đã tiếp nhận quyết định. Quy trình đang tiếp tục xử lý.",
      );
      if (path === "confirm") {
        navigate(pathname, { replace: true, state: null });
      } else {
        await load(true);
        setTimeout(() => { if (current()) load(true); }, 1500);
      }
    } catch (e) {
      if (!current()) return;
      setActionError(e.message);
      if (modal !== "cancel") await load(true);
    } finally {
      setActionBusy(false);
    }
  }
  if (busy && !r) return <Loading text="Đang tải chi tiết yêu cầu…" />;
  if (!r)
    return (
      <>
        <Link className="back-link" to="/requests">
          <ArrowLeft size={16} />
          Danh sách yêu cầu
        </Link>
        <ErrorBox error={error} onRetry={() => load()} />
      </>
    );
  const approvals = r.approvals || [];
  const level1 = approvals.find((a) => Number(a.level) === 1),
    level2 = approvals.find((a) => Number(a.level) === 2);
  const audit = r.history || r.audit || [];
  const confirmedAt =
    r.confirmedAt || (level1?.approved ? level1.createdAt : null);
  const reviewedAt = r.reviewedAt || level2?.createdAt;
  const decisionPending =
    r.decisionPending ||
    (r.status === "PENDING_CONFIRMATION"
      ? !!level1
      : r.status === "PENDING_REVIEW"
        ? !!level2
        : false);
  const isSigner = signerRole && String(user.id) === String(r.approverId) && String(r.id) === id;
  const validLink = token && r.checkedLink === token && r.confirmationLinkValid;
  const canConfirm =
    isSigner &&
    r.status === "PENDING_CONFIRMATION" &&
    !decisionPending;
  const canReview =
    user.role === "PDT" && r.status === "PENDING_REVIEW" && !decisionPending && r.reviewAllowed !== false;
  const availability = error ? null : r.reviewAvailability;
  const conflict = availability?.status === "CONFLICT";
  const canApprove = canReview && !error && availability?.status === "AVAILABLE";
  const conflictRejection = modal === "reject-conflict";
  const reviewModal = ["review", "reject-review", "reject-conflict"].includes(modal);
  const canEdit =
    isStudent &&
    !["CANCELLED", "SUPERSEDED", "SUBMITTING", "REVISION_PENDING"].includes(
      r.status,
    ) &&
    !r.pendingRevisionId &&
    new Date(r.startAt) > new Date();
  const sessions = r.sessions?.length ? r.sessions : [r];
  const canCancel = isStudent && !!r.studentCancellableSessions?.length;
  const cancellationIsPartial = canCancel && r.status === "APPROVED" &&
    r.studentCancellableSessions.length < sessions.filter(slot => !slot.cancelledAt).length;
  const alerts = {
    PENDING_CONFIRMATION: ["Đang chờ xác nhận cấp 1", null, "info"],
    PENDING_REVIEW: ["Đang chờ Phòng Đào tạo xét duyệt", null, "info"],
    REJECTED: ["Yêu cầu đã bị từ chối",
      [r.rejectionReason || level2?.reason || level1?.reason || r.reason,
        canEdit ? "Bạn có thể điều chỉnh và gửi lại yêu cầu." : null].filter(Boolean).join(" "),
      "error"],
    EXPIRED: ["Quá hạn xác nhận", "Yêu cầu chưa được xác nhận trong thời hạn.", "warning"],
    REVIEW_EXPIRED: ["Yêu cầu đã quá hạn xét duyệt",
      isStudent ? "Phòng Đào tạo chưa xét duyệt trong thời hạn." : null, "warning"],
    CONFLICT: ["Chưa thể chốt lịch phòng",
      audit.find(event => event.action === "FINAL_CHECK_FAILED")?.reason || "Vui lòng kiểm tra và điều chỉnh lịch mượn.",
      "warning"],
    CANCELLED: ["Yêu cầu đã được hủy", null, "info"],
    REVISION_PENDING: ["Đang xử lý yêu cầu điều chỉnh", null, "info"],
    SUBMITTING: ["Đang tiếp nhận yêu cầu", null, "info"],
  };
  const phases = new Set(handovers.data?.map(slot => slot.useStatus || slot.displayStatus));
  const phase = phases.size === 1 ? [...phases][0] : null;
  const phaseLabel = useLabels[phase] || {
    HANDED_OVER: "Đã nhận phòng", FAILED: "Bàn giao thất bại", OVERDUE: "Quá hạn nhận phòng",
  }[phase];
  const status = r.studentCancelledAt ? "STUDENT_CANCELLED" : r.completedAt ? "COMPLETED" : (r.status === "APPROVED" && phase !== "COMPLETED" && phaseLabel) || r.status;
  const alert = alerts[r.status];
  const outcome = isStudent ? studentOutcomes(r) : null;
  const canReapply = !!outcome?.notices.length;
  const organizationName = formatOrganizationName(r.organizationName, r.organizationType);
  const organizationType = { CLASS: "Tập thể lớp", CLUB: "Câu lạc bộ", OTHER: "Nhóm khác" }[r.organizationType];
  const modalTitle = {
    confirm: "Xác nhận yêu cầu mượn phòng",
    "reject-confirm": "Từ chối xác nhận",
    review: "Phê duyệt yêu cầu",
    "reject-review": "Từ chối yêu cầu",
    "reject-conflict": "Từ chối yêu cầu",
    cancel: "Xác nhận hủy yêu cầu",
  }[modal];
  return (
    <div className="booking-detail">
      <Link className="back-link" to="/requests">
        <ArrowLeft size={16} />
        Quay lại danh sách yêu cầu
      </Link>
      <div className="detail-title">
        <div>
          <h1>{isStudent ? "Chi tiết yêu cầu" : r.code || `MP-${r.id}`}</h1>
          <div className="request-identification">
            {isStudent && <strong>{r.code || `MP-${r.id}`}</strong>}
            {r.illustrationKey && <span className="illustration-tag">Minh họa</span>}
            <StatusBadge status={isSigner ? confirmationStatus(r) : outcome?.label || status} tone={outcome?.label ? "red" : undefined} />
          </div>
          <p>Gửi lúc {formatDateTime(r.createdAt)}</p>
        </div>
        <div className="detail-actions">
          <button
            className="button button-secondary button-small"
            onClick={() => load()}
            disabled={busy}
          >
            <RotateCw size={16} className={busy ? "spin" : ""} />
            Làm mới
          </button>
          {canCancel && (
            <button
              className="button button-danger-ghost button-small"
              onClick={() => openAction("cancel")}
            >
              <Ban size={15} />
              Hủy yêu cầu
            </button>
          )}
          {(canEdit || canReapply) && (
            <Link
              className="button button-secondary button-small"
              to={`/create-request?type=room&edit=${r.id}${canReapply ? "&retry=1" : ""}`}
            >
              <Pencil size={15} />
              Điều chỉnh
            </Link>
          )}
          {!!r.cancellableSessions?.length && <button type="button" className="button button-danger-ghost button-small"
            onClick={() => setScheduleCancel(true)}>Hủy lịch sử dụng</button>}

        </div>
      </div>
      {scheduleCancel && <CancelSchedule requestId={r.id} onClose={() => setScheduleCancel(false)}
        onCancelled={() => { setScheduleCancel(false); load(true); notify("Đã hủy lịch sử dụng."); }} />}
      {!isStudent && sessions.some(slot => slot.cancelledAt) && <Notice title="Lịch đã hủy" tone="warning">
        <ul>{sessions.filter(slot => slot.cancelledAt).map(slot => <li key={slot.id}>
          {slot.roomName} · {formatDateTime(slot.startAt)} – {formatDateTime(slot.endAt)} · {slot.initiatedByStudent ? "Sinh viên đã hủy" : slot.cancellationReason}
        </li>)}</ul>
      </Notice>}
      <ErrorBox error={error} onRetry={() => load()} />
      {!r.completedAt && ((isStudent && !outcome.notices.length) || (user.role === "PDT" && r.status === "REVIEW_EXPIRED")) && alert && (
        <Notice
          title={alert[0]}
          tone={alert[2]}
        >
          {alert[1]}
        </Notice>
      )}
      {isSigner && level1 && (
        <Notice title={r.studentCancelledAt ? "Xác nhận trước khi sinh viên hủy" :
          level1.approved ? "Đã xác nhận cấp 1" : "Đã từ chối xác nhận"}>
          {level1.approved
            ? "Yêu cầu đã được xác nhận thành công"
            : `Bạn đã từ chối xác nhận yêu cầu này.${level1.reason ? " Lý do: " + level1.reason : ""}`}
        </Notice>
      )}
      {decisionPending && (isStudent || user.role === "PDT") && (
        <Notice title="Đã tiếp nhận quyết định">
          Quyết định đã được ghi nhận. Trang sẽ tự cập nhật.
        </Notice>
      )}
      {user.role === "PDT" && level2 && !decisionPending && r.status !== "CONFLICT" && (
        <Notice title={r.studentCancelledAt ? "Xét duyệt trước khi sinh viên hủy" :
          level2.approved ? "Đã phê duyệt" : "Đã từ chối xét duyệt"}>
          {level2.reason || "Quyết định của Phòng Đào tạo đã được ghi nhận."}
        </Notice>
      )}
      {user.role === "PDT" && r.status === "CONFLICT" && alert && (
        <Notice title="Không thể chốt lịch" tone="warning">{alert[1]}</Notice>
      )}
      {r.status === "PENDING_CONFIRMATION" && !decisionPending && r.confirmationExpiresAt &&
        <Notice title="Hạn xác nhận">{formatDateTime(r.confirmationExpiresAt)}</Notice>}
      {user.role === "PDT" && r.status === "PENDING_REVIEW" && !decisionPending && r.pdtRemainingWorkingMinutes != null &&
        <Notice title="Thời gian xét duyệt"><ReviewSla row={r} /></Notice>}
      {user.role === "PDT" && r.status === "PENDING_REVIEW" && !decisionPending &&
        availability?.status !== "AVAILABLE" && <AvailabilityNotice room={r.roomName} check={availability} />}
      {isStudent && r.pendingRevisionId && (
        <Notice title="Có yêu cầu điều chỉnh đang xử lý">
          <Link className="text-link" to={`/requests/${r.pendingRevisionId}`}>
            Xem yêu cầu điều chỉnh <ChevronRight size={14} />
          </Link>
        </Notice>
      )}
      {r.revisionOfId && (
        <Notice title="Yêu cầu điều chỉnh">
          <Link to={`/requests/${r.revisionOfId}`} className="text-link">
            Xem yêu cầu gốc <ArrowUpRightIcon />
          </Link>
        </Notice>
      )}
      {r.status === "APPROVED" && user.role === "PDT" && (
        <Link className="button button-secondary" to={`/handovers?requestId=${r.id}`}>Xem lượt bàn giao</Link>
      )}
      {isStudent && <>
        <StudentProgress request={r} rows={handovers.data || []} confirmedAt={confirmedAt} approvedAt={approvedAt}
          level1={level1} outcome={outcome} />
        <StudentOutcomeNotice outcome={outcome} />
      </>}
      <div className={isStudent ? "student-registration" : "detail-grid"}>
        <div className="detail-main">
          <RequestInfoCard icon={FileText} title="Thông tin đăng ký">
            <div className="detail-purpose">
              <span>Mục đích sử dụng</span>
              <p>{r.purpose}</p>
            </div>
            <div className="details-fields">
              {isStudent && <InfoField icon={UserRound} label="Người đăng ký"
                value={[r.studentName, r.studentCode].filter(Boolean).join(" · ")} />}
              <InfoField
                icon={Building2}
                label="Phòng đăng ký"
                value={r.roomName}
              />
              <InfoField
                icon={UsersRound}
                label="Số người tham gia"
                value={`${r.attendees} người`}
              />
              <InfoField
                icon={CalendarDays}
                label="Hình thức mượn phòng"
                value={modes[r.bookingMode || "SINGLE_DAY"]}
              />
              <InfoField
                icon={GraduationCapIcon}
                label="Đơn vị đại diện"
                value={organizationName}
              />
              <InfoField
                icon={UsersRound}
                label="Loại đơn vị"
                value={
                  r.organizationType === "CLUB" ? "Câu lạc bộ" : r.organizationType === "OTHER" ? "Khác" : "Tập thể lớp"
                }
              />
            </div>
            <div className="schedule-preview">
              <h4>Lịch đăng ký ban đầu · {sessions.length} ngày</h4>
              <ul>{sessions.map(s => <li key={s.id}>
                {formatDate(s.startAt)} · {formatTime(s.startAt)}–{formatTime(s.endAt)}
                {isStudent && (s.cancelledAt || r.studentCancelledAt) &&
                  <span> · {s.initiatedByStudent || (!s.cancelledAt && r.studentCancelledAt) ? "Sinh viên đã hủy" : "PĐT hủy lịch"}</span>}
              </li>)}</ul>
            </div>
          </RequestInfoCard>
        </div>
        {!isStudent && <aside className="detail-sidebar">
          <section className="panel people-panel">
            <div className="panel-heading">
              <h2>Người đăng ký</h2>
            </div>
            <div className="person-line">
              <div className="person-avatar">
                <UserRound size={24} />
              </div>
              <div>
                <strong>
                  {r.studentName || r.requesterName || "Sinh viên Demo"}
                </strong>
                <span>{r.studentCode || r.requesterCode || "—"}</span>
              </div>
            </div>
            <div className="person-email">
              <Mail size={15} />
              {r.studentEmail || r.requesterEmail || "—"}
            </div>
            <div className="people-divider" />
            <h3>Người xác nhận cấp 1</h3>
            <div className="person-line">
              <div className="person-avatar purple">
                <UsersRound size={21} />
              </div>
              <div>
                <strong>{r.approverName || "Người được phân công"}</strong>
                <span>
                  {r.signerRole || (r.organizationType === "CLUB" ? "Chủ nhiệm CLB" : "Cố vấn học tập")}
                </span>
              </div>
            </div>
            {r.approverEmail && (
              <div className="person-email">
                <Mail size={15} />
                {r.approverEmail}
              </div>
            )}
          </section>
          {canConfirm && (
            <section className="panel decision-panel">
              <div className="decision-icon">
                <ShieldCheck size={24} />
              </div>
              <h3>Yêu cầu chờ bạn xác nhận</h3>
              <p>
                Kiểm tra thông tin và đưa ra quyết định trong thời hạn hiệu lực
                của liên kết.
              </p>
              {validLink ? (
                <>
                  <button
                    className="button button-primary"
                    onClick={() => openAction("confirm")}
                  >
                    <CheckCircle2 size={17} />
                    Xác nhận yêu cầu
                  </button>
                  <button
                    className="button button-danger-ghost"
                    onClick={() => openAction("reject-confirm")}
                  >
                    <XCircle size={17} />
                    Từ chối xác nhận
                  </button>
                </>
              ) : (
                <>
                  <Notice tone="warning">
                    {token && r.checkedLink === token
                      ? "Liên kết không còn hiệu lực. Vui lòng sử dụng liên kết mới nhất còn hiệu lực trong hộp thư."
                      : "Dùng liên kết còn hiệu lực trong hộp thư demo để xác nhận."}
                  </Notice>
                  <SubmitButton type="button" busy={mailBusy} onClick={openDemoLink}>
                    <Mail size={17} /> Mở liên kết từ hộp thư demo
                  </SubmitButton>
                  <ErrorBox error={mailError} />
                </>
              )}
            </section>
          )}
          {user.role === "PDT" && r.status === "PENDING_REVIEW" && !decisionPending && r.reviewAllowed === false && (
            <Notice tone="warning">Chỉ có thể xét duyệt trong giờ làm việc và trước giờ sử dụng.</Notice>
          )}
          {canReview && (
            <section className="panel decision-panel">
              <div className="decision-icon">
                <ShieldCheck size={24} />
              </div>
              <h3>Quyết định xét duyệt</h3>
              {!canApprove && <p>{conflict ? "Lịch đăng ký có phiên bị trùng." : "Cần xác minh phòng khả dụng trước khi phê duyệt."}</p>}
              <button
                className="button button-primary"
                disabled={!canApprove}
                onClick={() => openAction("review")}
              >
                <CheckCircle2 size={17} />
                Phê duyệt yêu cầu
              </button>
              <button
                className="button button-danger-ghost"
                onClick={() => openAction(conflict ? "reject-conflict" : "reject-review")}
              >
                <XCircle size={17} />
                Từ chối yêu cầu
              </button>
            </section>
          )}
        </aside>}
      </div>
      {isStudent && (r.status === "APPROVED" || approvedAt) && <RequestHandovers key={r.id} user={user} handovers={handovers} />}

      {modal && (!modal.includes("confirm") || (canConfirm && validLink)) && (
        <Modal className="request-decision-modal" title={modalTitle} onClose={() => !actionBusy && setModal("")}>
          <form onSubmit={execute}>
            {!reviewModal && <div
              className={`decision-modal-intro ${modal.includes("reject") || modal === "cancel" ? "warning" : ""}`}
            >
              <Info size={21} />
              <p>
                {modal === "confirm"
                    ? (user.role === "ADVISOR"
                      ? "Kính mời thầy/cô kiểm tra lại thông tin trước khi xác nhận."
                      : "Mời bạn kiểm tra lại thông tin trước khi xác nhận.")
                    : modal === "cancel"
                      ? (cancellationIsPartial ? `Bạn có chắc chắn muốn hủy ${r.studentCancellableSessions.length} lượt còn đủ điều kiện của yêu cầu ${r.code} không?`
                        : `Bạn có chắc chắn muốn hủy yêu cầu mượn phòng ${r.code} không?`)
                      : "Quyết định từ chối sẽ được lưu và thông báo đến người đăng ký."}
              </p>
            </div>}
            {modal === "cancel" && <p>{cancellationIsPartial
              ? "Các lượt được chọn sẽ dừng xử lý. Các lượt đã nhận phòng hoặc không đủ điều kiện hủy vẫn được giữ trong hồ sơ."
              : "Sau khi hủy, yêu cầu sẽ không được tiếp tục xử lý. Bạn có thể tạo yêu cầu mới nếu vẫn có nhu cầu sử dụng phòng."}</p>}
            {(reviewModal || modal.includes("confirm")) && (
              <div className="confirmation-summary">
                <dl>
                  <div><dt>Mã yêu cầu</dt><dd>{r.code}</dd></div>
                  <div><dt>Người đăng ký</dt><dd>{r.studentName} · {r.studentCode}</dd></div>
                  <div><dt>Đối tượng đại diện</dt><dd>{organizationType} · {organizationName}</dd></div>
                  <div><dt>Phòng đăng ký</dt><dd>{r.roomName}</dd></div>
                  <div><dt>Hình thức mượn</dt><dd>{modes[r.bookingMode || "SINGLE_DAY"]}</dd></div>
                  <div><dt>Số người tham gia</dt><dd>{r.attendees} người</dd></div>
                  {reviewModal && <>
                    <div><dt>Người xác nhận cấp 1</dt><dd>{level1?.actorName || r.approverName}</dd></div>
                    <div><dt>Kết quả cấp 1</dt><dd>{level1?.approved ? "Đã xác nhận" : "—"} · {formatDateTime(level1?.createdAt || confirmedAt)}</dd></div>
                  </>}
                </dl>
                <h3>Ngày và thời gian sử dụng</h3>
                <ul>{sessions.map(session => <li key={session.id}>
                  {formatDate(session.startAt)} · {formatTime(session.startAt)}–{formatTime(session.endAt)}
                </li>)}</ul>
                <h3>Mục đích sử dụng</h3>
                <p>{r.purpose}</p>
              </div>
            )}
            {conflictRejection && <AvailabilityNotice room={r.roomName} check={availability} />}
            {modal !== "cancel" && <label htmlFor="decision-reason">
              {modal.includes("reject") ? "Lý do từ chối" : "Ghi chú (không bắt buộc)"}{" "}
              {modal.includes("reject") && !conflictRejection && <span className="required">*</span>}
              <textarea id="decision-reason"
                value={conflictRejection ? conflict ? availability.reason : "Xung đột đã thay đổi. Vui lòng quay lại và kiểm tra." : reason}
                onChange={(e) => setReason(e.target.value)}
                readOnly={conflictRejection} required={modal.includes("reject") && !conflictRejection}
                maxLength="2000" rows={conflictRejection ? 3 : 4} />
            </label>}
            <ErrorBox error={actionError} />
            <div className="modal-actions">
              <button
                type="button"
                className="button button-secondary"
                disabled={actionBusy}
                onClick={() => setModal("")}
              >
                Quay lại
              </button>
              <SubmitButton busy={actionBusy} type="submit" disabled={
                actionBusy || (reviewModal && !canReview) || (modal === "review" && !canApprove) || (conflictRejection && (!conflict || !!error)) ||
                (modal === "reject-review" && conflict)
              }>
                {modal === "cancel" ? "Xác nhận hủy" : modal === "confirm" ? "Xác nhận yêu cầu" : modalTitle}
              </SubmitButton>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
function AvailabilityNotice({ room, check }) {
  const isConflict = check?.status === "CONFLICT";
  return <Notice title={isConflict ? "Không thể phê duyệt yêu cầu" : "Chưa thể phê duyệt yêu cầu"} tone="warning">
    <p>{check?.reason || "Chưa kiểm tra được lịch phòng. Vui lòng tải lại."}</p>
    {!!check?.sessions.length && <ul className="review-availability">
      {check.sessions.map(slot => <li key={slot.startAt}>
        <strong>{room} · {formatDate(slot.startAt)} · {formatTime(slot.startAt)}–{formatTime(slot.endAt)}</strong>
        <ul>{slot.occupations.length ? slot.occupations.map((occupation, index) => <li key={index}>
          {occupation.kind === "BOOKING" ? "Lịch mượn đã chốt" : occupation.kind === "TEACHING" ? "Lịch học" : "Lịch sử dụng"}
          {" · "}{formatDateTime(occupation.startAt)}–{formatTime(occupation.endAt)}
          {occupation.bufferOnly && " · Khoảng đệm 15 phút"}
        </li>) : <li>{slot.reason}</li>}</ul>
      </li>)}
    </ul>}
  </Notice>;
}
function ArrowUpRightIcon() {
  return <ExternalLink size={13} />;
}
function GraduationCapIcon(props) {
  return <UsersRound {...props} />;
}
