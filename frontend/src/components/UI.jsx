import React, { useEffect, useRef } from "react";
import {
  AlertCircle,
  CheckCircle2,
  LoaderCircle,
  X,
  ChevronRight,
  Inbox,
} from "lucide-react";
import { Link } from "react-router-dom";
import { STATUS } from "../lib/api";
export function DemoMark() {
  return (
    <img className="uet-seal" src="/uet-mark.png" alt="Trường Đại học Công nghệ" />
  );
}
export function Brand() {
  return (
    <div className="brand">
      <DemoMark />
      <div>
        <strong>StudentHub</strong>
      </div>
    </div>
  );
}
export function StatusBadge({ status, tone: customTone }) {
  const [label, tone] = STATUS[status] || [status || "Đang cập nhật", "gray"];
  return (
    <span className={`badge badge-${customTone || tone}`}>
      <span />
      {label}
    </span>
  );
}
export function Loading({ text = "Đang tải dữ liệu…" }) {
  return (
    <div className="loading">
      <LoaderCircle className="spin" size={24} />
      <span>{text}</span>
    </div>
  );
}
export function ErrorBox({ error, onRetry }) {
  return error ? (
    <div className="alert alert-error" role="alert">
      <AlertCircle size={20} />
      <div>
        <strong>Không thể hoàn tất yêu cầu</strong>
        <p>{typeof error === "string" ? error : error.message}</p>
        {onRetry && (
          <button type="button" className="text-button" onClick={onRetry}>
            Thử lại
          </button>
        )}
      </div>
    </div>
  ) : null;
}
export function Notice({ children, title, tone = "info", icon }) {
  return (
    <div className={`alert alert-${tone}`}>
      {icon || <AlertCircle size={20} />}
      <div>
        {title && <strong>{title}</strong>}
        <div>{children}</div>
      </div>
    </div>
  );
}
export function PageHeading({ eyebrow, title, description, action }) {
  return (
    <>
      <div className="breadcrumb">
        <Link to="/">StudentHub</Link>
        <ChevronRight size={13} />
        <span>{eyebrow || "Thủ tục hành chính"}</span>
      </div>
      <div className="page-heading">
        <div>
          <h1>{title}</h1>
          {description && <p>{description}</p>}
        </div>
        {action}
      </div>
    </>
  );
}
export function Empty({
  title = "Chưa có yêu cầu nào",
  description,
  children,
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Inbox size={30} />
      </div>
      <h3>{title}</h3>
      <p>{description || "Các yêu cầu của bạn sẽ được hiển thị tại đây."}</p>
      {children}
    </div>
  );
}
export function Modal({ title, children, onClose, wide, className = "" }) {
  const panel = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement;
    const onKey = (e) => {
      if (e.key === "Escape") close.current();
      if (e.key === "Tab") {
        const elements = panel.current?.querySelectorAll(
          'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]',
        );
        if (!elements?.length) return;
        const first = elements[0],
          last = elements[elements.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    panel.current
      ?.querySelector("button, input, textarea, select, a[href]")
      ?.focus();
    document.addEventListener("keydown", onKey);
    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = scroll;
      previous?.focus?.();
    };
  }, []);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <section
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`modal ${wide ? "modal-wide" : ""}${className ? " " + className : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-heading">
          <h2>{title}</h2>
          <button className="icon-button" aria-label="Đóng" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
export function SubmitButton({ busy, children, ...props }) {
  return (
    <button
      className="button button-primary"
      disabled={busy || props.disabled}
      {...props}
    >
      {busy ? <LoaderCircle className="spin" size={17} /> : null}
      {children}
    </button>
  );
}
export function Toast({ message, close }) {
  return message ? (
    <div role="status" className="toast">
      <CheckCircle2 size={21} />
      <span>{message}</span>
      <button aria-label="Đóng thông báo" onClick={close}>
        <X size={17} />
      </button>
    </div>
  ) : null;
}
