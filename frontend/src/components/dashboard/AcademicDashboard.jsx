import React, { useState } from "react";
import {
  BookOpen,
  Bell,
  Calendar,
  CheckCircle,
  User,
  MapPin,
  Clock,
  ChevronRight,
  ArrowUpRight,
  Wallet,
  TrendingUp,
  GraduationCap,
  Layers,
  Zap,
} from "lucide-react";
import { Modal } from "../UI";
import SemesterChart from "./SemesterChart";
import {
  lessonsFor,
  lessonStatus,
  vietnamDate,
  semesterGrades,
  news,
} from "./sampleAcademics";
import "./dashboard.css";

function RowMeta({ icon: Icon, children }) {
  return (
    <span className="row-meta">
      <Icon />
      {children}
    </span>
  );
}
function LessonCard({ lesson, date, show }) {
  const status = lessonStatus(date, lesson);
  return (
    <article className="lesson-card">
      <span className="lesson-icon">
        <BookOpen />
      </span>
      <div>
        <div className="lesson-title">
          <strong>{lesson.name}</strong>
          <button onClick={show}>Truy cập lớp học</button>
        </div>
        <div className="lesson-meta">
          <RowMeta icon={User}>{lesson.teacher}</RowMeta>
          <RowMeta icon={Clock}>
            {lesson.start} - {lesson.end}
          </RowMeta>
          <RowMeta icon={MapPin}>{lesson.room}</RowMeta>
        </div>
        <div className="lesson-meta">
          <span
            className={
              "lesson-status " + (status === "Hoàn thành" ? "finished" : "")
            }
          >
            {status}
          </span>
          {lesson.code}
          <span>{lesson.mode === "Thực hành" ? "TH" : "LT"}</span>
        </div>
      </div>
      <div className="lesson-end">
        <ChevronRight />
        {status === "Hoàn thành" && <CheckCircle />}
      </div>
    </article>
  );
}
const services = [
  [
    "Học phí",
    Wallet,
    "blue",
    "Bản demo chưa tích hợp tra cứu và thanh toán học phí.",
  ],
  ["Xem điểm số", TrendingUp, "green"],
  [
    "Tư vấn học vụ",
    GraduationCap,
    "purple",
    "Bản demo chưa hỗ trợ gửi yêu cầu tư vấn học vụ.",
  ],
  [
    "Chương trình đào tạo",
    Layers,
    "orange",
    "Bản demo chưa tích hợp chương trình đào tạo của trường.",
  ],
];
export default function AcademicDashboard({ user }) {
  const today = vietnamDate();
  const [date, setDate] = useState(today);
  const [dialog, setDialog] = useState(null);
  const open = (title, content) => setDialog({ title, content });
  const grades = () =>
    open(
      "Điểm GPA minh họa",
      <dl>
        {semesterGrades.map(([label, grade]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{grade.toFixed(2)} / 4</dd>
          </div>
        ))}
      </dl>,
    );
  const openNews = ([title, published, body]) =>
    open(
      title,
      <>
        <small>Tin tức minh họa · {published}</small>
        <p>{body}</p>
      </>,
    );
  const daily = lessonsFor(today),
    lessons = lessonsFor(date);
  return (
    <div className="academic-grid">
      <div className="academic-column">
        <section className="academic-panel schedule-panel">
          <header>
            <h2>
              <Calendar />
              Lịch học
            </h2>
            <input
              aria-label="Ngày xem lịch học"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            <div className="student-info">
              <User />
              <span>
                {user.userCode || user.fullName}
                <small>Thông tin học tập minh họa</small>
              </span>
            </div>
          </header>
          <div className="lesson-list">
            {lessons.length ? (
              lessons.map((lesson) => (
                <LessonCard
                  key={lesson.code}
                  date={date}
                  lesson={lesson}
                  show={() =>
                    open(
                      lesson.name,
                      <>
                        <p>
                          Lớp minh họa {lesson.code} · {lesson.mode}
                        </p>
                        <p>
                          {lesson.teacher} · {lesson.room} · {lesson.start} –{" "}
                          {lesson.end}
                        </p>
                      </>,
                    )
                  }
                />
              ))
            ) : (
              <p>
                {date
                  ? "Không có lịch học trong ngày đã chọn."
                  : "Chọn ngày để xem lịch học."}
              </p>
            )}
          </div>
        </section>
        <section className="academic-panel news-panel">
          <header>
            <h2>
              <Bell />
              Tin tức &amp; Thông báo
            </h2>
            <button
              onClick={() =>
                open(
                  "Tất cả tin tức minh họa",
                  <ul>
                    {news.map((item) => (
                      <li key={item[0]}>
                        <button onClick={() => openNews(item)}>
                          {item[0]}
                        </button>
                      </li>
                    ))}
                  </ul>,
                )
              }
            >
              Xem tất cả <ArrowUpRight />
            </button>
          </header>
          <div className="news-list">
            {news.map((item) => (
              <button
                key={item[0]}
                onClick={() => openNews(item)}
                className="academic-news"
              >
                <span className="news-logo">
                  <img src="/uet-mark.png" alt="" />
                  <small>Tin tức</small>
                </span>
                <span>
                  <strong>{item[0]}</strong>
                  <RowMeta icon={Clock}>{item[1]}</RowMeta>
                </span>
                <ChevronRight />
              </button>
            ))}
          </div>
        </section>
      </div>
      <div className="academic-column">
        <SemesterChart openGrades={grades} />
        <section className="academic-panel quick-panel">
          <header>
            <h2>
              <Zap />
              Thao tác nhanh
            </h2>
          </header>
          <div>
            {services.map(([label, Icon, tone, notice]) => (
              <button
                key={label}
                onClick={notice ? () => open(label, notice) : grades}
              >
                <span className={"action-icon " + tone}>
                  <Icon />
                </span>
                {label}
              </button>
            ))}
          </div>
        </section>
        <section className="academic-panel today-panel">
          <header>
            <h2>
              <Calendar />
              Lịch học hôm nay
            </h2>
          </header>
          <div>
            {daily.length ? (
              daily.map((lesson) => (
                <article key={lesson.code}>
                  <strong>
                    <BookOpen />
                    {lesson.name}
                  </strong>
                  <span>
                    {lesson.start} - {lesson.end}
                  </span>
                  <p>
                    <MapPin />
                    {lesson.room} ・ {lesson.mode}
                  </p>
                </article>
              ))
            ) : (
              <p>Hôm nay không có lịch học.</p>
            )}
          </div>
        </section>
      </div>
      {dialog && (
        <Modal title={dialog.title} onClose={() => setDialog(null)}>
          <div className="academic-dialog">{dialog.content}</div>
        </Modal>
      )}
    </div>
  );
}
