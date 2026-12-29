import React, { useRef, useState } from "react";
import { CalendarDays } from "lucide-react";

export const displayDay = value => value ? value.split("-").reverse().join("/") : "";

export default function DayField({ id, label, value, onChange, required = false }) {
  const calendar = useRef(null);
  const canOpenCalendar = typeof HTMLInputElement.prototype.showPicker === "function";
  const calendarLabel = "Mở lịch chọn " + label.toLowerCase();
  const [draft, setDraft] = useState(null);
  const [invalid, setInvalid] = useState(false);
  function change(text) {
    setDraft(text);
    setInvalid(false);
    if (!text && !required) {
      onChange("");
      return;
    }
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
    if (!match || match[3] === "0000") return;
    const day = [match[3], match[2], match[1]].join("-");
    const value = new Date(day + "T00:00:00Z");
    if (Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === day) onChange(day);
  }
  const selected = displayDay(value);
  return <div className="day-field">
    <label htmlFor={id}>{label}</label>
    <div className="day-field-input">
      <input id={id} type="text" value={draft ?? selected} placeholder="dd/mm/yyyy"
        onChange={event => change(event.target.value)} maxLength={10}
        onBlur={() => { setInvalid(draft !== null && draft !== selected); setDraft(null); }}
        aria-describedby={invalid ? id + "-hint" : undefined} />
      <button className="day-field-calendar" type="button" aria-label={calendarLabel}
        aria-hidden={!canOpenCalendar || undefined} tabIndex={canOpenCalendar ? 0 : -1}
        onClick={() => calendar.current?.showPicker()}>
        <CalendarDays size={18} aria-hidden="true" />
      </button>
      <input ref={calendar} className={canOpenCalendar ? "day-field-native" : "day-field-native day-field-native-fallback"}
        type="date" aria-label={calendarLabel} aria-hidden={canOpenCalendar || undefined}
        tabIndex={canOpenCalendar ? -1 : 0} value={value}
        onChange={event => {
          if (event.target.value || !required) onChange(event.target.value);
          setDraft(null);
          setInvalid(false);
        }} />
    </div>
    {invalid && <small id={id + "-hint"} role="status">Nhập ngày theo định dạng dd/mm/yyyy.</small>}
  </div>;
}
