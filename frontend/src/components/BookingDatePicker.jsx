import React, { useEffect, useId, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { pad, parseDay, earliestStart, vietnamDay } from "../lib/bookingTime";
import "./BookingDateTimePicker.css";

export default function BookingDatePicker({
  id,
  label,
  value,
  onChange,
  allowed,
  anchor,
  disabled,
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState("");
  const wrapper = useRef(null),
    trigger = useRef(null);
  const popupId = useId();
  useEffect(() => {
    if (!open) return;
    function outside(event) {
      if (!wrapper.current?.contains(event.target)) setOpen(false);
    }
    function key(event) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  function show() {
    setMonth(
      (value || anchor || vietnamDay(earliestStart(Date.now()))).slice(0, 7),
    );
    setOpen(!open);
  }
  const first = Number.isFinite(parseDay(`${month}-01`))
    ? new Date(`${month}-01T00:00:00Z`)
    : new Date(`${vietnamDay(Date.now()).slice(0, 7)}-01T00:00:00Z`);
  const offset = (first.getUTCDay() + 6) % 7;
  const total = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  ).getUTCDate();
  function moveMonth(delta) {
    const next = new Date(
      Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + delta, 1),
    );
    setMonth(next.toISOString().slice(0, 7));
  }
  return (
    <div ref={wrapper} className="booking-datetime">
      <label htmlFor={id}>
        {label} <span className="required">*</span>
      </label>
      <div className="booking-datetime-input">
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="YYYY-MM-DD"
          autoComplete="off"
          aria-invalid={!!value && !allowed(value)}
          disabled={disabled}
          required
        />
        <button
          ref={trigger}
          type="button"
          aria-label={`Chọn ${label.toLowerCase()}`}
          aria-expanded={open}
          aria-controls={popupId}
          onClick={show}
          disabled={disabled}
        >
          <CalendarDays size={18} />
        </button>
      </div>
      {open && (
        <div
          id={popupId}
          role="dialog"
          aria-label={`Chọn ${label.toLowerCase()}`}
          className="booking-datetime-popup"
        >
          <div className="booking-calendar-title">
            <button
              type="button"
              onClick={() => moveMonth(-1)}
              aria-label="Tháng trước"
            >
              <ChevronLeft size={18} />
            </button>
            <strong>
              Tháng {first.getUTCMonth() + 1}/{first.getUTCFullYear()}
            </strong>
            <button
              type="button"
              onClick={() => moveMonth(1)}
              aria-label="Tháng sau"
            >
              <ChevronRight size={18} />
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                trigger.current?.focus();
              }}
              aria-label="Đóng bộ chọn"
            >
              <X size={17} />
            </button>
          </div>
          <div
            className="booking-calendar-grid"
            role="group"
            aria-label="Ngày sử dụng phòng"
          >
            {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((name) => (
              <span className="booking-weekday" key={name}>
                {name}
              </span>
            ))}
            {Array.from({ length: offset }, (_, i) => (
              <span key={`blank-${i}`} />
            ))}
            {Array.from({ length: total }, (_, i) => {
              const date = `${first.toISOString().slice(0, 7)}-${pad(i + 1)}`;
              const selectable = allowed(date);
              return (
                <button
                  key={date}
                  type="button"
                  data-date={date}
                  disabled={!selectable}
                  aria-label={date}
                  aria-pressed={value === date}
                  onClick={() => {
                    if (allowed(date)) onChange(date);
                    setOpen(false);
                    trigger.current?.focus();
                  }}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
