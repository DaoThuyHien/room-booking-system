package vn.edu.uet.booking;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

@Service
public class RoomUseService {
    public static final String EXTENSION = "room-extension-requested";
    public static final String INCIDENT = "room-incident-reported";
    public static final String RETURN = "room-return-requested";
    public static final String DAY_CLOSED = "room-use-day-closed";

    private static final String SUMMARY = """
        select p.session_id,p.handover_id,p.calendar_id,p.room_id,p.started_at,p.status,p.ended_at,p.return_evidence_missing_at,
               s.start_at,s.end_at original_end_at,c.end_at,c.active,r.name room_name,
               b.id request_id,b.code,b.student_id,b.attendees,b.booking_mode,
               exists(select from booking_sessions later where later.request_id=b.id and later.start_at>s.start_at) has_next_day,
               (select a.opened_at from handover_daily_access a where a.session_id=p.session_id) opened_at
        from room_use_sessions p
        join booking_sessions s on s.id=p.session_id join booking_requests b on b.id=s.request_id
        join room_calendar c on c.id=p.calendar_id join rooms r on r.id=p.room_id
        """;
    private static final Set<String> BORROWER = Set.of("EXTEND", "REPORT", "RETURN");
    private static final Set<String> PDT = Set.of("LOCK", "CLEAR");
    private static final Set<String> STAFF = Set.of("CLASSIFY_MINOR","RESOLVE_MINOR","STOP_UNSAFE",
        "PROPOSE","ACCEPT","DECLINE","NO_REPLACEMENT","HANDOVER_REPLACEMENT","ADD_SAFETY_EVIDENCE");

    public record Command(@NotNull UUID operationId, @NotBlank String type, Long incidentId, Long roomId,
                          Instant endAt, @Size(max=2000) String note, @Size(max=2000) String equipmentCondition,
                          @Valid HandoverService.Inspection inspection,
                          List<@NotBlank @Size(max=ReturnPhoto.MAX_ENCODED_LENGTH) String> photos) {}
    private record Outcome(String status, String message, String event) {}

    private final JdbcTemplate db;
    private final BookingService bookings;
    private final Clock clock;
    private final QuickDemoPolicy timing;
    private final JsonMapper json;

    private final RoomEquipmentService roomEquipment;

    public RoomUseService(JdbcTemplate db, BookingService bookings, Clock clock, JsonMapper json, QuickDemoPolicy timing, RoomEquipmentService roomEquipment) {
        this.roomEquipment=roomEquipment;
        this.db = db;
        this.bookings = bookings;
        this.clock = clock;
        this.timing = timing;
        this.json = json;
    }

    private static Timestamp at(Instant value) {
        return value == null ? null : Timestamp.from(value);
    }
    private void lock() { db.execute("select pg_advisory_xact_lock(71001001)"); }

    void seed(Long handoverId, Instant now) {
        db.query("select p3_seed(?,?)", (rs, row) -> true, handoverId, at(now));
    }

    @org.springframework.scheduling.annotation.Scheduled(fixedDelay=1000,initialDelay=4300)
    @Transactional
    public void reconcile() {
        lock();
        Instant now = clock.instant();
        seed(null, now);
        var due = db.query(SUMMARY+"""
            where p.status='IN_USE' and c.active and c.end_at<=? and b.illustration_key is null
              and (b.booking_mode<>'CONSECUTIVE_DAYS' or not exists(
                  select from booking_sessions later where later.request_id=b.id and later.start_at>s.start_at))
              and not exists(select from room_use_returns existing where existing.session_id=p.session_id)
              and (c.end_at+interval '15 minutes'<=? or not exists(
                  select from email_outbox e where e.delivery_key='p3:return-reminder:'||p.session_id))
            order by c.end_at,p.session_id limit 100 for update of p skip locked
            """,Db.MAP,at(now),at(now));
        for (var row : due) {
            var deadline = new ReturnDeadline(Db.time(row,"endAt"));
            if (deadline.expired(now)) finishWithoutEvidence(row,deadline);
            else remindReturn(row,deadline);
        }
    }

    private void remindReturn(Map<String,Object> row, ReturnDeadline deadline) {
        var date = java.time.format.DateTimeFormatter.ofPattern("HH:mm dd/MM/uuuu").withZone(BookingRules.ZONE);
        String message = "Thời gian sử dụng phòng "+row.get("roomName")+" theo yêu cầu "+row.get("code")+
            " ("+date.format(Db.time(row,"startAt"))+" – "+date.format(deadline.endAt())+") đã kết thúc. "+
            "Vui lòng gửi ảnh minh chứng và thực hiện trả phòng trước "+
            date.format(deadline.evidenceDeadline())+" để không ảnh hưởng đến ca sử dụng tiếp theo.";
        bookings.returnReminder(Db.id(row,"requestId"),Db.id(row,"studentId"),Db.id(row,"sessionId"),message);
    }

