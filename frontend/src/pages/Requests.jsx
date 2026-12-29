import { clubSearchKey, formatOrganizationName } from "../lib/clubName";
import ReviewSla from "../components/ReviewSla";
import { studentOutcomes } from "../lib/studentOutcome";
import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Search,
  Plus,
  ChevronRight,
  RotateCw,
  Clock3,
} from "lucide-react";
import { api, items, formatDate, formatTime } from "../lib/api";
import {
  PageHeading,
  StatusBadge,
  ErrorBox,
  Loading,
  Empty,
  Notice,
} from "../components/UI";
import { awaitingConfirmation, confirmationStatus, scopedRequests, signerRoles } from "../lib/roleWorkspace";
const TABS = [
  ["all", "Tất cả"],
  ["pending", "Đang xử lý"],
  ["APPROVED", "Đã phê duyệt"],
  ["REJECTED", "Từ chối / quá hạn"],
];
const CONFIRMATION_TABS = [
  ["all", "Tất cả"],
  ["PENDING_CONFIRMATION", "Chờ xác nhận"],
  ["CONFIRMATION_ACCEPTED", "Đã xác nhận"],
];
const REVIEW_TABS = [
  ["all", "Tất cả"],
  ["PENDING_REVIEW", "Chờ xét duyệt"],
  ["APPROVED", "Đã phê duyệt"],
  ["REJECTED", "Từ chối"],
  ["REVIEW_EXPIRED", "Quá hạn"],
];
export default function Requests({ user }) {
  const [requests, setRequests] = useState([]),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [tab, setTab] = useState("all"),
    [search, setSearch] = useState("");
  const [params, setParams] = useSearchParams();
  const pdt = user.role === "PDT";
  const signer = signerRoles.includes(user.role);
  const view = params.get("view");
  const tabs = signer ? CONFIRMATION_TABS : pdt ? REVIEW_TABS : TABS;
  const statusOf = row => signer ? confirmationStatus(row) : row.studentCancelledAt ? "STUDENT_CANCELLED" : row.completedAt ? "COMPLETED" : row.status;
  const requestedTab = params.get("status");
  const selectedTab = pdt && tabs.some(([key]) => key === requestedTab) ? requestedTab : tab;
  function selectTab(key) {
    if (pdt) setParams(key === "all" ? {} : { status: key }, { replace: true });
    else setTab(key);
  }
  const heading = signer
    ? view === "history" ? "Lịch sử xác nhận" : view === "confirmation" ? "Yêu cầu cần xác nhận" : "Yêu cầu được phân công"
    : "Quản lý yêu cầu";
  function load() {
    setBusy(true);
    setError("");
    api("/requests")
      .then((d) => setRequests(scopedRequests(user.role, items(d))))
      .catch((e) => setError(e.message))
      .finally(() => setBusy(false));
  }
  useEffect(load, []);
  useEffect(() => {
    if (!pdt) return;
    const controller = new AbortController();
    const timer = setInterval(() => {
      api("/requests", { signal: controller.signal }).then(data => {
        if (!controller.signal.aborted) setRequests(items(data));
      }).catch(() => {});
    }, 5000);
    return () => { clearInterval(timer); controller.abort(); };
  }, [pdt]);
  const matches = (r) => {
    if (selectedTab === "all") return true;
    if (pdt) return r.status === selectedTab && (selectedTab !== "PENDING_REVIEW" || !r.decisionPending);
    if (signer) return selectedTab === "PENDING_CONFIRMATION" ? awaitingConfirmation(r) : statusOf(r) === selectedTab;
    if (selectedTab === "pending") return ["PENDING_CONFIRMATION", "PENDING_REVIEW", "REVISION_PENDING", "SUBMITTING"].includes(r.status);
    if (selectedTab === "REJECTED") return studentOutcomes(r).notices.length > 0;
    return r.status === selectedTab;
  };
  const queue = signer ? requests.filter(row => view === "history"
    ? typeof row.levelOneApproved === "boolean" || ["EXPIRED", "CANCELLED"].includes(row.status)
    : !row.studentCancelledAt && (awaitingConfirmation(row) || row.levelOneApproved === true)) : requests;
  const searchText = search.toLowerCase();
  const clubSearch = clubSearchKey(search);
  const filtered = queue
    .filter(matches)
    .filter((r) =>
      `${r.code} ${r.roomName} ${r.organizationName} ${r.purpose} ${r.studentName}`
        .toLowerCase()
        .includes(searchText) ||
      (r.organizationType === "CLUB" && clubSearchKey(r.organizationName).includes(clubSearch)),
    );
  const actionable = requests.filter((r) =>
    user.role === "PDT"
      ? r.status === "PENDING_REVIEW" && !r.decisionPending
      : ["ADVISOR", "CLUB_MANAGER"].includes(user.role)
        ? awaitingConfirmation(r)
        : false,
  ).length;
  return (
    <>
      <PageHeading
        title={
          user.role === "STUDENT" ? "Danh sách yêu cầu" : heading
        }
        description={
          user.role === "STUDENT"
            ? "Quản lý và theo dõi tiến trình các yêu cầu mượn phòng của bạn."
            : "Tiếp nhận, kiểm tra và xử lý các yêu cầu trong thẩm quyền của bạn."
        }
        action={
          user.role === "STUDENT" ? (
            <Link
              className="button button-primary"
              to="/create-request?type=room"
            >
              <Plus size={17} />
              Tạo yêu cầu mới
            </Link>
          ) : (
            <span className="queue-count">
              <Clock3 size={17} />
              {actionable} yêu cầu chờ xử lý
            </span>
          )
        }
      />
      {signer && view !== "history" && (
        <Notice title="Yêu cầu xác nhận mượn phòng">
          {user.role === "ADVISOR"
            ? "Kính mời thầy/cô xem xét các yêu cầu mượn phòng được gửi đến mình. Thầy/cô có thể mở liên kết trong email để xác nhận."
            : "Mời bạn xem xét các yêu cầu mượn phòng của câu lạc bộ và mở liên kết trong email để xác nhận."}
        </Notice>
      )}
      <section className="panel requests-panel">
        <div className="list-toolbar">
          <div className="list-tabs" role="tablist">
            {tabs.map(([key, label]) => (
              <button
                key={key}
                role="tab"
                aria-selected={selectedTab === key}
                className={selectedTab === key ? "active" : ""}
                onClick={() => selectTab(key)}
              >
                {label}
                {key === "all" && <span>{queue.length}</span>}
              </button>
            ))}
          </div>
          <div className="list-tools">
            <div className="search-input">
              <Search size={17} />
              <input
                aria-label="Tìm kiếm yêu cầu"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm mã đơn, phòng, đơn vị…"
              />
            </div>
            <button
              className="icon-button bordered"
              onClick={load}
              disabled={busy}
              aria-label="Làm mới danh sách"
            >
              <RotateCw size={17} className={busy ? "spin" : ""} />
            </button>
            {user.role === "STUDENT" && <Link className="button button-primary button-small" to="/create-request?type=room">
              <Plus size={16} /> Tạo yêu cầu
            </Link>}
          </div>
        </div>
        <ErrorBox error={error} onRetry={load} />
        {busy ? (
          <Loading />
        ) : filtered.length ? (
          <>
            <div
              className="table-wrap"
              role="region"
              aria-label="Bảng yêu cầu"
              tabIndex={0}
            >
              <table className="requests-table">
                <thead>
                  <tr>
                    <th>Mã yêu cầu / Người đăng ký</th>
                    <th>Đơn vị đại diện</th>
                    <th>Phòng & thời gian sử dụng</th>
                    <th>Trạng thái</th>
                    <th>Ngày gửi</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Link className="request-code" to={`/requests/${r.id}`}>
                          {r.code || `MP-${r.id}`}
                        </Link>
                        <span className="table-sub">
                          {r.studentName || user.fullName}
                        </span>
                      </td>
                      <td>
                        <strong className="table-normal">
                          {formatOrganizationName(r.organizationName, r.organizationType) || "—"}
                        </strong>
                        <span className="table-sub">
                          {r.organizationType === "CLUB"
                            ? "Câu lạc bộ"
                            : r.organizationType === "OTHER" ? "Khác" : "Tập thể lớp"}
                        </span>
                      </td>
                      <td>
                        <strong className="table-normal">{r.roomName}</strong>
                        <span className="table-sub">
                          {formatDate(r.startAt)}{r.bookingMode && r.bookingMode !== "SINGLE_DAY"
                            ? ` – ${formatDate(r.endAt)}` : ` · ${formatTime(r.startAt)}–${formatTime(r.endAt)}`}
                        </span>
                      </td>
                      <td>
                        <RequestStatus row={r} status={statusOf(r)} student={user.role === "STUDENT"} />
                        {pdt && <ReviewSla row={r} />}
                      </td>
                      <td className="date-cell">
                        {formatDate(r.createdAt)}
                        <span className="table-sub">
                          {formatTime(r.createdAt)}
                        </span>
                      </td>
                      <td>
                        <Link
                          className="table-detail-link"
                          to={`/requests/${r.id}`}
                          aria-label={`Chi tiết ${r.code || r.id}`}
                        >
                          <ChevronRight size={19} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="table-footer">
              <span>
                Hiển thị {filtered.length} / {queue.length} yêu cầu
              </span>
            </div>
          </>
        ) : (
          <Empty
            title={
              search
                ? "Không tìm thấy yêu cầu phù hợp"
                : "Chưa có yêu cầu trong danh sách này"
            }
            description={
              search
                ? "Thử tìm bằng mã yêu cầu, tên phòng hoặc đơn vị đại diện."
                : undefined
            }
          >
            {user.role === "STUDENT" && (
              <Link
                className="button button-primary button-small"
                to="/create-request?type=room"
              >
                <Plus size={16} />
                Tạo yêu cầu
              </Link>
            )}
          </Empty>
        )}
      </section>
    </>
  );
}


function RequestStatus({ row, status, student }) {
  const outcome = student ? studentOutcomes(row) : null;
  return <>
    <StatusBadge status={outcome?.label || status} tone={outcome?.label ? "red" : undefined} />
    {outcome?.partial && <span className="table-sub">
      {outcome.notices.length} lượt · {[...new Set(outcome.notices.map(item => item.label))].join(", ")}
    </span>}
  </>;
}
