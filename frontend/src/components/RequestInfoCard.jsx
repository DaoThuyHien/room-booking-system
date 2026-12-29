import React from "react";
import { formatDate, formatDateTime, formatTime } from "../lib/api";

export function RequestInfoCard({ title, icon: Icon, className = "", children, ...props }) {
  return <section className={`panel detail-info ${className}`.trim()} {...props}>
    <div className="panel-heading"><h2><Icon size={20} aria-hidden="true" />{title}</h2></div>
    {children}
  </section>;
}

export function InfoField({ icon: Icon, label, value }) {
  return <div className="info-field">
    <Icon size={19} aria-hidden="true" />
    <div><span>{label}</span><strong>{value || "—"}</strong></div>
  </div>;
}

export function timeRange(start, end) {
  if (!start || !end) return "—";
  if (formatDate(start) === formatDate(end)) return formatTime(start) + "–" + formatTime(end);
  return formatDateTime(start) + " – " + formatDateTime(end);
}
