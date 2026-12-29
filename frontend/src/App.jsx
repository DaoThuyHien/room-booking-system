import React, { useCallback, useEffect, useLayoutEffect, useState } from "react";
import {
  Navigate,
  Route,
  Routes,
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
  useParams,
} from "react-router-dom";
import { Construction, ArrowLeft, Building2 } from "lucide-react";
import Shell from "./components/Shell";
import RoomEquipment from "./pages/RoomEquipment";
import RoomManagement from "./components/RoomManagement";
import ReturnsPage from "./pages/ReturnsPage";
import QuickDemoOutbox from "./pages/QuickDemoOutbox";
import { Toast, Loading, PageHeading, Empty } from "./components/UI";
import Login from "./pages/Login";
import RoleDashboard from "./pages/RoleDashboard";
import WorkspaceNotifications from "./components/WorkspaceNotifications";
import TimetableConflicts from "./components/TimetableConflicts";
import Overview from "./pages/Overview";
import HandoverPage from "./pages/HandoverPage";
import StaffRoomSchedule from "./pages/StaffRoomSchedule";
import CreateRequest from "./pages/CreateRequest";
import Requests from "./pages/Requests";
import RequestDetail from "./pages/RequestDetail";
import { api, TOKEN_KEY } from "./lib/api";
function confirmationLocation(location) {
  const match = /^\/(requests|confirm)\/(\d+)$/.exec(location.pathname);
  if (!match && location.pathname !== "/confirm") return null;
  const query = new URLSearchParams(location.search);
  const id = match?.[2] || query.get("requestId") || query.get("id");
  const token = new URLSearchParams(location.hash.slice(1)).get("token") ||
    query.get("token") || query.get("confirmationToken");
  if (!/^\d+$/.test(id || "") || !token) return null;
  return { id, pathname: "/requests/" + id, hash: "#token=" + encodeURIComponent(token) };
}

