export const studentProgressStages = ["Đăng ký", "Xác nhận cấp 1", "PĐT xét duyệt", "Nhận phòng", "Sử dụng phòng", "Trả phòng", "Hoàn tất"];

const sessionTypes = {
  STUDENT_CANCELLED: ["Sinh viên đã hủy", "Sinh viên đã hủy lượt sử dụng", 3],
  PDT_CANCELLED: ["PĐT hủy lịch", "Lý do hủy lịch", 3],
  NO_SHOW: ["Không nhận phòng đúng hạn", "Không nhận phòng đúng hạn", 3],
  HANDOVER_FAILED: ["Không bàn giao được phòng", "Lý do không bàn giao được phòng", 3],
  ENDED_EARLY: ["Kết thúc sử dụng sớm", "Lý do kết thúc sử dụng sớm", 4],
};

function humanActor(event) {
  return event?.performedByUser === false || event?.actorName === "Hệ thống Camunda" ? null : event?.actorName;
}

function requestOutcome(row) {
  const history = row.history || [];
  const audit = (...actions) => history.findLast(event => actions.includes(event.action));
  const decision = level => row.approvals?.find(item => item.level === level && item.approved === false);
  const signer = { CLASS: "CVHT", CLUB: "Chủ nhiệm CLB", OTHER: "Giảng viên" }[row.organizationType];
  function outcome(label, title, step, event, at, stage = studentProgressStages[step]) {
    return { label, title, step, stage, reason: event?.reason, actor: humanActor(event), at: event?.createdAt || at };
  }
  if (row.status === "REJECTED") {
    if (row.reviewRejectedConflict)
      return outcome("Xung đột lịch", "Xung đột lịch khi xét duyệt", 2, decision(2) || audit("REVIEW_REJECTED_CONFLICT"));
    if (row.levelTwoApproved === false)
      return outcome("PĐT từ chối", "Lý do yêu cầu bị từ chối", 2, decision(2) || audit("REVIEW_REJECTED"));
    if (row.levelOneApproved === false)
      return outcome(signer ? signer + " từ chối" : "Từ chối ở cấp 1", "Lý do yêu cầu bị từ chối", 1,
        decision(1) || audit("CONFIRM_REJECTED"), null, signer ? "Xác nhận cấp 1 – " + signer : studentProgressStages[1]);
    return outcome("Yêu cầu bị từ chối", "Lý do yêu cầu bị từ chối", null,
      history.findLast(event => event.toStatus === "REJECTED"), null, "Chưa có dữ liệu về giai đoạn từ chối");
  }
  if (row.status === "EXPIRED")
    return { ...outcome("Quá hạn xác nhận", "Yêu cầu quá hạn xác nhận", 1, audit("CONFIRMATION_EXPIRED")), actor: null };
  if (row.status === "REVIEW_EXPIRED")
    return { ...outcome("Quá hạn xét duyệt", "Yêu cầu quá hạn xét duyệt", 2, audit("REVIEW_EXPIRED"), row.pdtOverdueAt), actor: null };
  if (row.status === "CONFLICT")
    return outcome("Xung đột lịch", "Xung đột lịch khi chốt phòng", 2, audit("FINAL_CHECK_FAILED"));
  if (row.studentCancelledAt) {
    const event = audit("STUDENT_CANCELLED");
    const steps = { SUBMITTING: 0, PENDING_CONFIRMATION: 1, PENDING_REVIEW: 2, APPROVED: 3 };
    const step = steps[event?.fromStatus];
    return { ...outcome("Sinh viên đã hủy", "Sinh viên đã hủy yêu cầu", step, event, row.studentCancelledAt,
      studentProgressStages[step] || "Hủy yêu cầu"), hideReason: true };
  }
  if (row.status === "CANCELLED" && !row.sessionOutcomes?.some(slot => slot.outcome === "PDT_CANCELLED")) {
    const event = history.findLast(item => item.toStatus === "CANCELLED");
    const oldSteps = { SUBMITTING: 0, PENDING_CONFIRMATION: 1, PENDING_REVIEW: 2, APPROVED: 3 };
    const step = oldSteps[event?.fromStatus];
    if (row.replacedByRevision || event?.action === "REPLACED_BY_APPROVED_REVISION")
      return outcome("Đã được thay thế", "Lịch đã được thay thế", step, event, null, "Điều chỉnh yêu cầu");
    return outcome("Đã hủy yêu cầu", "Lý do yêu cầu đã hủy", step, event, null, studentProgressStages[step] || "Hủy yêu cầu");
  }
  if (row.status === "SUPERSEDED")
    return outcome("Đã được thay thế", "Yêu cầu đã được thay thế", null,
      history.findLast(event => event.toStatus === "SUPERSEDED"), null, "Điều chỉnh yêu cầu");
  return null;
}

export function studentOutcomes(row) {
  const slots = (row.sessionOutcomes || []).flatMap(slot => {
    const type = sessionTypes[slot.outcome];
    if (!type) return [];
    const [label, title, step] = type;
    return [{ ...slot, label, title, step, stage: studentProgressStages[step], actor: humanActor(slot),
      hideReason: slot.outcome === "STUDENT_CANCELLED",
      at: slot.outcome === "ENDED_EARLY" ? slot.earlyAt : slot.handoverOutcomeAt }];
  });
  const request = requestOutcome(row);
  const allFailed = row.sessionCount > 0 && slots.length === row.sessionCount &&
    slots.every(slot => slot.step === 3);
  const same = slots.every(slot => slot.outcome === slots[0]?.outcome);
  const summary = row.status === "CANCELLED" && slots.some(slot => slot.outcome === "PDT_CANCELLED") ? "PĐT hủy lịch" :
    allFailed ? (same ? slots[0].label : "Các lượt không thể thực hiện") : null;
  const early = slots.length === 1 && row.sessionCount === 1 && slots[0].outcome === "ENDED_EARLY" ? slots[0] : null;
  const stopped = request || (summary ? slots[0] : null);
  return { notices: [...(request ? [request] : []), ...slots.filter(slot => !row.studentCancelledAt || slot.outcome !== "STUDENT_CANCELLED")], stopped, early,
    label: row.completedAt ? null : request?.label || summary || early?.label || null,
    partial: !summary && slots.length > 0 && !(early && !row.completedAt) };
}
