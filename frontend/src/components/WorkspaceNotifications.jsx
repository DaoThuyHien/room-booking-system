import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, ChevronRight } from "lucide-react";
import { Empty, ErrorBox, Loading, Modal, PageHeading } from "./UI";
import { api, formatDateTime, items } from "../lib/api";
import "./Workspace.css";

function noticeLink(role, row) {
  if (row.returnSessionId) return ["/returns/" + row.returnSessionId, "Xem hồ sơ trả phòng"];
  if (role === "LECTURE_STAFF" || (role === "PDT" && row.handover)) {
    const path = row.roomUse ? "/room-use" : "/handovers";
    return [path + "?requestId=" + row.requestId, row.roomUse ? "Xem lượt sử dụng" : "Xem lượt bàn giao"];
  }
  return ["/requests/" + row.requestId, "Xem yêu cầu"];
}

export default function WorkspaceNotifications({ role, page = false }) {
  const [open, setOpen] = useState(false);
  const [notices, setNotices] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(null);
  const refresh = useCallback(async (signal) => {
    try {
      setNotices(items(await api("/notifications", { signal })));
      setError("");
    } catch (failure) {
      if (!signal?.aborted) setError(failure.message);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const reload = () => refresh(controller.signal);
    const timer = setInterval(reload, 15000);
    reload();
    window.addEventListener("focus", reload);
    window.addEventListener("workspace-notices-read", reload);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", reload);
      window.removeEventListener("workspace-notices-read", reload);
    };
  }, [refresh]);
  async function markRead(id) {
    setBusy(id);
    try {
      await api(`/notifications/${id}/read`, { method: "POST" });
      setNotices(current => current.map(row => row.id === id ? { ...row, read: true } : row));
      window.dispatchEvent(new Event("workspace-notices-read"));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(null);
    }
  }
  const unread = notices?.filter(row => !row.read).length ?? 0;
  const content = (open || page) && <>
    <ErrorBox error={error} onRetry={() => refresh()} />
    {!notices ? (!error && <Loading />) : notices.length ? (
      <div className="notification-list workspace-notices">
        {notices.map(row => (
          <article className={`notification-item ${row.read ? "" : "workspace-unread"}`} key={row.id}>
            <div className="notification-item-icon"><Bell size={18} /></div>
            <div>
              <p>{row.message}</p>
              <small>{formatDateTime(row.createdAt)} · {row.read ? "Đã đọc" : "Chưa đọc"}</small>
              <div className="workspace-notice-actions">
                {row.requestId && <Link to={noticeLink(role, row)[0]} onClick={() => setOpen(false)}>
                  {noticeLink(role, row)[1]} <ChevronRight size={13} />
                </Link>}
                {!row.read && <button type="button" className="button button-secondary button-small"
                  disabled={busy !== null} onClick={() => markRead(row.id)}>Đánh dấu đã đọc</button>}
              </div>
            </div>
          </article>
        ))}
      </div>
    ) : <Empty title="Chưa có thông báo nghiệp vụ" />}
  </>;
  if (page) return <>
    <PageHeading title="Thông báo" description={`${unread} thông báo chưa đọc`} />
    <section className="panel create-panel">{content}</section>
  </>;
  return <>
    <button className="notification-button workspace-bell" onClick={() => { setOpen(true); refresh(); }}
      aria-label={`Xem thông báo · ${unread} chưa đọc`}>
      <Bell size={21} />
      {unread > 0 && <span aria-hidden="true">{unread > 99 ? "99+" : unread}</span>}
    </button>
    {open && <Modal title="Thông báo của bạn" onClose={() => setOpen(false)}>{content}</Modal>}
  </>;
}