export default function App() {
  const [session, setSession] = useState(null),
    [booting, setBooting] = useState(!!localStorage.getItem(TOKEN_KEY)),
    [toast, setToast] = useState("");
  const [quickDemo, setQuickDemo] = useState(false);
  const location = useLocation();
  const confirmation = confirmationLocation(location);
  const confirmationId = confirmation?.id;
  const confirmationHash = confirmation?.hash;
  const normalizeConfirmation = confirmation && (location.pathname !== confirmation.pathname ||
    location.search || location.hash !== confirmationHash);
  const [checkedRecipient, setCheckedRecipient] = useState(null);
  const sessionToken = session?.token;
  const operator = ["PDT", "LECTURE_STAFF"].includes(session?.user.role);
  const navigate = useNavigate();
  const endSession = useCallback(() => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (token)
      fetch("/api/auth/logout", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    localStorage.removeItem(TOKEN_KEY);
    setCheckedRecipient(null);
    setSession(null);
  }, []);
  function logoutManually() {
    endSession();
    setToast("");
    navigate("/login", { replace: true, state: null });
  }
  function notify(message) {
    setToast(message);
  }
  const expireSession = useCallback(() => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (session && token && token !== session.token) {
      // Another tab has already signed in again. Revalidate its current session.
      window.location.reload();
      return;
    }
    if (!session && !token) return;
    endSession();
    setToast("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
    if (location.pathname !== "/login") {
      const { pathname, search, hash } = location;
      navigate("/login", {
        replace: true,
        state: { afterLogin: { pathname, search, hash } },
      });
    }
  }, [location, endSession, navigate, session]);

  useEffect(() => {
    window.addEventListener("session-expired", expireSession);
    return () => window.removeEventListener("session-expired", expireSession);
  }, [expireSession]);

  useEffect(() => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) return;
    let active = true;
    api("/auth/me")
      .then(({ sessionDeadline, ...user }) => {
        if (active && localStorage.getItem(TOKEN_KEY) === token) setSession({ user, sessionDeadline, token });
      })
      .catch(() => {
        if (active && localStorage.getItem(TOKEN_KEY) === token) endSession();
      })
      .finally(() => {
        if (active) setBooting(false);
      });
    return () => {
      active = false;
    };
  }, [endSession]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 6000);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = `${location.pathname.includes("create-request") ? "Tạo yêu cầu" : location.pathname.includes("requests") ? "Danh sách yêu cầu" : "StudentHub"} · StudentHub Demo`;
  }, [location.pathname]);
  useEffect(() => {
    if (!session) { setQuickDemo(false); return; }
    const controller = new AbortController();
    api("/time-policy", { signal: controller.signal }).then(policy => {
      if (!controller.signal.aborted) setQuickDemo(policy.quickDemo === true);
    }).catch(() => {});
    return () => controller.abort();
  }, [session]);
  useEffect(() => {
    if (!operator || !sessionToken) return;
    const controller = new AbortController();
    async function refreshOperator() {
      if (document.visibilityState !== "visible") return;
      try {
        const { sessionDeadline, ...user } = await api("/auth/me", { signal: controller.signal });
        if (!controller.signal.aborted && user.role !== session.user.role)
          setSession({ user, sessionDeadline, token: sessionToken });
      } catch { /* The shared API handler handles expiry. */ }
    }
    const timer = setInterval(refreshOperator, 5 * 60_000);
    window.addEventListener("focus", refreshOperator);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", refreshOperator);
    };
  }, [operator, sessionToken, session?.user.role]);
  const recipientKey = confirmationId && sessionToken && !normalizeConfirmation
    ? confirmationId + ":" + sessionToken + confirmationHash : null;
  useLayoutEffect(() => {
    setCheckedRecipient(null);
    if (!recipientKey) return;
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && localStorage.getItem(TOKEN_KEY) === sessionToken;
    api("/requests/" + confirmationId + "/confirmation-recipient", { signal: controller.signal })
      .then(() => {
        if (current()) setCheckedRecipient({ key: recipientKey });
      })
      .catch(error => {
        if (!current()) return;
        if (error.status === 403) {
          endSession();
          setToast("Vui lòng đăng nhập bằng tài khoản được phân công xác nhận.");
        } else if (error.status !== 401) setCheckedRecipient({ key: recipientKey, error: error.message });
      });
    return () => controller.abort();
  }, [recipientKey, confirmationId, sessionToken, endSession]);
  if (normalizeConfirmation)
    return <Navigate replace to={{ pathname: confirmation.pathname, hash: confirmationHash }} />;
  if (booting)
    return (
      <div className="boot-screen">
        <div className="boot-logo">
          <Building2 size={30} />
        </div>
        <h2>StudentHub</h2>
        <Loading text="Đang xác thực phiên đăng nhập…" />
      </div>
    );
  if (!session)
    return (
      <>
        <Login
          onLogin={(user, sessionDeadline, token) => {
            setSession({ user, sessionDeadline, token });
            setToast(
              "Đăng nhập thành công. Chào mừng bạn đến với StudentHub Demo!",
            );
          }}
        />
        <Toast message={toast} close={() => setToast("")} />
      </>
    );
  if (recipientKey && checkedRecipient?.key !== recipientKey) return <Loading text="Đang kiểm tra quyền xác nhận…" />;
  if (recipientKey && checkedRecipient?.error) return <Empty title={checkedRecipient.error}>
    <button type="button" className="button button-secondary" onClick={() => window.location.reload()}>Thử lại</button>
  </Empty>;
  const { user, sessionDeadline } = session;
  return (
    <>
      <Shell
        user={user}
        onManualLogout={logoutManually}
        sessionDeadline={operator ? null : sessionDeadline}
        quickDemo={quickDemo}
        onSessionExpired={expireSession}
      >
        <Routes>
          <Route path="/" element={user.role === "STUDENT" ? <Overview user={user} /> : <RoleDashboard user={user} />} />
          {user.role !== "STUDENT" && <Route path="/notifications" element={<WorkspaceNotifications page role={user.role} />} />}
          {quickDemo && ["ADVISOR", "CLUB_MANAGER"].includes(user.role) &&
            <Route path="/demo-outbox" element={<QuickDemoOutbox />} />}
          {["PDT", "LECTURE_STAFF"].includes(user.role) && <>
            <Route path="/room-equipment" element={<RoomManagement role={user.role}><RoomEquipment role={user.role} /></RoomManagement>} />
            <Route path="/room-schedule" element={<RoomManagement role={user.role}><StaffRoomSchedule role={user.role} /></RoomManagement>} />
            <Route path="/handovers" element={<RoomManagement role={user.role}><HandoverPage key={location.search} user={user} /></RoomManagement>} />
            <Route path="/handovers/:id" element={<RoomManagement role={user.role}><HandoverPage user={user} /></RoomManagement>} />
            <Route path="/room-use" element={<RoomManagement role={user.role}><HandoverPage key={location.search} user={user} usage /></RoomManagement>} />
            <Route path="/room-use/:id" element={<RoomManagement role={user.role}><HandoverPage user={user} usage /></RoomManagement>} />
            <Route path="/returns/:id" element={<RoomManagement role={user.role}><ReturnsPage role={user.role} /></RoomManagement>} />
          </>}
          {user.role === "LECTURE_STAFF" && <Route path="/returns" element={<RoomManagement role={user.role}><ReturnsPage role={user.role} /></RoomManagement>} />}
          {user.role === "PDT" && <Route path="/conflicts" element={<RoomManagement role={user.role}>
            <PageHeading title="Xử lý xung đột" /><TimetableConflicts />
          </RoomManagement>} />}
          <Route path="/login" element={<Navigate to={location.state?.afterLogin || "/"} replace />} />
          {user.role !== "LECTURE_STAFF" && <>
            <Route path="/create-request" element={user.role === "STUDENT" ? <CreateRequest user={user} notify={notify} /> : <Navigate to="/requests" replace />} />
            <Route path="/requests" element={user.role === "PDT" ? <RoomManagement role={user.role}>
              <Requests key={location.search} user={user} />
            </RoomManagement> : <Requests key={user.role === "STUDENT" ? undefined : location.search} user={user} />} />
            <Route path="/requests/:id" element={user.role === "PDT" ? <RoomManagement role={user.role}>
              <RequestDetail user={user} notify={notify} />
            </RoomManagement> : <RequestDetail user={user} notify={notify} />} />
            <Route path="/confirm" element={<ConfirmRedirect />} />
            <Route path="/confirm/:id" element={<ConfirmRedirect />} />
          </>}
          {user.role === "STUDENT" && <>
            <Route path="/handovers" element={<StudentHandoverRedirect />} />
            <Route path="/handovers/:id" element={<StudentHandoverRedirect />} />
            <Route path="/illustration" element={<Illustration />} />
          </>}
          <Route path="*" element={user.role === "LECTURE_STAFF" ? <Navigate to="/" replace /> : <NotFound />} />
        </Routes>
      </Shell>
      <Toast message={toast} close={() => setToast("")} />
    </>
  );
}
function StudentHandoverRedirect() {
  const [params] = useSearchParams();
  const { id } = useParams();
  const [result, setResult] = useState(null);
  const request = params.get("requestId");
  useEffect(() => {
    if (!id || request) return;
    const controller = new AbortController();
    api("/handovers/" + encodeURIComponent(id), { signal: controller.signal })
      .then(row => setResult({ id, request: row.requestId }))
      .catch(error => { if (!controller.signal.aborted) setResult({ id, error: error.message }); });
    return () => controller.abort();
  }, [id, request]);
  if (/^\d+$/.test(request || "")) return <Navigate to={`/requests/${request}#room-handover`} replace />;
  if (!id) return <Navigate to="/requests" replace />;
  if (result?.id === id && result.request) return <Navigate to={`/requests/${result.request}#room-handover-${encodeURIComponent(id)}`} replace />;
  if (result?.id === id && result.error) return <NotFound />;
  return <Loading />;
}

