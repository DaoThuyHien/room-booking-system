import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Empty, ErrorBox, Loading, PageHeading, StatusBadge } from "../components/UI";
import { formatOrganizationName } from "../lib/clubName";
import { api, formatDateTime, localInput, ROLE } from "../lib/api";
import { awaitingConfirmation, confirmationStatus, scopedRequests, signerRoles } from "../lib/roleWorkspace";
import "../components/Workspace.css";

const hour = 3600000;
const pendingReview = row => row.status === "PENDING_REVIEW" && !row.decisionPending;
const today = () => localInput(new Date()).slice(0, 10);

async function loadWorkspace(role, signal) {
  const get = path => api(path, { signal });
  const day = today();
  const handovers = () => get(`/handovers?date=${day}`);
  if (role === "LECTURE_STAFF") {
    const [rows, calendar, usages, returns] = await Promise.all([
      handovers(), get("/calendar"), get("/handovers?usage=true"), get("/returns?completed=false"),
    ]);
    const start = Date.parse(day + "T00:00:00+07:00");
    const schedule = calendar.filter(row =>
      row.active && Date.parse(row.startAt) < start + 24 * hour && Date.parse(row.endAt) > start);
    return { rows, schedule, usages, returns, now: rows.length ? Date.parse(rows[0].serverTime) : Date.now() };
  }
  if (role === "PDT") {
    const [requests, conflicts, rows, calendar] = await Promise.all([
      get("/requests"), get("/timetable-conflicts"), handovers(), get("/calendar"),
    ]);
    return { requests, conflicts, rows, calendar };
  }
  const [requests, organizations, policy] = await Promise.all([
    get("/requests"), get("/organizations"), get("/time-policy"),
  ]);
  return {
    requests: scopedRequests(role, requests),
    organizations: organizations.filter(row => role === "ADVISOR" ? ["CLASS","OTHER"].includes(row.type) : row.type === "CLUB"),
    now: Date.parse(policy.serverTime),
  };
}

function dashboard(role, data) {
  const { requests, now, rows } = data;
  if (signerRoles.includes(role)) {
    const pending = requests.filter(awaitingConfirmation);
    const due = pending.filter(row => Date.parse(row.linkExpiresAt) > now && Date.parse(row.linkExpiresAt) <= now + hour);
    return {
      metrics: [
        ["Chờ xác nhận", pending.length, "/requests?view=confirmation"],
        ["Hết hạn trong 1 giờ", due.length, "/requests?view=confirmation"],
        ["Đã xác nhận", requests.filter(row => row.levelOneApproved === true).length, "/requests?view=history"],
        ["Đã từ chối", requests.filter(row => row.levelOneApproved === false).length, "/requests?view=history"],
      ],
      work: pending.sort((a,b) => (Date.parse(a.linkExpiresAt) || Infinity) - (Date.parse(b.linkExpiresAt) || Infinity)),
    };
  }
  const count = (...states) => rows.filter(row => states.includes(row.displayStatus)).length;
  if (role === "PDT") {
    const pending = requests.filter(pendingReview);
    return {
      metrics: [
        ["Chờ xét duyệt", pending.length, "/requests?status=PENDING_REVIEW"],
        ["Đã phê duyệt", requests.filter(row => row.status === "APPROVED").length, "/requests?status=APPROVED"],
        ["Từ chối", requests.filter(row => row.status === "REJECTED").length, "/requests?status=REJECTED"],
        ["Quá hạn", requests.filter(row => row.status === "REVIEW_EXPIRED").length, "/requests?status=REVIEW_EXPIRED"],
        ["Lịch phòng đã chốt", data.calendar.filter(row => row.active && row.kind === "BOOKING").length, "/room-schedule"],
        ["Xung đột cần xử lý", data.conflicts.filter(row => row.status === "PENDING_RESOLUTION").length, "/conflicts"],
        ["Lượt bàn giao hôm nay", rows.length, "/handovers"],
        ["Bàn giao bất thường hôm nay", count("INCIDENT", "OVERDUE", "FAILED"), "/handovers"],
      ],
      work: pending,
    };
  }
  return {
    metrics: [
      ["Lịch phòng hôm nay", data.schedule.length, "/room-schedule"],
      ["Đến giờ mở trong 1 giờ", rows.filter(row => row.displayStatus === "PENDING" && Date.parse(row.opensAt) > now && Date.parse(row.opensAt) <= now + hour).length, "/handovers"],
      ["Chờ bàn giao", count("READY"), "/handovers"],
      ["Phòng đang sử dụng", new Set(data.usages.filter(row => row.useStatus === "IN_USE" &&
        Date.parse(row.useEndAt) > now).map(row => row.useRoomName || row.actualRoom)).size, "/room-use"],
      ["Quá hạn trả phòng", data.usages.filter(row => row.useStatus === "RETURN_OVERDUE").length, "/room-use"],
      ["Chờ kiểm tra hoặc xác nhận trả phòng", data.returns.length, "/returns"],
      ["Bất thường cần xử lý", count("INCIDENT"), "/handovers"],
      ["Quá hạn nhận phòng", count("OVERDUE", "EXPIRING"), "/handovers"],
    ],
    work: rows.filter(row => ["READY", "INCIDENT", "PENDING"].includes(row.displayStatus))
      .sort((a,b) => Date.parse(a.opensAt) - Date.parse(b.opensAt)),
  };
}

