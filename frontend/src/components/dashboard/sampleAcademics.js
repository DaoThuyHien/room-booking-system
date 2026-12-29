// Academic fixtures are local to the dashboard. Weekday keys use Sunday = 0.
const courses = [
  {
    name: "Cơ sở dữ liệu",
    teacher: "Nguyễn An Minh",
    code: "DEMO-CS201",
    start: "09:00",
    end: "11:30",
    room: "B-203",
    mode: "Lý thuyết",
  },
  {
    name: "Lập trình ứng dụng",
    teacher: "Lê Hà Anh",
    code: "DEMO-CS204",
    start: "13:00",
    end: "15:30",
    room: "LAB-02",
    mode: "Thực hành",
  },
  {
    name: "Mạng máy tính",
    teacher: "Trần Minh Khôi",
    code: "DEMO-CS210",
    start: "07:30",
    end: "09:30",
    room: "B-305",
    mode: "Lý thuyết",
  },
];
const week = [[], [0], [1], [2], [0, 1], [2], [1]];
export function lessonsFor(date) {
  if (!date) return [];
  const day = new Date(date + "T12:00:00Z").getUTCDay();
  return (week[day] || []).map((index) => courses[index]);
}
export const vietnamDate = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(
    new Date(),
  );
export function lessonStatus(date, lesson) {
  const now = Date.now();
  if (now >= Date.parse(date + "T" + lesson.end + ":00+07:00"))
    return "Hoàn thành";
  if (now >= Date.parse(date + "T" + lesson.start + ":00+07:00"))
    return "Đang học";
  return "Sắp học";
}
export const semesterGrades = [
  ["HK1 24-25", 3.15],
  ["HK2 24-25", 3.05],
  ["HK phụ 24-25", 3.7],
  ["HK1 25-26", 3.25],
  ["HK2 25-26", 3.6],
  ["HK phụ 25-26", 3.85],
];
export const news = [
  [
    "Thông báo đăng ký xét học bổng khuyến khích học tập học kỳ I",
    "23/11/2026",
    "Bản tin mẫu giới thiệu các bước chuẩn bị bảng điểm và hồ sơ xét học bổng.",
  ],
  [
    "Chương trình học bổng dành cho sinh viên công nghệ",
    "21/11/2026",
    "Buổi giới thiệu minh họa nội dung học bổng và cách chuẩn bị thư giới thiệu.",
  ],
  [
    "Hướng dẫn tìm hiểu chính sách miễn giảm học phí trong năm học",
    "19/11/2026",
    "Tài liệu minh họa các nhóm đối tượng và giấy tờ thường dùng khi tìm hiểu chính sách.",
  ],
  [
    "Kế hoạch sinh hoạt học thuật và hỗ trợ học tập của khoa",
    "18/11/2026",
    "Ví dụ về buổi trao đổi cùng cố vấn để xây dựng kế hoạch học tập cho học kỳ tiếp theo.",
  ],
  [
    "Giới thiệu hoạt động hỗ trợ sinh viên trong học kỳ I",
    "16/11/2026",
    "Bản tin mẫu về hoạt động học nhóm, tư vấn và chia sẻ tài liệu học tập.",
  ],
];
