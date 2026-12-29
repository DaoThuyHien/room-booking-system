import React from "react";
import { AlertCircle, Check, Clock3, Circle } from "lucide-react";
import { formatDateTime } from "../lib/api";

import { studentProgressStages } from "../lib/studentOutcome";
const latest = (rows, field) => rows.length && rows.every(row => row[field])
  ? rows.reduce((date, row) => Date.parse(row[field]) > Date.parse(date) ? row[field] : date, rows[0][field])
  : null;

export default function StudentProgress({ request, rows, confirmedAt, approvedAt, level1, outcome }) {
  const { status, completedAt } = request;
  const confirmed = !!confirmedAt || level1?.approved === true || ["PENDING_REVIEW", "CONFLICT", "APPROVED"].includes(status) || !!approvedAt;
  const approved = !!approvedAt || status === "APPROVED";
  const omitted = new Set(outcome.notices.filter(item => item.sessionId && item.step === 3).map(item => item.sessionId));
  const relevant = rows.filter(row => !omitted.has(row.sessionId));
  const received = latest(relevant, "handedOverAt");
  const started = latest(relevant, "startedAt");
  const returned = latest(relevant, "submittedAt");
  const done = [!!request.createdAt, confirmed, approved, !!received, !!started, !!returned, !!completedAt];
  const dates = [request.createdAt, confirmedAt, approvedAt, received, started, returned, completedAt];
  const { stopped, early } = outcome;
  const halted = !!stopped && !completedAt;
  const unsuccessful = halted ? stopped.step : early?.step;
  const current = halted ? stopped.step ?? done.indexOf(false) : done.indexOf(false);
  if (unsuccessful != null) dates[unsuccessful] = (halted ? stopped.at : early?.at) || dates[unsuccessful];
  return <section className="panel progress-panel student-progress">
    <div className="panel-heading"><h2>Tiến trình xử lý</h2></div>
    <ol className="progress-steps">
      {studentProgressStages.map((title, index) => {
        const active = index === current;
        const failed = index === unsuccessful;
        const complete = done[index] && !failed && !(halted && index >= current);
        return <li key={title} aria-current={active ? "step" : undefined}
          className={`progress-step ${complete ? "complete" : ""} ${failed ? "stopped" : active && !halted ? "current" : ""}`}>
          <div className="progress-node" aria-hidden="true">
            {failed ? <AlertCircle size={18} /> : complete ? <Check size={18} /> : active && !halted ? <Clock3 size={18} /> : <Circle size={12} />}
          </div>
          <div><strong>{title}</strong><small>
            {failed ? "Không thành công" : complete ? "Đã hoàn thành" : active && !halted ? "Đang xử lý" : "Chưa thực hiện"}
            {(failed || complete || (active && !halted)) && dates[index] && <time dateTime={dates[index]}>{formatDateTime(dates[index])}</time>}
          </small></div>
        </li>;
      })}
    </ol>
  </section>;
}