export default function RoleDashboard({ user }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const result = await loadWorkspace(user.role, controller.signal);
        if (!controller.signal.aborted) {
          setData(result);
          setError("");
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      }
    };
    load();
    const timer = setInterval(load, 30000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [user.role, retry]);
  const content = data && dashboard(user.role, data);
  const signer = signerRoles.includes(user.role);
  const staff = user.role === "LECTURE_STAFF";
  const organizationLabel = user.role === "ADVISOR" ? (data?.organizations?.some(item => item.type === "OTHER") ? "Đơn vị phụ trách" : "Lớp phụ trách") : "Câu lạc bộ phụ trách";
  return <>
    <PageHeading title={ROLE[user.role]} description={user.fullName} />
    {signer && data && <p>{organizationLabel}: {data.organizations.map(row => formatOrganizationName(row.name, row.type)).join(", ") || "Chưa có phân công"}</p>}
    <ErrorBox error={error} onRetry={() => setRetry(value => value + 1)} />
    {!content ? (!error && <Loading />) : <>
      <div className="workspace-metrics" aria-label="Chỉ số công việc">
        {content.metrics.map(([label, value, link]) => <Link key={label} to={link} className="panel workspace-metric">
          <span>{label}</span><strong>{value}</strong>
        </Link>)}
      </div>
      <section className="panel create-panel">
        <h2>Công việc cần xử lý</h2>
        {content.work.length ? <div className="notification-list">
          {content.work.slice(0, 8).map(row =>
            <div key={row.sessionId || row.id} className="notification-item workspace-entry">
              <div><Link className="request-code" to={staff ? `/handovers/${row.sessionId}` : `/requests/${row.id}`}>{row.code}</Link>
                <p>{staff ? row.actualRoom : formatOrganizationName(row.organizationName, row.organizationType)}</p></div>
              {staff ? <small>Mở nhận phòng {formatDateTime(row.opensAt)}</small> : <>
                <StatusBadge status={signer ? confirmationStatus(row) : row.studentCancelledAt ? "STUDENT_CANCELLED" : row.status} />
                {(signer ? row.linkExpiresAt : row.pdtOverdueAt) && <small>Hạn {formatDateTime(signer ? row.linkExpiresAt : row.pdtOverdueAt)}</small>}
              </>}
            </div>)}
        </div> : <Empty title="Chưa có công việc cần xử lý" />}
      </section>
    </>}
  </>;
}
