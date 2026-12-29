import React, { useEffect, useState } from "react";
import { NavLink, Link, useLocation } from "react-router-dom";
import {
  ChartPie,
  TextSearch,
  CreditCard,
  FileText,
  Box,
  ChartNoAxesCombined,
  MessageSquareWarning,
  GraduationCap,
  ChevronDown,
  ChevronRight,
  Bell,
  Clock3,
  LogOut,
  Menu,
  ArrowUpRight,
} from "lucide-react";
import { Brand, DemoMark, Empty, Loading, Modal } from "./UI";
import WorkspaceNotifications from "./WorkspaceNotifications";
import { inRoomManagement, workspaceMenus } from "../lib/roleWorkspace";
import { ROLE, formatDateTime, api, items } from "../lib/api";
const groups = [
  { name: "Thông tin đào tạo", icon: TextSearch },
  { name: "Tài chính sinh viên", icon: CreditCard },
  { name: "Đăng ký chung", icon: Box },
  { name: "Đánh giá rèn luyện", icon: ChartNoAxesCombined },
  { name: "Trợ giúp & Góp ý", icon: MessageSquareWarning },
];
function SessionClock({ deadline, onExpire }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => {
      const current = Date.now();
      setNow(current);
      if (current >= deadline) onExpire();
    };
    tick();
    const interval = setInterval(tick, 1000);
    const timeout = setTimeout(tick, Math.max(0, deadline - Date.now()));
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [deadline, onExpire]);
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  const time = [Math.floor(seconds / 60), seconds % 60]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
  return (
    <div className="session-pill">
      <Clock3 size={16} />
      <span>Phiên: {time}</span>
    </div>
  );
}
export default function Shell({
  user,
  onManualLogout,
  sessionDeadline,
  onSessionExpired,
  quickDemo = false,
  children,
}) {
  const [mobile, setMobile] = useState(false),
    [admin, setAdmin] = useState(null),
    [profile, setProfile] = useState(false),
    [directoryProfile, setDirectoryProfile] = useState(null),
    [notices, setNotices] = useState(null),
    [notificationBusy, setNotificationBusy] = useState(false),
    [notificationError, setNotificationError] = useState("");
  const ownProfile = directoryProfile?.userId === user.id ? directoryProfile.value : null;
  const location = useLocation();
  const workspace = workspaceMenus[user.role];
  const staff = user.role === "LECTURE_STAFF";
  const isAdmin =
    location.pathname.startsWith("/requests") ||
    location.pathname.startsWith("/create-request") || location.pathname === "/demo-outbox" || inRoomManagement(user.role, location.pathname);
  const expanded = admin ?? isAdmin;
  useEffect(() => setAdmin(null), [location.pathname]);
  useEffect(() => {
    if (!profile || !["STUDENT", "ADVISOR"].includes(user.role)) return;
    const controller = new AbortController();
    const directory = user.role === "STUDENT" ? "students" : "teachers";
    api(`/academic/${directory}/me/profile`, { signal: controller.signal })
      .then(value => setDirectoryProfile({ userId: user.id, value })).catch(() => {});
    return () => controller.abort();
  }, [profile, user.id, user.role]);
  async function openNotifications() {
    setNotices([]);
    setNotificationBusy(true);
    setNotificationError("");
    try {
      setNotices(items(await api("/notifications")));
    } catch (e) {
      setNotificationError(e.message);
    } finally {
      setNotificationBusy(false);
    }
  }
  return (
    <div className="app-shell">
      {mobile && (
        <div className="sidebar-backdrop" onClick={() => setMobile(false)} />
      )}
      <aside className={`sidebar ${mobile ? "is-open" : ""}`}>
        <Link to="/" className="sidebar-brand" onClick={() => setMobile(false)}>
          <Brand />
        </Link>
        <nav aria-label="Điều hướng chính">
          <NavLink
            className="nav-item"
            to="/"
            end
            onClick={() => setMobile(false)}
          >
            <ChartPie size={22} />
            <span>{workspace ? "Tổng quan" : "Tổng quát"}</span>
          </NavLink>
          {!workspace && <>
          {groups.slice(0, 2).map(({ name, icon: Icon }) => (
            <Link
              key={name}
              className="nav-item"
              to={`/illustration?title=${encodeURIComponent(name)}`}
              onClick={() => setMobile(false)}
            >
              <Icon size={22} />
              <span>{name}</span>
              <ChevronDown size={17} />
            </Link>
          ))}
          </>}
          <div className="nav-group">
            <button
              className={`nav-item ${isAdmin ? "active" : ""}`}
              onClick={() => setAdmin(!expanded)}
              aria-expanded={expanded}
            >
              <FileText size={22} />
              <span>Thủ tục hành chính</span>
              <ChevronDown size={17} className={expanded ? "rotate" : ""} />
            </button>
            {expanded && (
              <div className="nav-children">
                {user.role === "STUDENT" && (
                  <NavLink
                    to="/create-request"
                    onClick={() => setMobile(false)}
                  >
                    Tạo yêu cầu
                  </NavLink>
                )}
                {workspace ? workspace.map(([label, path]) => {
                  const active = inRoomManagement(user.role, location.pathname) ||
                    location.pathname + location.search === path ||
                    (path.endsWith("confirmation") && location.pathname.startsWith("/requests/"));
                  return <Link key={path} to={path} className={active ? "active" : undefined}
                    aria-current={active ? "page" : undefined} onClick={() => setMobile(false)}>{label}</Link>;
                }) : <NavLink to="/requests" onClick={() => setMobile(false)}>Danh sách yêu cầu</NavLink>}
                {quickDemo && ["ADVISOR","CLUB_MANAGER"].includes(user.role) &&
                  <NavLink to="/demo-outbox" onClick={() => setMobile(false)}>Hộp thư thử</NavLink>}
              </div>
            )}
          </div>
          {workspace ? <NavLink className="nav-item" to="/notifications" onClick={() => setMobile(false)}>
            <Bell size={22} /><span>Thông báo</span>
          </NavLink> : <>
          {groups.slice(2).map(({ name, icon: Icon }) => (
            <Link
              key={name}
              className="nav-item"
              to={`/illustration?title=${encodeURIComponent(name)}`}
              onClick={() => setMobile(false)}
            >
              <Icon size={22} />
              <span>{name}</span>
              <ChevronDown size={17} />
            </Link>
          ))}
          <Link
            className="nav-item"
            to="/illustration?title=LMS%20Canvas"
            onClick={() => setMobile(false)}
          >
            <GraduationCap size={22} />
            <span>LMS Canvas</span>
            <ArrowUpRight size={16} />
          </Link>
          </>}
        </nav>
        <div className="sidebar-bottom">
          <p>{quickDemo ? "Chế độ kiểm thử" : "StudentHub Demo · P1"}</p>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <button
            className="icon-button mobile-menu"
            aria-label="Mở menu"
            onClick={() => setMobile(true)}
          >
            <Menu size={23} />
          </button>
          <div className="topbar-actions">
            {quickDemo && <small className="quick-demo-mark">Chế độ kiểm thử</small>}
            {sessionDeadline != null && <SessionClock
              deadline={sessionDeadline}
              onExpire={onSessionExpired}
            />}
            {workspace ? <WorkspaceNotifications role={user.role} /> : <button
              className="notification-button"
              aria-label="Xem thông báo"
              onClick={openNotifications}
            >
              <Bell size={21} />
            </button>}
            <button
              className="user-menu"
              onClick={() => setProfile(!profile)}
              aria-expanded={profile}
              aria-label="Tài khoản"
            >
              <div className="user-info">
                <strong>{user.fullName}</strong>
                <span>{workspace ? ROLE[user.role] : user.userCode || ROLE[user.role]}</span>
              </div>
              <DemoMark />
              <ChevronDown size={16} />
            </button>
            {profile && (
              <div className="profile-dropdown">
                <strong>{user.fullName}</strong>
                <span>{user.email}</span>
                {ownProfile && (user.role === "STUDENT" ? <>
                  <span>MSSV · {ownProfile.studentCode}</span>
                  {ownProfile.classCode && <span>Lớp · {ownProfile.classCode}</span>}
                  {ownProfile.majorName && <span>Ngành · {ownProfile.majorName}</span>}
                </> : <>
                  {ownProfile.officialCode && <span>Mã giảng viên · {ownProfile.officialCode}</span>}
                  {ownProfile.facultyName && <span>Khoa · {ownProfile.facultyName}</span>}
                  {ownProfile.academicTitle && <span>Học hàm · {ownProfile.academicTitle}</span>}
                  {ownProfile.academicDegree && <span>Học vị · {ownProfile.academicDegree}</span>}
                  {ownProfile.originalEmail && <span>Email danh mục · {ownProfile.originalEmail}</span>}
                </>)}
                <span className="role-pill">
                  {ROLE[user.role] || user.role}
                </span>
                <button
                  onClick={() => {
                    setProfile(false);
                    onManualLogout();
                  }}
                >
                  <LogOut size={16} /> Đăng xuất
                </button>
              </div>
            )}
          </div>
        </header>
        <main className="main-content">{children}</main>
        <footer className="app-footer">
          <span>StudentHub Demo © {new Date().getFullYear()}</span>
          <span>Mô phỏng học tập · Không phải hệ thống UET chính thức</span>
        </footer>
      </div>
      {notices !== null && (
        <Modal title="Thông báo của bạn" onClose={() => setNotices(null)}>
          {notificationBusy ? (
            <Loading />
          ) : notificationError ? (
            <p className="error-text">{notificationError}</p>
          ) : notices.length ? (
            <div className="notification-list workspace-notices">
              {notices.map((n) => (
                <div className="notification-item" key={n.id}>
                  <div className="notification-item-icon">
                    <Bell size={18} />
                  </div>
                  <div>
                    <p>{n.message || n.body || n.title}</p>
                    <small>{formatDateTime(n.createdAt)}</small>
                    {n.requestId && (
                      <Link
                        to={staff ? `/handovers?requestId=${n.requestId}` : `/requests/${n.requestId}`}
                        onClick={() => setNotices(null)}
                      >
                        Xem yêu cầu <ChevronRight size={13} />
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Empty
              title="Bạn đã xem hết thông báo"
              description="Kết quả xác nhận và xét duyệt sẽ xuất hiện ở đây."
            />
          )}
        </Modal>
      )}
    </div>
  );
}