function ConfirmRedirect() {
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const route = useParams();
  const id = route.id || params.get("requestId") || params.get("id");
  const token = new URLSearchParams(hash.slice(1)).get("token") ||
    params.get("token") || params.get("confirmationToken") || "";
  return <Navigate replace to={id ? {
    pathname: `/requests/${id}`,
    hash: token ? "#token=" + encodeURIComponent(token) : "",
  } : "/requests"} />;
}

function Illustration() {
  const [params] = useSearchParams();
  const title = params.get("title") || "Chức năng minh họa";
  return (
    <>
      <PageHeading
        eyebrow="Không gian sinh viên"
        title={title}
        description="Giao diện minh họa theo cấu trúc StudentHub."
      />
      <section className="panel illustration-panel">
        <div className="illustration-icon">
          <Construction size={43} />
        </div>
        <h2>Chức năng sẽ được phát triển sau</h2>
        <Link className="button button-primary" to="/requests">
          Theo dõi yêu cầu mượn phòng
        </Link>
        <Link className="text-link" to="/">
          <ArrowLeft size={15} />
          Về trang tổng quát
        </Link>
      </section>
    </>
  );
}
function NotFound() {
  return (
    <section className="panel">
      <Empty
        title="Không tìm thấy trang"
        description="Đường dẫn bạn truy cập chưa tồn tại trong StudentHub Demo."
      >
        <Link to="/" className="button button-primary">
          Về trang tổng quát
        </Link>
      </Empty>
    </section>
  );
}
