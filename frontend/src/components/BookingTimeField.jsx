import React from "react";
import { pad } from "../lib/bookingTime";

export default function BookingTimeField({
  label,
  id,
  value,
  onChange,
  bounds,
  disabled,
}) {
  const [hour = "", minute = ""] = value.split(":");
  const enabled = bounds && !disabled;
  const legacy = value.length > 5;
  return (
    <fieldset className="booking-clock-field" disabled={!enabled}>
      <legend>
        {label} <span className="required">*</span>
      </legend>
      <div className="booking-clock-options">
        <select
          id={id + "-hour"}
          aria-label={label + " – giờ"}
          value={hour}
          onChange={(e) => onChange(e.target.value + ":")}
          required
        >
          <option value="">Giờ</option>
          {Array.from({ length: 13 }, (_, i) => i + 7).map((h) => (
            <option
              key={h}
              value={pad(h)}
              disabled={
                !bounds || h * 60 + 59 < bounds[0] || h * 60 > bounds[1]
              }
            >
              {pad(h)}
            </option>
          ))}
        </select>
        <span aria-hidden="true">:</span>
        <select
          id={id + "-minute"}
          aria-label={label + " – phút"}
          value={legacy ? "" : minute}
          disabled={!hour}
          onChange={(e) => onChange(hour + ":" + e.target.value)}
          required
        >
          <option value="">Phút</option>
          {Array.from({ length: 60 }, (_, m) => {
            const t = Number(hour) * 60 + m;
            return (
              <option
                key={m}
                value={pad(m)}
                disabled={!bounds || t < bounds[0] || t > bounds[1]}
              >
                {pad(m)}
              </option>
            );
          })}
        </select>
      </div>
      {legacy && (
        <small className="booking-time-error">
          Giờ đã lưu {value}. Vui lòng chọn lại đến phút.
        </small>
      )}
    </fieldset>
  );
}
