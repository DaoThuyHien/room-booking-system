import React, { useState } from "react";
import AcademicDashboard from "../components/dashboard/AcademicDashboard";
import {
  CalendarDays,
  BookOpen,
  TrendingUp,
  Award,
  Star,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

export default function Overview({ user }) {
  const [slide, setSlide] = useState(0);
  const academicStats = [
    {
      label: "Điểm trung bình (hệ 4)",
      value: "3.4",
      icon: TrendingUp,
      color: "blue",
    },
    { label: "Tín chỉ tích lũy", value: 76, icon: BookOpen, color: "purple" },
    { label: "Môn hoàn thành", value: 24, icon: Award, color: "green" },
    { label: "Môn kỳ này", value: 6, icon: CalendarDays, color: "lime" },
  ];
  const slides = [
    [
      "Chúc mừng năm học mới " + new Date().getFullYear(),
      "Khám phá những cơ hội học tập và phát triển mới",
    ],
    ["Hoạt động sinh viên", "Khám phá các hoạt động của lớp và câu lạc bộ"],
  ];
  const changeSlide = (delta) =>
    setSlide((index) => (index + delta + slides.length) % slides.length);
  return (
    <div className="overview-page">
      <section
        className={"overview-banner slide-" + slide}
        aria-labelledby="overview-title"
      >
        <button
          className="slide-prev"
          aria-label="Ảnh trước"
          onClick={() => changeSlide(-1)}
        >
          <ChevronLeft />
        </button>
        <span className="overview-banner-label">
          <Star size={17} /> UET - University of Engineering &amp; Technology
        </span>
        <h1 id="overview-title">{slides[slide][0]}</h1>
        <p>{slides[slide][1]}</p>
        <button
          className="slide-next"
          aria-label="Ảnh tiếp theo"
          onClick={() => changeSlide(1)}
        >
          <ChevronRight />
        </button>
        <div className="slide-picker">
          {slides.map(([title], index) => (
            <button
              key={title}
              aria-label={title}
              aria-pressed={index === slide}
              onClick={() => setSlide(index)}
            />
          ))}
        </div>
      </section>
      <div className="stat-grid">
        {academicStats.map(({ label, value, icon: Icon, color }) => (
          <div className={`stat-card stat-${color}`} key={label}>
            <div>
              <span>{label}</span>
              <strong>{value}</strong>
            </div>
            <div className="stat-icon">
              <Icon size={25} />
            </div>
          </div>
        ))}
      </div>
      <AcademicDashboard user={user} />
    </div>
  );
}