    private void finishWithoutEvidence(Map<String,Object> row, ReturnDeadline deadline) {
        long id = Db.id(row,"sessionId");
        Instant closed = deadline.evidenceDeadline();
        db.update("""
            update room_use_sessions set status='COMPLETED',ended_at=?,return_evidence_missing_at=? where session_id=?
            """,at(closed),at(closed),id);
        stopReturnReminder(id);
        record(id,UUID.randomUUID(),null,closed,"RETURN_EVIDENCE_EXPIRED","return-evidence-deadline",
            new Outcome("NO_EVIDENCE","Đã kết thúc – Không gửi minh chứng.",DAY_CLOSED),Map.of(),false);
        db.queryForObject("select mark_booking_completed_if_settled(?,?)",Boolean.class,row.get("requestId"),at(closed));
    }

    private void stopReturnReminder(long session) {
        db.update("""
            update email_outbox set status='BLOCKED',last_error='RETURN_WINDOW_CLOSED'
            where delivery_key=? and status in ('PENDING','FAILED','DEMO_READY','SENDING')
            ""","p3:return-reminder:"+session);
    }

    private void visible(User user, long handoverId) {
        if (user.is("PDT") || user.is("LECTURE_STAFF")) return;
        user.require("STUDENT");
        if (!Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from booking_handovers h join booking_sessions s on s.id=h.session_id
            join booking_requests b on b.id=s.request_id where h.session_id=? and b.student_id=?)
            """, Boolean.class, handoverId, user.id()))) throw ApiException.forbidden();
    }

    public List<Map<String,Object>> list(User user, long handoverId) {
        visible(user, handoverId);
        return db.query(SUMMARY+" where p.handover_id=? order by s.start_at", Db.MAP, handoverId).stream()
            .map(row -> view(row, !user.is("STUDENT"))).toList();
    }

    private Map<String,Object> view(Map<String,Object> row, boolean operator) {
        long id = Db.id(row,"sessionId");
        Instant now = clock.instant();
        row.put("serverTime",now);
        boolean needsEvidence = requiresReturnEvidence(row);
        var deadline = new ReturnDeadline(Db.time(row,"endAt"));
        if (needsEvidence && "IN_USE".equals(row.get("status"))) {
            row.put("returnDeadlineAt",deadline.endAt());
            row.put("evidenceDeadlineAt",deadline.evidenceDeadline());
            row.put("returnOverdue",deadline.overdue(now) && !deadline.expired(now));
        }
        if (timing.enabled()) row.put("maximumEndTime","23:59");
        row.put("incidents", db.query("""
            select i.id,i.status,i.report,i.reported_at,i.inspection,i.response,i.equipment_condition,
                   i.room_id,r.name room_name,i.proposed_room_id,p.name proposed_room,
                   h.locked_at,h.cleared_at,t.handed_over_at,n.name replacement_room,
                   timing.received_at,timing.resolved_at
            from room_use_incidents i join rooms r on r.id=i.room_id
            left join rooms p on p.id=i.proposed_room_id
            left join room_use_safety_holds h on h.incident_id=i.id
            left join room_use_transfers t on t.incident_id=i.id
            left join rooms n on n.id=t.to_room_id
            left join lateral (
                select min(e.occurred_at) filter (where e.kind in ('CLASSIFY_MINOR','STOP_UNSAFE')) received_at,
                       max(e.occurred_at) filter (where e.kind in ('RESOLVE_MINOR','HANDOVER_REPLACEMENT','DECLINE','NO_REPLACEMENT')) resolved_at
                from room_use_events e where e.session_id=i.session_id and e.details->>'incidentId'=i.id::text
                  and e.outcome not in ('REJECTED','REPLACEMENT_CONFLICT')
            ) timing on true where i.session_id=? order by i.id
            """, Db.MAP,id));
        row.put("extensions", db.query("""
            select occurred_at,outcome,details->>'message' message,details->>'previousEndAt' previous_end_at,
                   details->>'requestedEndAt' requested_end_at
            from room_use_events where session_id=? and kind='EXTEND' order by id
            """, Db.MAP,id));
        row.put("return", db.query("""
            select submitted_at, effective_end_at, actual_end_at, incident_id, evidence_note,
                   exists(select from room_use_return_photos p where p.session_id=r.session_id) has_photo
            from room_use_returns r where r.session_id=?
            """, Db.MAP,id).stream().findFirst().orElse(null));
        var equipment=db.query("""
            select device->>'name' name,(device->>'quantity')::int quantity,device->>'condition' condition
            from handover_records h cross join lateral jsonb_array_elements(coalesce((
                select t.inspection->'equipment' from room_use_transfers t
                join room_use_incidents i on i.id=t.incident_id
                where i.session_id=? and t.handed_over_at is not null
                order by t.handed_over_at desc limit 1
            ), (select e.details->'inspection'->'equipment' from handover_events e
                where e.session_id=h.session_id and e.kind='DAILY_OPEN' and e.details->>'dailySessionId'=?::text
                order by occurred_at desc,id desc limit 1
            ), h.inspection->'equipment', '[]'::jsonb)) device
            where h.session_id=?
            """,Db.MAP,id,id,row.get("handoverId"));
        if (operator) row.put("equipment",equipment);
        else row.put("equipmentNames",equipment.stream().map(device -> device.get("name")).toList());
        if (operator) row.put("affectedBookings", db.query("""
            select a.incident_id,b.code,a.request_id,a.start_at,a.end_at
            from room_use_affected_bookings a join room_use_incidents i on i.id=a.incident_id
            join booking_requests b on a.request_id=b.id where i.session_id=? order by a.start_at
            """, Db.MAP,id));
        return row;
    }

    private Map<String,Object> session(long handoverId, long id) {
        return db.query(SUMMARY+" where p.handover_id=? and p.session_id=?", Db.MAP,handoverId,id)
            .stream().findFirst().orElseThrow(() -> new ApiException(404,"ROOM_USE_NOT_FOUND","Không tìm thấy phiên sử dụng."));
    }

    private Map<String,Object> incident(long session, Long id) {
        if (id == null) throw ApiException.bad("INCIDENT_REQUIRED","Chọn sự cố cần xử lý.");
        return db.query("""
            select i.*,h.locked_at,h.cleared_at,h.stopped_at,h.prior_status
            from room_use_incidents i left join room_use_safety_holds h on h.incident_id=i.id
            where i.id=? and i.session_id=?
            """, Db.MAP,id,session).stream().findFirst()
            .orElseThrow(() -> new ApiException(404,"INCIDENT_NOT_FOUND","Không tìm thấy sự cố của phiên này."));
    }

    private void requirePhase(Map<String,Object> row, String... phases) {
        if (!Arrays.asList(phases).contains(row.get("status")))
            throw ApiException.conflict("Trạng thái hiện tại không cho phép thao tác này.");
    }
    private String note(String value, String prompt) {
        if (value == null || value.isBlank()) throw ApiException.bad("ROOM_USE_DETAILS",prompt);
        return value.strip();
    }
    private boolean usable(Map<String,Object> row, Instant now) {
        return "IN_USE".equals(row.get("status")) && Boolean.TRUE.equals(row.get("active"))
            && now.isBefore(Db.time(row,"endAt"));
    }

    @Transactional
    public Map<String,Object> act(User user, long handoverId, long id, Command command) {
        String kind = command.type();
        if (BORROWER.contains(kind)) user.require("STUDENT");
        else if (PDT.contains(kind)) user.require("PDT");
        else if (STAFF.contains(kind)) user.require("LECTURE_STAFF");
        else throw ApiException.bad("ROOM_USE_ACTION","Thao tác sử dụng phòng không hợp lệ.");
        visible(user,handoverId);
        var photos = "RETURN".equals(kind) ? ReturnPhoto.parseAll(command.photos()) : List.<ReturnPhoto>of();
        lock();
        Instant now = clock.instant();
        var row = session(handoverId,id);
        String fingerprint = AuthService.hash(json.writeValueAsString(command));
        var previous = db.query("""
            select actor_id,fingerprint,outcome,details->>'message' message from room_use_events
            where session_id=? and operation_id=?
            """, Db.MAP,id,command.operationId());
        if (!previous.isEmpty()) {
            var event = previous.getFirst();
            if (!Objects.equals(event.get("actorId"),user.id()) || !fingerprint.equals(event.get("fingerprint")))
                throw ApiException.conflict("Mã thao tác đã được dùng với nội dung khác.");
            return Map.of("outcome",event.get("outcome"),"message",event.get("message"));
        }
        var details = new LinkedHashMap<String,Object>();
        details.put("incidentId",command.incidentId());
        details.put("roomId",command.roomId());
        details.put("note",command.note());
        details.put("equipmentCondition",command.equipmentCondition());
        Outcome result = switch (kind) {
            case "EXTEND" -> extend(row,command,now,details);
            case "REPORT" -> report(user,row,command,now,details);
            case "RETURN" -> requestedReturn(user,row,command,now,photos);
            default -> handleIncident(user,row,incident(id,command.incidentId()),command,now,details);
        };
        details.put("message",result.message());
        record(id,command.operationId(),user.id(),now,kind,fingerprint,result,details,row.get("endedAt")!=null);
        notifyOutcome(row,command,result);
        return Map.of("outcome",result.status(),"message",result.message());
    }

    private void record(long id, UUID key, Long actor, Instant now, String kind, String fingerprint,
                        Outcome result, Map<String,?> details, boolean alreadyEnded) {
        db.update("""
            insert into room_use_events(session_id,operation_id,actor_id,occurred_at,kind,fingerprint,
                message_name,outcome,details,handled_at)
            values (?,?,?,?,?,?,?,?,?::jsonb,?)
            """, id,key,actor,at(now),kind,fingerprint,result.event(),result.status(),
            json.writeValueAsString(details),alreadyEnded ? at(now) : null);
    }

    private String unavailable(Map<String,Object> row, long room, Instant start, Instant end) {
        return db.queryForObject("""
            select coalesce(p1_room_reason(r,?,?,?,?::bigint,booking_needs_standard(?)),
                case when exists(select from p1_calendar c where c.active and c.kind='BOOKING'
                    and room_shares_resource(c.room_id,r.id) and c.request_id=? and c.id<>? and
                    c.start_at < ?::timestamptz+interval '15 minutes' and c.occupied_until>?)
                then 'Trùng phiên khác của cùng yêu cầu hoặc khoảng đệm 15 phút.' end,
                case when exists(select from handover_incidents i where room_shares_resource(i.room_id,r.id) and i.resolved_at is null)
                then 'Phòng đang có sự cố bàn giao chưa được xử lý.' end)
            from rooms r where r.id=?
            """, String.class,at(start),at(end),row.get("attendees"),row.get("requestId"),
            row.get("requestId"),row.get("requestId"),row.get("calendarId"),at(end),at(start),room);
    }

    private boolean lockRoom(long room) {
        return !db.queryForList("select id from rooms where id=? for update",Long.class,room).isEmpty();
    }

    private Outcome extend(Map<String,Object> row, Command input, Instant now, Map<String,Object> details) {
        Instant oldEnd = Db.time(row,"endAt");
        Instant newEnd = input.endAt();
        details.put("previousEndAt",oldEnd);
        details.put("requestedEndAt",newEnd);
        if (!usable(row,now)) {
            if (row.get("endedAt") != null) throw ApiException.conflict("Phiên đã kết thúc sử dụng hoặc đã gửi trả phòng.");
            return new Outcome("REJECTED","Chỉ gia hạn khi phòng đang được sử dụng và còn trong giờ đã ghi nhận.",EXTENSION);
        }
        if (newEnd == null || !newEnd.isAfter(oldEnd))
            return new Outcome("REJECTED","Giờ kết thúc mới phải sau giờ kết thúc hiện tại.",EXTENSION);
        LocalDate day=Db.time(row,"startAt").atZone(BookingRules.ZONE).toLocalDate();
        var closing=day.atTime(timing.enabled() ? LocalTime.of(23,59,59) : LocalTime.of(19,0))
            .atZone(BookingRules.ZONE).toInstant();
        if (newEnd.isAfter(closing)) return new Outcome("REJECTED",
            timing.enabled() ? "Chỉ gia hạn trong cùng ngày sử dụng." : "Giờ kết thúc không được vượt quá 19:00.",EXTENSION);
        long room = Db.id(row,"roomId");
        lockRoom(room);
        String reason = unavailable(row,room,oldEnd,newEnd);
        if (reason != null) return new Outcome("REJECTED",reason,EXTENSION);
        db.update("update room_calendar set end_at=?,occupied_until=? where id=?",
            at(newEnd),at(newEnd.plus(Duration.ofMinutes(15))),row.get("calendarId"));
        String time = newEnd.atZone(BookingRules.ZONE)
            .format(java.time.format.DateTimeFormatter.ofPattern("HH:mm dd/MM/uuuu"));
        return new Outcome("ACCEPTED","Đã gia hạn đến "+time+".",EXTENSION);
    }

    private Outcome report(User user, Map<String,Object> row, Command command, Instant now, Map<String,Object> details) {
        requirePhase(row,"IN_USE");
        String report = note(command.note(),"Mô tả sự cố cần nhân viên kiểm tra.");
        Long id = db.queryForObject("""
            insert into room_use_incidents(session_id,room_id,reported_by,reported_at,report,status)
            values (?,?,?,?,?,'REPORTED') returning id
            """,Long.class,row.get("sessionId"),row.get("roomId"),user.id(),at(now),report);
        details.put("incidentId",id);
        return new Outcome("REPORTED","Đã gửi báo cáo sự cố đến nhân viên trực.",INCIDENT);
    }

    private Outcome requestedReturn(User user, Map<String,Object> row, Command command, Instant now,
                                    List<ReturnPhoto> photos) {
        if (row.get("returnEvidenceMissingAt") != null
                || new ReturnDeadline(Db.time(row,"endAt")).expired(now))
            throw ApiException.conflict("Đã hết hạn gửi ảnh minh chứng và trả phòng trực tuyến.");
        requirePhase(row,"IN_USE");
        if (!requiresReturnEvidence(row))
            throw ApiException.conflict("Phiên giữa ngày được đóng và kiểm tra bởi nhân viên. Chỉ trả phòng trực tuyến ở phiên cuối.");
        createReturn(user,row,now,now,null,command.note(),photos);
        return new Outcome("RETURN_PENDING_INSPECTION","Đã gửi yêu cầu trả phòng. Nhân viên sẽ kiểm tra phòng và thiết bị.",RETURN);
    }

    private boolean requiresReturnEvidence(Map<String,Object> row) {
        return !"CONSECUTIVE_DAYS".equals(row.get("bookingMode")) || !Boolean.TRUE.equals(row.get("hasNextDay"));
    }

    private void createReturn(User user, Map<String,Object> row, Instant now, Instant actualEnd, Long incident,
                              String evidence, List<ReturnPhoto> photos) {
        db.update("""
            insert into room_use_returns(session_id,room_id,actor_id,submitted_at,effective_end_at,actual_end_at,
                incident_id,evidence_note) values (?,?,?,?,?,?,?,?)
            """,row.get("sessionId"),row.get("roomId"),user.id(),at(now),at(Db.time(row,"endAt")),at(actualEnd),
            incident,evidence);
        for (int i=0; i<photos.size(); i++) {
            var photo=photos.get(i);
            db.update("insert into room_use_return_photos(session_id,position,media_type,photo) values (?,?,?,?)",
                row.get("sessionId"),i+1,photo.mediaType(),photo.bytes());
        }
        db.update("update room_use_sessions set status='RETURN_PENDING_INSPECTION',ended_at=? where session_id=?",
            at(actualEnd),row.get("sessionId"));
        stopReturnReminder(Db.id(row,"sessionId"));
    }

    private Outcome handleIncident(User user, Map<String,Object> row, Map<String,Object> incident, Command command,
                                   Instant now, Map<String,Object> details) {
        long id = Db.id(incident,"id");
        return switch (command.type()) {
            case "CLASSIFY_MINOR" -> {
                requirePhase(incident,"REPORTED");
                db.update("update room_use_incidents set status='MINOR',inspection=?,equipment_condition=? where id=?",
                    note(command.note(),"Ghi kết quả kiểm tra thực tế."),command.equipmentCondition(),id);
                yield incidentOutcome("MINOR","Đã ghi nhận sự cố nhỏ.");
            }
            case "RESOLVE_MINOR" -> {
                requirePhase(incident,"MINOR");
                db.update("update room_use_incidents set status='RESOLVED',response=?,equipment_condition=? where id=?",
                    note(command.note(),"Ghi kết quả xử lý hoặc đơn vị hỗ trợ."),
                    note(command.equipmentCondition(),"Ghi tình trạng thiết bị sau xử lý."),id);
                yield incidentOutcome("RESOLVED","Đã cập nhật kết quả xử lý sự cố.");
            }
            case "STOP_UNSAFE" -> stop(row,incident,command,now);
            case "LOCK" -> formalLock(row,incident,command,now);
            case "CLEAR" -> clear(incident,command,now);
            case "PROPOSE" -> {
                requirePhase(incident,"LOCKED","PROPOSED");
                if (command.roomId() == null || candidates(row,incident,now).stream()
                        .noneMatch(room -> Objects.equals(room.get("id"),command.roomId())))
                    throw ApiException.conflict("Phòng đề xuất không còn phù hợp.");
                db.update("update room_use_incidents set status='PROPOSED',proposed_room_id=? where id=?",command.roomId(),id);
                yield incidentOutcome("PROPOSED","Đã ghi nhận phòng thay thế được đề xuất.");
            }
            case "ACCEPT" -> accept(row,incident,command,now);
            case "DECLINE" -> {
                requirePhase(incident,"PROPOSED");
                assertProposal(incident,command);
                yield finishEarly(user,row,incident,command,now);
            }
            case "NO_REPLACEMENT" -> {
                requirePhase(incident,"LOCKED","PROPOSED","AWAITING_HANDOVER");
                if ("AWAITING_HANDOVER".equals(incident.get("status"))) {
                    var reserved = Db.id(incident,"proposedRoomId");
                    Instant end = Db.time(row,"endAt");
                    if (now.isBefore(end) && unavailable(row,reserved,now,end)==null)
                        throw ApiException.conflict("Phòng đã giữ vẫn phù hợp để bàn giao.");
                    revertReservation(row,incident);
                    row.put("roomId",incident.get("roomId"));
                }
                if (!candidates(row,incident,now).isEmpty())
                    throw ApiException.conflict("Vẫn còn phòng phù hợp. Hãy đề xuất hoặc ghi nhận ý kiến người mượn.");
                yield finishEarly(user,row,incident,command,now);
            }
            case "HANDOVER_REPLACEMENT" -> replaceHandover(user,row,incident,command,now);
            case "ADD_SAFETY_EVIDENCE" -> {
                int changed = db.update("""
                    update room_use_returns set evidence_note=? where session_id=? and incident_id=?
                    """,note(command.note(),"Ghi biên bản hoặc dẫn chiếu minh chứng khi đã an toàn."),row.get("sessionId"),id);
                if (changed != 1) throw ApiException.conflict("Phiên chưa được chuyển sang trả phòng theo ngoại lệ an toàn.");
                yield incidentOutcome("EVIDENCE_RECORDED","Đã bổ sung biên bản hoặc minh chứng thay thế.");
            }
            default -> throw new IllegalStateException("Unexpected incident action");
        };
    }

    private Outcome incidentOutcome(String status, String text) { return new Outcome(status,text,INCIDENT); }

    private Outcome stop(Map<String,Object> row, Map<String,Object> incident, Command command, Instant now) {
        requirePhase(row,"IN_USE");
        requirePhase(incident,"REPORTED","MINOR");
        long id = Db.id(incident,"id"), room = Db.id(row,"roomId");
        if (Db.id(incident,"roomId") != room)
            throw ApiException.conflict("Báo cáo thuộc phòng đã sử dụng trước đó.");
        lockRoom(room);
        String response = note(command.note(),"Ghi việc dừng sử dụng và biện pháp ứng phó ban đầu.");
        int held = db.update("""
            insert into room_use_safety_holds(incident_id,room_id,prior_status,stopped_at)
            select ?,id,status,? from rooms where id=? on conflict do nothing
            """,id,at(now),room);
        if (held != 1) throw ApiException.conflict("Phòng đã có sự cố an toàn đang được xử lý.");
        db.update("""
            update room_use_incidents set status='STOPPED',inspection=coalesce(inspection,?),response=?,equipment_condition=?
            where id=?
            """,response,response,command.equipmentCondition(),id);
        db.update("update room_use_sessions set status='SUSPENDED' where session_id=?",row.get("sessionId"));
        updateAffected(row,id,room,now);
        return incidentOutcome("STOPPED","Đã dừng sử dụng phòng, chặn bàn giao và báo Phòng Đào tạo.");
    }

    private Outcome formalLock(Map<String,Object> row, Map<String,Object> incident, Command command, Instant now) {
        requirePhase(incident,"STOPPED");
        long id = Db.id(incident,"id"), room = Db.id(incident,"roomId");
        note(command.note(),"Ghi lý do khóa và phương án phối hợp.");
        lockRoom(room);
        db.update("update rooms set status='LOCKED' where id=?",room);
        db.update("update room_use_safety_holds set locked_at=? where incident_id=?",at(now),id);
        db.update("update room_use_incidents set status='LOCKED' where id=?",id);
        updateAffected(row,id,room,now);
        return incidentOutcome("LOCKED","Phòng đã được khóa do sự cố an toàn.");
    }

    private void updateAffected(Map<String,Object> row, long incident, long room, Instant now) {
        var affected = db.query("""
            insert into room_use_affected_bookings(incident_id,calendar_id,request_id,start_at,end_at)
            select ?,id,request_id,start_at,end_at from room_calendar
            where room_shares_resource(room_id,?) and active and kind='BOOKING' and id<>? and end_at>?
            on conflict do nothing returning request_id,calendar_id
            """,Db.MAP,incident,room,row.get("calendarId"),at(now));
        for (var booking : affected) {
            long request = Db.id(booking,"requestId");
            String message = "Lịch mượn tại phòng "+row.get("roomName")+" cần phối hợp do sự cố an toàn.";
            noticeRoles(request,"Lịch bị ảnh hưởng",message,"p3:affected:"+incident+":"+booking.get("calendarId"),
                "PDT","LECTURE_STAFF");
        }
    }

    private Outcome clear(Map<String,Object> incident, Command command, Instant now) {
        requirePhase(incident,"RELOCATED","ENDED_EARLY");
        if (incident.get("lockedAt")==null || incident.get("clearedAt")!=null)
            throw ApiException.conflict("Phòng chưa được khóa hoặc đã được mở lại.");
        note(command.note(),"Ghi kết quả xác nhận phòng đủ điều kiện an toàn.");
        long room = Db.id(incident,"roomId");
        lockRoom(room);
        db.update("update room_use_safety_holds set cleared_at=? where incident_id=?",at(now),incident.get("id"));
        db.update("""
            update rooms set status=? where id=? and status='LOCKED'
            and not exists(select from operator_room_locks x where x.room_id=rooms.id and x.unlocked_at is null)
            """,incident.get("priorStatus"),room);
        return incidentOutcome("SAFETY_CLEARED","Đã xác nhận an toàn và gỡ khóa do sự cố này.");
    }

    public List<Map<String,Object>> replacements(User user, long handoverId, long id, long incidentId) {
        user.require("LECTURE_STAFF");
        var row = session(handoverId,id);
        var incident = incident(id,incidentId);
        requirePhase(incident,"LOCKED","PROPOSED");
        return candidates(row,incident,clock.instant());
    }

    private List<Map<String,Object>> candidates(Map<String,Object> row, Map<String,Object> incident, Instant now) {
        Instant end = Db.time(row,"endAt");
        if (!now.isBefore(end)) return List.of();
        return db.query("""
            select r.id,r.name,r.capacity,r.building from rooms r
            where r.id<>? and p1_room_reason(r,?,?,?,?::bigint,booking_needs_standard(?)) is null
              and not exists(select from p1_calendar c where c.active and c.kind='BOOKING'
                        and room_shares_resource(c.room_id,r.id) and c.request_id=? and c.id<>?
                        and c.start_at<?::timestamptz+interval '15 minutes' and c.occupied_until>?)
              and not exists(select from handover_incidents i where room_shares_resource(i.room_id,r.id) and i.resolved_at is null)
              and not p3_uninspected_use(r.id,?,?)
            order by r.capacity,r.floor_no nulls last,r.building,r.name,r.id
            """,Db.MAP,incident.get("roomId"),at(now),at(end),row.get("attendees"),row.get("requestId"),
            row.get("requestId"),row.get("requestId"),row.get("calendarId"),at(end),at(now),row.get("sessionId"),at(now));
    }

    private void assertProposal(Map<String,Object> incident, Command command) {
        if (command.roomId() == null || !Objects.equals(command.roomId(),incident.get("proposedRoomId")))
            throw ApiException.conflict("Phòng đề xuất đã thay đổi.");
    }

    private Outcome accept(Map<String,Object> row, Map<String,Object> incident, Command command, Instant now) {
        requirePhase(row,"SUSPENDED");
        requirePhase(incident,"PROPOSED");
        assertProposal(incident,command);
        String decision = note(command.note(),"Ghi nhận ý kiến thực tế của người mượn.");
        long room = command.roomId(), id = Db.id(incident,"id");
        lockRoom(room);
        if (candidates(row,incident,now).stream().noneMatch(item -> Objects.equals(item.get("id"),room))) {
            db.update("update room_use_incidents set status='LOCKED',proposed_room_id=null where id=?",id);
            return incidentOutcome("REPLACEMENT_CONFLICT","Phòng đề xuất không còn phù hợp. Hãy tìm phòng khác.");
        }
        db.update("""
            insert into room_use_transfers(incident_id,from_room_id,to_room_id,reserved_at,old_occupancy_start_at)
            select ?,room_id,?,?,occupancy_start_at from room_calendar where id=?
            """,id,room,at(now),row.get("calendarId"));
        db.update("update room_calendar set room_id=?,occupancy_start_at=? where id=?",
            room,at(now),row.get("calendarId"));
        db.update("update room_use_sessions set status='AWAITING_HANDOVER' where session_id=?",row.get("sessionId"));
        db.update("update room_use_incidents set status='AWAITING_HANDOVER',response=? where id=?",decision,id);
        return incidentOutcome("AWAITING_HANDOVER","Đã giữ phòng thay thế, chờ nhân viên kiểm tra và bàn giao.");
    }

    private Outcome replaceHandover(User user, Map<String,Object> row, Map<String,Object> incident, Command command, Instant now) {
        requirePhase(row,"AWAITING_HANDOVER");
        requirePhase(incident,"AWAITING_HANDOVER");
        assertProposal(incident,command);
        long room = command.roomId(), id = Db.id(incident,"id");
        var check = command.inspection();
        HandoverService.Inspection.requireReady(check);
        lockRoom(room);
        Instant end = Db.time(row,"endAt");
        if (!now.isBefore(end) || unavailable(row,room,now,end)!=null || uninspected(room,Db.id(row,"sessionId"),now)) {
            revertReservation(row,incident);
            return incidentOutcome("REPLACEMENT_CONFLICT","Phòng thay thế không thể bàn giao. Hãy kiểm tra phương án khác.");
        }
        db.update("update room_use_sessions set status='IN_USE',room_id=? where session_id=?",room,row.get("sessionId"));
        db.update("update room_use_incidents set status='RELOCATED' where id=?",id);
        db.update("""
            update room_use_transfers set handed_over_at=?,staff_id=?,inspection=?::jsonb where incident_id=?
            """,at(now),user.id(),roomEquipment.handoverSnapshot(room,check,json),id);
        return incidentOutcome("RELOCATED","Đã bàn giao phòng thay thế. Người mượn có thể tiếp tục sử dụng.");
    }

    private void revertReservation(Map<String,Object> row, Map<String,Object> incident) {
        lockRoom(Db.id(incident,"roomId"));
        db.update("""
            update room_calendar c set room_id=t.from_room_id,occupancy_start_at=t.old_occupancy_start_at
            from room_use_transfers t where c.id=? and t.incident_id=?
            """,row.get("calendarId"),incident.get("id"));
        db.update("delete from room_use_transfers where incident_id=? and handed_over_at is null",incident.get("id"));
        db.update("update room_use_sessions set status='SUSPENDED' where session_id=?",row.get("sessionId"));
        db.update("update room_use_incidents set status='LOCKED',proposed_room_id=null where id=?",incident.get("id"));
    }

    private Outcome finishEarly(User user, Map<String,Object> row, Map<String,Object> incident, Command command, Instant now) {
        String reason = note(command.note(),"Ghi lý do kết thúc sử dụng sớm.");
        db.update("update room_use_incidents set status='ENDED_EARLY',response=? where id=?",reason,incident.get("id"));
        createReturn(user,row,now,Db.time(incident,"stoppedAt"),Db.id(incident,"id"),null,List.of());
        return new Outcome("RETURN_PENDING_INSPECTION",
            "Đã ghi nhận dừng sử dụng do sự cố an toàn và chuyển sang chờ kiểm tra trả phòng.",RETURN);
    }

    boolean uninspected(long room, long session, Instant now) {
        return Boolean.TRUE.equals(db.queryForObject("select p3_uninspected_use(?,?,?)",Boolean.class,room,session,at(now)));
    }

    void closeDay(User user, long id, Instant now, String detail) {
        var use = db.query("select status,end_at from room_use_sessions p join room_calendar c on c.id=p.calendar_id where p.session_id=?",
            Db.MAP,id);
        if (use.isEmpty()) return;
        requirePhase(use.getFirst(),"IN_USE");
        if (now.isBefore(Db.time(use.getFirst(),"endAt"))) throw ApiException.conflict("Phiên sử dụng vẫn còn thời gian.");
        if (!Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from booking_sessions s join booking_sessions later on later.request_id=s.request_id
                and later.start_at>s.start_at where s.id=?)
            """,Boolean.class,id))) throw ApiException.conflict("Phiên cuối cần gửi yêu cầu trả phòng.");
        db.update("update room_use_sessions set status='DAILY_CLOSED',ended_at=? where session_id=?",at(now),id);
        record(id,UUID.randomUUID(),user.id(),now,"DAILY_CLOSE","p2-daily-close",
            new Outcome("DAILY_CLOSED","Đã đóng và kiểm tra phòng cuối ngày.",DAY_CLOSED),Map.of("note",detail),false);
    }

    private void notifyOutcome(Map<String,Object> row, Command command, Outcome result) {
        long request = Db.id(row,"requestId");
        String key = "p3:"+row.get("sessionId")+":"+command.operationId();
        String message = row.get("code")+" · "+result.message();
        String subject = switch (command.type()) {
            case "EXTEND" -> "Kết quả gia hạn sử dụng phòng";
            case "RETURN", "DECLINE", "NO_REPLACEMENT" -> "Tiếp nhận trả phòng";
            default -> "Cập nhật sử dụng phòng";
        };
        boolean earlyEnding = Set.of("DECLINE","NO_REPLACEMENT").contains(command.type()) &&
            "RETURN_PENDING_INSPECTION".equals(result.status());
        if (!Set.of("REPORT","CLASSIFY_MINOR","ADD_SAFETY_EVIDENCE","CLEAR").contains(command.type()))
            bookings.handoverNotice(request,Db.id(row,"studentId"),subject,
                earlyEnding ? message+" Lý do: "+command.note().strip() : message,key+":student",earlyEnding);
        switch (command.type()) {
            case "REPORT" -> noticeRoles(request,"Báo cáo sự cố",message,key,"LECTURE_STAFF");
            case "STOP_UNSAFE" -> noticeRoles(request,"Sự cố an toàn",message,key,"PDT","LECTURE_STAFF");
            case "LOCK" -> noticeRoles(request,"Phòng đã khóa",message,key,"LECTURE_STAFF");
            case "RETURN", "DECLINE", "NO_REPLACEMENT" -> {
                String priority = Boolean.TRUE.equals(db.queryForObject("""
                    select exists(select from p1_calendar c where c.active and room_shares_resource(c.room_id,?) and c.id<>?
                        and c.start_at>=? and c.start_at<=?::timestamptz+interval '15 minutes')
                    """,Boolean.class,row.get("roomId"),row.get("calendarId"),at(Db.time(row,"endAt")),at(Db.time(row,"endAt"))))
                    ? " Có ca tiếp theo, cần ưu tiên kiểm tra phòng." : "";
                noticeRoles(request,subject,message+priority,key,"LECTURE_STAFF");
            }
            default -> { }
        }
    }

    private void noticeRoles(long request, String subject, String message, String key, String... roles) {
        for (String role : roles) {
            var users = db.queryForList("select id from users where active and role=?",Long.class,role);
            for (long recipient : users) bookings.handoverNotice(request,recipient,subject,message,key+":"+recipient);
        }
    }
}
