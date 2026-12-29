import React, { useState } from "react";
import { TrendingUp, ArrowUpRight } from "lucide-react";
import { semesterGrades } from "./sampleAcademics";

const points = semesterGrades.map(([label, grade], i) => ({
  label,
  grade,
  x: 50 + i * 42,
  y: 253 - grade * 58,
}));
const line = points.reduce((path, p, i) => {
  if (!i) return `M ${p.x} ${p.y}`;
  const prev = points[i - 1],
    mid = (prev.x + p.x) / 2;
  return path + ` C ${mid} ${prev.y}, ${mid} ${p.y}, ${p.x} ${p.y}`;
}, "");

export default function SemesterChart({ openGrades }) {
  const [selected, setSelected] = useState(null);
  return (
    <section className="academic-panel grade-panel">
      <header>
        <h2>
          <TrendingUp />
          Điểm GPA theo học kỳ
        </h2>
        <button className="grade-estimate" onClick={openGrades}>
          Ước tính <ArrowUpRight />
        </button>
      </header>
      <div className="grade-plot">
        <svg
          viewBox="0 0 278 331"
          aria-label="Biểu đồ GPA minh họa theo học kỳ"
        >
          <defs>
            <linearGradient id="semester-fill" x2="0" y2="1">
              <stop stopColor="#76a6ff" stopOpacity=".52" />
              <stop offset="100%" stopColor="#76a6ff" stopOpacity="0" />
            </linearGradient>
          </defs>
          {Array.from({ length: 9 }, (_, i) => (
            <g key={i}>
              <line
                x1="49"
                x2="260"
                y1={253 - i * 29}
                y2={253 - i * 29}
                stroke="#e6ebef"
              />
              <text x="38" y={257 - i * 29} textAnchor="end">
                {i ? (i / 2).toFixed(1) : "0"}
              </text>
            </g>
          ))}
          <path d="M49 21 V253 H260" fill="none" stroke="#cbd1d8" />
          <path d={line + " V253 H50 Z"} fill="url(#semester-fill)" />
          <path d={line} fill="none" stroke="#3981ff" strokeWidth="3.5" />
          {points.map((p) => (
            <g key={p.label}>
              <text
                transform={`translate(${p.x + 3} 274) rotate(-38)`}
                textAnchor="end"
              >
                {p.label}
              </text>
              <g
                className="grade-point"
                role="button"
                tabIndex={0}
                aria-label={p.label + ": " + p.grade}
                aria-pressed={selected === p}
                onClick={() => setSelected(p)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelected(p);
                  }
                }}
              >
                <circle cx={p.x} cy={p.y} r="14" fill="transparent" />
                <circle
                  cx={p.x}
                  cy={p.y}
                  r="5.6"
                  fill={selected === p ? "#3981ff" : "white"}
                  stroke="#3981ff"
                  strokeWidth="2"
                />
              </g>
            </g>
          ))}
        </svg>
        <p aria-live="polite">
          {selected
            ? selected.label +
              " · GPA minh họa " +
              selected.grade.toFixed(2) +
              "/4"
            : "Nhấn vào một điểm trên biểu đồ để xem chi tiết học kỳ"}
        </p>
      </div>
    </section>
  );
}
