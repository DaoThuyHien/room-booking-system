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
public class HandoverService {
    private static final Set<String> WAITING = Set.of("PENDING","INCIDENT");
    private static final Set<String> SUCCESS = Set.of("HANDED_OVER","IN_USE");
    private static final String SUMMARY = """
        select h.session_id,h.original_room_id,h.opens_at,h.deadline_at,h.status,h.proposed_room_id,
               h.failure_reason,h.ended_at,b.id request_id,b.code,b.student_id,b.attendees,b.booking_mode,
               b.purpose,b.illustration_key,
               exists(select from booking_session_cancellations x where x.session_id=s.id and x.initiated_by_student) student_cancelled,
               u.full_name student_name,u.user_code student_code,coalesce(rep.unit_name,o.name) unit_name,
               s.start_at,s.end_at,b.status booking_status,c.room_id actual_room_id,c.active,
               original.name original_room,actual.name actual_room,proposed.name proposed_room_name,
               a.recipient_user_id authorized_user_id,au.full_name authorized_name,au.user_code authorized_code,
               i.id incident_id,i.detail incident_detail,i.repair_possible,
               record.handed_over_at, milestones.started_at, milestones.submitted_at,
               usage.status use_status,usage.room_name use_room_name,usage.end_at use_end_at,
               usage.start_at use_start_at,usage.session_id use_session_id,
               usage.unresolved_incident,usage.requires_evidence,
               next_day.session_id daily_session_id,next_day.start_at daily_start_at,next_day.end_at daily_end_at
        from booking_handovers h join booking_sessions s on s.id=h.session_id
        join booking_requests b on b.id=s.request_id join users u on u.id=b.student_id
        join organizations o on o.id=b.organization_id
        left join booking_representatives rep on rep.request_id=b.id
        join handover_slots c on c.handover_id=h.session_id and c.session_id=s.id
        join rooms original on original.id=h.original_room_id join rooms actual on actual.id=c.room_id
        left join rooms proposed on proposed.id=h.proposed_room_id
        left join handover_authorizations a on a.session_id=h.session_id left join users au on au.id=a.recipient_user_id
        left join handover_incidents i on i.session_id=h.session_id and i.room_id=c.room_id and i.resolved_at is null
        left join handover_records record on record.session_id=h.session_id
        left join lateral (
            select case when bool_and(r.submitted_at is not null or coalesce(p.status in ('DAILY_CLOSED','COMPLETED'), false))
                        then max(r.submitted_at) end submitted_at,
                   case when count(*)=count(p.started_at) then max(p.started_at) end started_at
            from handover_slots slot
            left join room_use_sessions p on p.session_id=slot.session_id
            left join room_use_returns r on r.session_id=slot.session_id
            where slot.handover_id=h.session_id
        ) milestones on true
        left join lateral (
            select p.status,r.name room_name,uc.end_at,uc.start_at,p.session_id,
                   (b.booking_mode<>'CONSECUTIVE_DAYS' or not exists (
                        select from booking_sessions later where later.request_id=b.id and later.start_at>uc.start_at)) requires_evidence,
                   exists(select from room_use_incidents ri left join room_use_safety_holds hold on hold.incident_id=ri.id
                       where ri.session_id=p.session_id and (ri.status in ('REPORTED','MINOR','STOPPED','LOCKED','PROPOSED','AWAITING_HANDOVER')
                           or (hold.incident_id is not null and hold.cleared_at is null))) unresolved_incident
            from room_use_sessions p
            join rooms r on r.id=p.room_id join room_calendar uc on uc.id=p.calendar_id
            where p.handover_id=h.session_id /* usage_filters */ order by p.started_at desc,p.session_id desc /* usage_limit */
        ) usage on true
        left join lateral (
            select day.session_id,day.start_at,day.end_at from handover_slots day
            where day.handover_id=h.session_id and day.session_id<>h.session_id and day.active
              and b.booking_mode='CONSECUTIVE_DAYS' and h.status in ('HANDED_OVER','IN_USE')
              and not exists(select from handover_daily_access opened where opened.session_id=day.session_id)
              and exists(select from handover_daily_access priorDay where priorDay.session_id=(
                  select prior.session_id from handover_slots prior where prior.handover_id=h.session_id
                    and prior.active and prior.start_at<day.start_at order by prior.start_at desc limit 1
              ) and priorDay.closed_at is not null)
            order by day.start_at limit 1
        ) next_day on true
        """;

    public record Equipment(@NotBlank @Size(max=150) String name, @Min(0) @Max(999) int quantity,
                            @NotBlank @Size(max=500) String condition) {}
    public record Inspection(Boolean identityVerified, Boolean roomEmpty, Boolean roomSafe, Boolean equipmentReady,
                             @Size(max=1000) String roomCondition, @Size(max=2000) String notes,
                             @NotNull @Size(max=50) List<@NotNull @Valid Equipment> equipment) {
        static void requireReady(Inspection check) {
            if (check == null || !Boolean.TRUE.equals(check.identityVerified())
                    || !Boolean.TRUE.equals(check.roomSafe()) || !Boolean.TRUE.equals(check.equipmentReady()))
                throw ApiException.bad("INSPECTION_REQUIRED","Cần kiểm tra người nhận, an toàn phòng và thiết bị.");
        }
    }
    public record Command(@NotNull UUID operationId, @NotBlank String type, Long roomId, Long sessionId,
                          @Size(max=64) String recipientCode, Boolean accepted, Boolean repairPossible,
                          @Size(max=2000) String note, @Valid Inspection inspection) {}

    private final JdbcTemplate db;
    private final BookingService bookings;
    private final RoomUseService roomUse;
    private final Clock clock;
    private final JsonMapper json;

    private final RoomEquipmentService roomEquipment;

    public HandoverService(JdbcTemplate db, BookingService bookings, Clock clock, JsonMapper json, RoomUseService roomUse, RoomEquipmentService roomEquipment) {
        this.roomEquipment=roomEquipment;
        this.db=db;
        this.bookings=bookings;
        this.roomUse=roomUse;
        this.clock=clock;
        this.json=json;
    }

    private String status(Map<String,Object> row) { return (String) row.get("status"); }
    private HandoverWindow window(Map<String,Object> row) {
        Instant deadline = Db.time(row,"deadlineAt");
        if (WAITING.contains(status(row))) deadline = BusinessCalendar.earlier(deadline,
            HandoverWindow.pickupDeadline(Db.time(row,"startAt"),Db.time(row,"endAt")));
        return new HandoverWindow(Db.time(row,"opensAt"),deadline);
    }
    private Timestamp at(Instant time) { return Timestamp.from(time); }
    private void lock() { db.execute("select pg_advisory_xact_lock(71001001)"); }

    private void canRead(User user) {
        if (!user.is("PDT") && !user.is("LECTURE_STAFF") && !user.is("STUDENT")) throw ApiException.forbidden();
    }
    private Map<String,Object> get(long id) {
        return db.query(SUMMARY.replace("/* usage_limit */","limit 1")+" where h.session_id=?",Db.MAP,id).stream().findFirst()
            .orElseThrow(() -> new ApiException(404,"HANDOVER_NOT_FOUND","Không tìm thấy lượt bàn giao."));
    }
    private Map<String,Object> view(Map<String,Object> row, Instant now) {
        row.put("serverTime",now);
        String current=status(row);
        row.put("deadlineAt",window(row).deadlineAt());
        row.put("displayStatus", WAITING.contains(current) && window(row).expired(now) ? "EXPIRING" :
            "PENDING".equals(current) && window(row).contains(now) ? "READY" : current);
        row.put("handoverSuccessful", WAITING.contains(current) ? null : SUCCESS.contains(current));
        row.remove("bookingStatus");
        row.remove("active");
        return row;
    }

    public List<Map<String,Object>> list(User user, LocalDate date, Long roomId, Long requestId, boolean usage, String useStatus) {
        canRead(user);
        var args = new ArrayList<>();
        String filters = " where true ";
        var usageFilters=new StringBuilder();
        Instant now = clock.instant();
        if (usage) {
            if (user.is("STUDENT")) throw ApiException.forbidden();
            if (user.is("PDT")) filters += " and usage.unresolved_incident";
            else filters += " and (usage.status is not null"+(date==null && roomId==null ?
                " or (h.status='HANDED_OVER' and ?<s.start_at)" : "")+")";
            if (date!=null) {
                usageFilters.append(" and (uc.start_at at time zone 'Asia/Ho_Chi_Minh')::date=?");
                args.add(date);
            }
            if (roomId!=null) {
                usageFilters.append("""
                     and (p.room_id=? or exists(select from handover_slots slot where slot.session_id=p.session_id and slot.room_id=?)
                       or exists(select from room_use_incidents i join room_use_transfers t on t.incident_id=i.id
                           where i.session_id=p.session_id and t.handed_over_at is not null and (t.from_room_id=? or t.to_room_id=?)))
                    """);
                for (int i=0;i<4;i++) args.add(roomId);
            }
            if (!user.is("PDT") && date==null && roomId==null) args.add(at(now));
        } else if (!user.is("STUDENT") && requestId==null) {
            filters += " and (h.status not in ('HANDED_OVER','IN_USE') or (next_day.start_at<=? and next_day.end_at>?))";
            args.add(at(now));
            args.add(at(now));
        }
        if (user.is("STUDENT")) {
            filters += " and b.student_id=?";
            args.add(user.id());
        }
        if (!usage && date!=null) {
            if (!user.is("STUDENT") && requestId==null)
                filters += " and (coalesce(next_day.start_at,s.start_at) at time zone 'Asia/Ho_Chi_Minh')::date=?";
            else filters += " and exists (select from handover_slots day where day.handover_id=h.session_id"
                +" and (day.start_at at time zone 'Asia/Ho_Chi_Minh')::date=?)";
            args.add(date);
        }
        if (!usage && roomId!=null) {
            filters += " and (h.original_room_id=? or exists (select from handover_slots slot"
                +" where slot.handover_id=h.session_id and slot.room_id=?))";
            args.add(roomId);
            args.add(roomId);
        }
        if (requestId!=null) {
            filters += " and b.id=?";
            args.add(requestId);
        }
        var rows=db.query(SUMMARY.replace("/* usage_filters */",usageFilters).replace("/* usage_limit */",usage ? "" : "limit 1")+filters
            +(usage ? " order by coalesce(usage.start_at,s.start_at) desc,h.session_id desc" : " order by s.start_at,h.session_id"),Db.MAP,args.toArray());
        var results = new ArrayList<Map<String,Object>>();
        var eligible=new HashMap<Long,Set<Long>>();
        for (var row:rows) {
            if (usage) {
                String queue = usageQueueStatus(row,now);
                if (queue == null || (useStatus != null && !useStatus.isBlank() && !queue.equals(useStatus))) continue;
                row.put("useStatus",queue);
            }
            if (user.is("PDT") && !usage && "APPROVED".equals(row.get("bookingStatus")) && row.get("illustrationKey")==null) {
                var request=Db.id(row,"requestId");
                var sessions=eligible.computeIfAbsent(request,id -> new HashSet<>(bookings.cancellableSessions(id)
                    .stream().map(slot->Db.id(slot,"id")).toList()));
                row.put("scheduleCancellable",sessions.contains(Db.id(row,"sessionId")) ||
                    ("CONSECUTIVE_DAYS".equals(row.get("bookingMode")) && SUCCESS.contains(status(row)) && !sessions.isEmpty()));
            }
            view(row,now);
            if (!usage && requestId==null && !user.is("STUDENT") && SUCCESS.contains(status(row)))
                row.put("displayStatus","DAILY_OPEN");
            results.add(row);
        }
        return results;
    }

    private String usageQueueStatus(Map<String,Object> row, Instant now) {
        String status = (String)row.get("useStatus");
        boolean unresolved = Boolean.TRUE.equals(row.get("unresolvedIncident"));
        if (status == null) return "HANDED_OVER".equals(status(row)) ? "HANDED_OVER" : null;
        if ("IN_USE".equals(status)) {
            if (Boolean.TRUE.equals(row.get("requiresEvidence"))) {
                var deadline = new ReturnDeadline(Db.time(row,"useEndAt"));
                if (deadline.expired(now)) return unresolved ? "INCIDENT_PENDING" : null;
                if (deadline.overdue(now)) return "RETURN_OVERDUE";
            }
            return status;
        }
        if ("SUSPENDED".equals(status) || "AWAITING_HANDOVER".equals(status)) return status;
        return unresolved ? "INCIDENT_PENDING" : null;
    }

    public Map<String,Object> detail(User user,long id) {
        canRead(user);
        var row = get(id);
        if (user.is("STUDENT") && user.id()!=Db.id(row,"studentId")) throw ApiException.forbidden();
        if (user.is("PDT") && "APPROVED".equals(row.get("bookingStatus")) && row.get("illustrationKey")==null) {
            var sessions=bookings.cancellableSessions(Db.id(row,"requestId"));
            row.put("scheduleCancellable",sessions.stream().anyMatch(slot->Db.id(slot,"id")==id) ||
                ("CONSECUTIVE_DAYS".equals(row.get("bookingMode")) && SUCCESS.contains(status(row)) && !sessions.isEmpty()));
        }
        var previous=prior(row,clock.instant());
        row.put("priorCheckRequired", !previous.isEmpty() && !Boolean.TRUE.equals(db.queryForObject(
            "select exists(select from handover_prior_checks where calendar_id=?)",Boolean.class,
            previous.isEmpty()?null:previous.getFirst())));
        row.put("incidents",db.query("""
            select i.id,i.room_id,r.name room_name,i.detail,i.repair_possible,i.resolved_at
            from handover_incidents i join rooms r on r.id=i.room_id where i.session_id=? order by i.id
            """,Db.MAP,id));
        row.put("slots", db.query("""
            select s.session_id,s.room_id,r.name room_name,s.start_at,s.end_at,s.active,
                a.opened_at,a.closed_at
            from handover_slots s join rooms r on r.id=s.room_id left join handover_daily_access a on a.session_id=s.session_id
            where s.handover_id=? order by s.start_at
            """,Db.MAP,id));
        if (!user.is("STUDENT")) row.put("requestSlots",db.query("""
            select s.id session_id,s.start_at,coalesce(c.end_at,s.end_at) end_at,r.name room_name,
                   a.opened_at,a.closed_at,x.cancelled_at,x.initiated_by_student
            from booking_sessions s join booking_requests b on b.id=s.request_id
            left join room_calendar c on c.request_id=s.request_id and c.start_at=s.start_at and c.kind='BOOKING'
            join rooms r on r.id=coalesce(c.room_id,b.room_id)
            left join handover_daily_access a on a.session_id=s.id
            left join booking_session_cancellations x on x.session_id=s.id
            where s.request_id=? order by s.start_at,s.id
            """,Db.MAP,row.get("requestId")));
        if (user.is("LECTURE_STAFF")) row.put("equipmentReference",roomEquipment.handoverReference(Db.id(row,"actualRoomId")));
        row.put("record",db.query("""
            select r.recipient_name,r.actual_room_id,r.handed_over_at,u.full_name staff_name,
                r.inspection::text inspection
            from handover_records r join users u on u.id=r.staff_id where r.session_id=?
            """,Db.MAP,id).stream().findFirst().map(record->{
                var inspection=(tools.jackson.databind.node.ObjectNode)json.readTree((String)record.get("inspection"));
                if (!user.is("LECTURE_STAFF")) inspection.remove("catalogReference");
                record.put("inspection",inspection);
                return record;
            }).orElse(null));
        row.put("events", db.query("""
            select e.kind,e.occurred_at,u.full_name actor_name,e.details::text details
            from handover_events e left join users u on u.id=e.actor_id where e.session_id=? order by e.id
            """,Db.MAP,id).stream().map(event->{
                var data=json.readTree((String)event.get("details"));
                event.put("details",data.get("display"));
                return event;
            }).toList());
        return view(row,clock.instant());
    }

    @Transactional
    public Map<String,Object> mutate(User actor,long id,Command input) {
        if ("AUTHORIZE".equals(input.type())) actor.require("STUDENT");
        else if (!"CLEAR_SAFETY".equals(input.type()) || !actor.is("PDT")) actor.require("LECTURE_STAFF");
        lock();
        var row=get(id);
        Instant instant=clock.instant();
        if (actor.is("STUDENT") && actor.id()!=Db.id(row,"studentId")) throw ApiException.forbidden();
        String key="action:"+input.operationId();
        String fingerprint=AuthService.hash(json.writeValueAsString(input));
        var replay=db.queryForList("""
            select case when actor_id=? then details->>'fingerprint' else '' end from handover_events
            where session_id=? and event_key=?
            """,String.class,actor.id(),id,key);
        if (!replay.isEmpty()) {
            if (!fingerprint.equals(replay.getFirst())) throw ApiException.conflict("Mã thao tác đã được dùng với nội dung khác.");
            return detail(actor,id);
        }

        String text;
        switch (input.type()) {
            case "AUTHORIZE" -> {
                requirePending(row,instant,false);
                if (input.recipientCode()==null || input.recipientCode().isBlank())
                    throw ApiException.bad("RECIPIENT_REQUIRED","Nhập mã người nhận được ủy quyền.");
                var recipient=db.queryForList("select id from users where user_code=? and active and role='STUDENT'",
                    Long.class,input.recipientCode().strip());
                if (recipient.isEmpty()) throw ApiException.bad("INVALID_RECIPIENT","Không tìm thấy tài khoản sinh viên đang hoạt động.");
                db.update("""
                    insert into handover_authorizations values (?,?,?,?)
                    on conflict (session_id) do update set recipient_user_id=excluded.recipient_user_id,
                        authorized_by=excluded.authorized_by,authorized_at=excluded.authorized_at
                    """,id,recipient.getFirst(),actor.id(),at(instant));
                text="Đã ghi nhận ủy quyền cho "+input.recipientCode().strip()+".";
            }
            case "CHECK_PRIOR" -> {
                requirePending(row,instant,true);
                var previous=prior(row,instant);
                if (previous.isEmpty()) throw ApiException.conflict("Không có ca mượn trước còn cần kiểm tra.");
                db.update("insert into handover_prior_checks values (?,?,?,?) on conflict do nothing",
                    previous.getFirst(),actor.id(),at(instant),note(input));
                text="Đã đối chiếu việc trả phòng của ca trước. "+note(input);
            }
            case "RECEIVE" -> text=receive(actor,row,input,instant);
            case "INCIDENT" -> {
                requirePending(row,instant,true);
                if (input.repairPossible()==null) throw ApiException.bad("REPAIR_ASSESSMENT","Cần đánh giá khả năng khắc phục.");
                if (row.get("incidentId")!=null) throw ApiException.conflict("Lượt này đang có sự cố cần xử lý.");
                text=note(input);
                db.update("insert into handover_incidents(session_id,room_id,detail,repair_possible) values (?,?,?,?)",
                    id,Db.id(row,"actualRoomId"),text,input.repairPossible());
                db.update("update booking_handovers set status='INCIDENT',proposed_room_id=null where session_id=?",id);
                notice(row,"Sự cố khi bàn giao","Phát sinh bất thường khi bàn giao "+row.get("code")+". "+text,key,true,true,true);
            }
            case "REASSESS" -> {
                incident(row,instant);
                if (input.repairPossible()==null) throw ApiException.bad("REPAIR_ASSESSMENT","Cần đánh giá lại khả năng khắc phục.");
                text=note(input);
                db.update("update handover_incidents set repair_possible=? where id=?",input.repairPossible(),row.get("incidentId"));
                db.update("update booking_handovers set proposed_room_id=null where session_id=?",id);
            }
            case "ESCALATE" -> {
                incident(row,instant);
                text=note(input);
                notice(row,"Cần phối hợp xử lý bàn giao","Cần phối hợp xử lý bàn giao "+row.get("code")+". "+text,key,true,true,true);
            }
            case "REPAIR" -> {
                incident(row,instant);
                if (!Boolean.TRUE.equals(row.get("repairPossible"))) throw ApiException.conflict("Sự cố đã được đánh giá cần thay phòng.");
                text=note(input);
                clearIncident(Db.id(row,"incidentId"),actor,instant);
                db.update("update booking_handovers set status='PENDING',proposed_room_id=null where session_id=?",id);
            }
            case "CLEAR_SAFETY" -> {
                actor.require("PDT");
                var incidents=db.queryForList("""
                    select id from handover_incidents where session_id=? and room_id=? and resolved_at is null
                    """,Long.class,id,input.roomId());
                if (incidents.isEmpty()) throw ApiException.conflict("Không tìm thấy sự cố đang mở của phòng.");
                text=note(input);
                clearIncident(incidents.getFirst(),actor,instant);
                db.update("""
                    update booking_handovers set status='PENDING',proposed_room_id=null
                    where session_id=? and status='INCIDENT' and exists(
                        select from handover_slots s where s.handover_id=? and s.session_id=? and s.room_id=?)
                    """,id,id,id,input.roomId());
            }
            case "PROPOSE" -> {
                mustReplace(row,instant);
                long room=positive(input.roomId(),"Chọn phòng thay thế.");
                if (alternatives(row,instant).stream().noneMatch(candidate->Db.id(candidate,"id")==room))
                    throw ApiException.conflict("Phòng thay thế không còn phù hợp.");
                db.update("update booking_handovers set proposed_room_id=? where session_id=?",room,id);
                text="Đề xuất phòng "+roomName(room)+".";
                notice(row,"Đề xuất phòng thay thế",row.get("code")+". "+text,key,true,false,false);
            }
            case "DECIDE" -> text=replace(actor,row,input,instant,key);
            case "NO_REPLACEMENT" -> {
                mustReplace(row,instant);
                if (!alternatives(row,instant).isEmpty())
                    throw ApiException.conflict("Danh sách vẫn có phòng phù hợp. Hãy đề xuất phòng hoặc ghi nhận ý kiến người mượn.");
                text="Không có phòng thay thế. "+note(input);
                finish(row,"FAILED",text,key,instant);
            }
            case "DAILY_OPEN", "DAILY_CLOSE" -> text=daily(actor,row,input,instant);
            default -> throw ApiException.bad("UNKNOWN_HANDOVER_ACTION","Thao tác bàn giao không hợp lệ.");
        }
        var facts=new LinkedHashMap<String,Object>();
        facts.put("display",text);
        facts.put("fingerprint",fingerprint);
        facts.put("actualRoomIdBefore",row.get("actualRoomId"));
        facts.put("requestedRoomId",input.roomId());
        facts.put("borrowerAccepted",input.accepted());
        facts.put("repairPossible",input.repairPossible());
        facts.put("dailySessionId",input.sessionId());
        if ("DAILY_OPEN".equals(input.type())) facts.put("inspection",input.inspection());
        event(id,key,actor.id(),instant,input.type(),facts);
        return detail(actor,id);
    }

    private void requirePending(Map<String,Object> row,Instant time,boolean opened) {
        if (!WAITING.contains(status(row)) || !"APPROVED".equals(row.get("bookingStatus"))
            || !Boolean.TRUE.equals(row.get("active"))) throw ApiException.conflict("Lượt này không còn chờ bàn giao.");
        if (window(row).expired(time) || (opened && !window(row).contains(time)))
            throw ApiException.conflict("Thời điểm hiện tại ngoài cửa sổ bàn giao.");
    }
    private void incident(Map<String,Object> row,Instant instant) {
        requirePending(row,instant,true);
        if (!"INCIDENT".equals(status(row)) || row.get("incidentId")==null)
            throw ApiException.conflict("Cần ghi nhận sự cố của phòng trước.");
    }
    private void mustReplace(Map<String,Object> row,Instant instant) {
        incident(row,instant);
        if (Boolean.TRUE.equals(row.get("repairPossible"))) throw ApiException.conflict("Hãy xử lý sự cố có thể khắc phục hoặc đánh giá lại.");
    }
    private long positive(Long value,String message) {
        if (value==null || value<1) throw ApiException.bad("HANDOVER_INPUT",message);
        return value;
    }
    private String note(Command input) {
        if (input.note()==null || input.note().isBlank()) throw ApiException.bad("HANDOVER_NOTE","Ghi rõ kết quả hoặc lý do.");
        return input.note().strip();
    }
    private String roomName(long room) { return db.queryForObject("select name from rooms where id=?",String.class,room); }

    private List<Long> prior(Map<String,Object> row,Instant time) {
        return db.queryForList("""
            select c.id from room_calendar c where c.kind='BOOKING' and c.active and room_shares_resource(c.room_id,?)
              and not exists(select from handover_slots s where s.handover_id=?
                  and s.calendar_id=c.id and s.session_id=s.handover_id) and c.end_at<=?
            order by c.end_at desc,c.id desc limit 1
            """,Long.class,Db.id(row,"actualRoomId"),Db.id(row,"sessionId"),at(time));
    }

    private String receive(User actor,Map<String,Object> row,Command input,Instant instant) {
        requirePending(row,instant,true);
        long id=Db.id(row,"sessionId");
        long room=Db.id(row,"actualRoomId");
        if (!"PENDING".equals(status(row)) || !Objects.equals(input.roomId(),room))
            throw ApiException.conflict("Đối chiếu phòng theo lịch hiện tại và xử lý hết bất thường trước khi bàn giao.");
        Inspection check=input.inspection();
        Inspection.requireReady(check);
        String code=input.recipientCode();
        var recipient=db.query("""
            select id,full_name from users where user_code=? and active and role='STUDENT'
            and (id=? or id=?)
            """,Db.MAP,code==null?null:code.strip(),row.get("studentId"),row.get("authorizedUserId"));
        if (recipient.isEmpty()) throw ApiException.bad("INVALID_RECIPIENT","Người nhận không phải người đăng ký hoặc người được ủy quyền.");
        Instant start=Db.time(row,"startAt");
        Instant end=Db.time(row,"endAt");
        if (!instant.isBefore(end)) throw ApiException.conflict("Phiên đã hết thời gian sử dụng.");
        ensureRoom(row,room,instant,end);
        var previous=prior(row,instant);
        if (!previous.isEmpty() && !Boolean.TRUE.equals(db.queryForObject(
                "select exists(select from handover_prior_checks where calendar_id=?)",Boolean.class,previous.getFirst())))
            throw ApiException.conflict("Chưa có xác nhận kiểm tra trả phòng của ca trước.");
        db.update("""
            update room_calendar c set occupancy_start_at=least(coalesce(c.occupancy_start_at,c.start_at),?)
            from handover_slots s where s.calendar_id=c.id and s.handover_id=? and s.session_id=?
            """,at(instant),id,id);
        var receiver=recipient.getFirst();
        db.update("insert into handover_records values (?,?,?,?,?,?,?::jsonb)",
            id,actor.id(),Db.id(receiver,"id"),receiver.get("fullName"),room,at(instant),roomEquipment.handoverSnapshot(room,check,json));
        if ("CONSECUTIVE_DAYS".equals(row.get("bookingMode"))) db.update("""
            insert into handover_daily_access(handover_id,session_id,opened_at,opened_by) values (?,?,?,?)
            """,id,id,at(instant),actor.id());
        db.update("update booking_handovers set status=?,ended_at=? where session_id=?",
            instant.isBefore(start)?"HANDED_OVER":"IN_USE",at(instant),id);
        roomUse.seed(id,instant);
        String text="Đã bàn giao "+row.get("code")+" tại phòng "+row.get("actualRoom")+".";
        notice(row,"Bàn giao phòng thành công",text,"received",true,false,false);
        return text;
    }

    private String roomFailure(Map<String,Object> row,long room,Instant start,Instant end) {
        return db.queryForObject("""
            select case when exists(select from handover_incidents i where room_shares_resource(i.room_id,r.id) and i.resolved_at is null)
                   then 'Phòng đang có sự cố an toàn chưa được xử lý.'
                   when exists(select from room_calendar c where c.active and c.kind='BOOKING' and room_shares_resource(c.room_id,r.id)
                       and c.request_id=? and c.start_at<>? and coalesce(c.occupancy_start_at,c.start_at) < ?::timestamptz + interval '15 minutes'
                       and c.occupied_until>? and
                       (c.continuous_booking_key is null or c.room_id<>r.id
                        or (coalesce(c.occupancy_start_at,c.start_at)<? and c.end_at>?)))
                   then 'Xung đột với phiên khác của cùng yêu cầu.'
                   else p1_room_reason(r,?,?,?,?::bigint,booking_needs_standard(?)) end
            from rooms r where r.id=?
            """,String.class,row.get("requestId"),at(Db.time(row,"startAt")),at(end),at(start),at(end),at(start),at(start),at(end),
            row.get("attendees"),row.get("requestId"),row.get("requestId"),room);
    }

    private void ensureRoom(Map<String,Object> row,long room,Instant start,Instant end) {
        if (db.queryForList("select id from rooms where id=? for update",Long.class,room).isEmpty())
            throw ApiException.bad("ROOM_NOT_FOUND","Không tìm thấy phòng.");
        if (roomUse.uninspected(room,Db.id(row,"sessionId"),start))
            throw ApiException.conflict("Ca trước chưa hoàn tất kiểm tra và tiếp nhận lại phòng.");
        String failure=roomFailure(row,room,start,end);
        if (failure!=null) throw ApiException.conflict(failure);
    }

    public List<Map<String,Object>> candidates(User actor,long id) {
        actor.require("LECTURE_STAFF");
        Instant now=clock.instant();
        var r=get(id);
        mustReplace(r,now);
        return alternatives(r,now);
    }

    private List<Map<String,Object>> alternatives(Map<String,Object> row,Instant now) {
        if (!now.isBefore(Db.time(row,"endAt"))) return List.of();
        return db.query("""
            with eligible as (
                select r.id,r.name,r.capacity,r.building,r.floor_no from rooms r
                where r.id<>? and not exists (select from handover_incidents i where room_shares_resource(i.room_id,r.id) and i.resolved_at is null)
                and exists (select from handover_slots s where s.handover_id=? and s.active and s.end_at>?)
                and not exists (
                    select from handover_slots s where s.handover_id=? and s.active and s.end_at>?
                      and p1_room_reason(r,case when s.session_id=s.handover_id then ? else s.start_at end,
                          s.end_at,?,null,booking_needs_standard(?)) is not null
                )
            )
            select *,capacity=min(capacity) over () recommended from eligible
            order by recommended desc,floor_no asc nulls last,building asc nulls last,name,id
            """,Db.MAP,row.get("actualRoomId"),row.get("sessionId"),at(now),row.get("sessionId"),at(now),at(now),
            row.get("attendees"),row.get("requestId"));
    }

    private String replace(User actor,Map<String,Object> row,Command input,Instant now,String key) {
        mustReplace(row,now);
        long id=Db.id(row,"sessionId");
        long room=positive(input.roomId(),"Chọn phòng đã đề xuất.");
        if (!Objects.equals(input.roomId(),row.get("proposedRoomId")) || input.accepted()==null)
            throw ApiException.conflict("Chọn đúng đề xuất và ghi nhận quyết định của người mượn.");
        String notes=note(input);
        String name=roomName(room);
        if (!input.accepted()) {
            String text="Người mượn không đồng ý chuyển sang "+name+". "+notes;
            finish(row,"FAILED",text,key,now);
            return text;
        }
        long old=Db.id(row,"actualRoomId");
        db.queryForList("select id from rooms where id in (?,?) order by id for update",Long.class,old,room);
        var available=alternatives(row,now).stream().anyMatch(candidate->Db.id(candidate,"id")==room);
        if (!available) {
            db.update("update booking_handovers set proposed_room_id=null where session_id=?",id);
            return "Người mượn đồng ý "+name+" nhưng phòng vừa phát sinh xung đột. Giữ lịch cũ. "+notes;
        }
        db.update("""
            update room_calendar c set room_id=?, occupancy_start_at=case when s.session_id=s.handover_id and s.start_at<?
                then ? else c.occupancy_start_at end
            from handover_slots s where s.calendar_id=c.id and s.handover_id=? and s.active and s.end_at>?
            """,room,at(now),at(now),id,at(now));
        db.update("update booking_handovers set status='PENDING',proposed_room_id=null where session_id=?",id);
        String text="Người mượn đồng ý chuyển từ "+row.get("actualRoom")+" sang "+name+". "+notes;
        notice(row,"Thay đổi phòng bàn giao",row.get("code")+". "+text,key,true,true,true);
        return text;
    }

    private String daily(User actor,Map<String,Object> row,Command input,Instant instant) {
        if (!"CONSECUTIVE_DAYS".equals(row.get("bookingMode")) || !SUCCESS.contains(status(row)))
            throw ApiException.conflict("Chỉ ghi nhận đóng/mở giữa các ngày sau khi đã bàn giao lượt liên tục.");
        long id=Db.id(row,"sessionId");
        long day=positive(input.sessionId(),"Chọn một phiên trong lượt mượn.");
        var slot=db.query("select * from handover_slots where handover_id=? and session_id=? and active",Db.MAP,id,day)
            .stream().findFirst().orElseThrow(()->ApiException.conflict("Không tìm thấy phiên đang còn hiệu lực."));
        Instant start=Db.time(slot,"startAt"),end=Db.time(slot,"endAt");
        boolean closing = "DAILY_CLOSE".equals(input.type());
        String text = closing ? note(input) : Objects.toString(input.note(),"").strip();
        if (closing) {
            if (instant.isBefore(end)) throw ApiException.conflict("Chỉ ghi nhận đóng phòng sau khi ca kết thúc.");
            roomUse.closeDay(actor,day,instant,text);
            if (db.update("""
                update handover_daily_access set closed_at=?,closed_by=?
                where handover_id=? and session_id=? and closed_at is null
                """,at(instant),actor.id(),id,day)!=1) throw ApiException.conflict("Ca chưa mở hoặc đã ghi nhận đóng phòng.");
            db.update("insert into handover_prior_checks values (?,?,?,?) on conflict do nothing",
                slot.get("calendarId"),actor.id(),at(instant),text);
        } else {
            if (day==id || instant.isBefore(start) || !instant.isBefore(end))
                throw ApiException.conflict("Chỉ mở lại trong khung giờ sử dụng đã duyệt.");
            boolean previousClosed=Boolean.TRUE.equals(db.queryForObject("""
                select coalesce((select a.closed_at is not null from handover_slots s
                    left join handover_daily_access a on a.session_id=s.session_id
                    where s.handover_id=? and s.active and s.start_at<? order by s.start_at desc limit 1),false)
                """,Boolean.class,id,at(start)));
            if (!previousClosed) throw ApiException.conflict("Cần ghi nhận đóng và kiểm tra phòng ngày trước.");
            var check=input.inspection();
            Inspection.requireReady(check);
            var dailyRow=new LinkedHashMap<>(row);
            dailyRow.put("startAt",start);
            dailyRow.put("sessionId",day);
            ensureRoom(dailyRow,Db.id(slot,"roomId"),instant,end);
            if (db.update("""
                insert into handover_daily_access(handover_id,session_id,opened_at,opened_by)
                values (?,?,?,?) on conflict do nothing
                """,id,day,at(instant),actor.id())!=1) throw ApiException.conflict("Ngày này đã được ghi nhận mở phòng.");
            roomUse.seed(id,instant);
        }
        return "Phiên "+day+(text.isBlank() ? " · Đã mở phòng" : " · "+text);
    }

    private void clearIncident(long id,User user,Instant now) {
        db.update("update handover_incidents set resolved_at=?, resolved_by=? where id=? and resolved_at is null",at(now),user.id(),id);
    }

    private void finish(Map<String,Object> row,String state,String reason,String key,Instant now) {
        long id=Db.id(row,"sessionId");
        boolean overdue = "OVERDUE".equals(state);
        db.update("""
            update room_calendar c set active=false from handover_slots s
            where s.calendar_id=c.id and s.handover_id=? and c.active and (not ? or s.session_id=?)
            """,id,overdue,id);
        db.update("""
            update booking_handovers set status=?,failure_reason=?,ended_at=?,proposed_room_id=null where session_id=?
            """,state,reason,at(now),id);
        if (overdue && "CONSECUTIVE_DAYS".equals(row.get("bookingMode"))) db.update("""
            insert into booking_handovers(session_id,original_room_id,opens_at,deadline_at)
            select s.id,c.room_id,p2_reception_opens_at(s.start_at),p2_reception_deadline(s.start_at,s.end_at)
            from booking_sessions s join room_calendar c on c.request_id=s.request_id
                and c.start_at=s.start_at and c.kind='BOOKING' and c.active
            where s.request_id=? and s.start_at>? order by s.start_at limit 1 on conflict do nothing
            """,row.get("requestId"),at(Db.time(row,"startAt")));
        if (overdue) db.queryForObject("select mark_booking_completed_if_settled(?,?)",
            Boolean.class,row.get("requestId"),at(now));
        notice(row,"OVERDUE".equals(state)?"Quá hạn bàn giao":"Bàn giao không thành công",row.get("code")+" · "+reason,key,true,true,true,true);
    }

    private void event(long id,String key,Long actor,Instant now,String kind,Map<String,?> details) {
        db.update("""
            insert into handover_events(session_id,event_key,actor_id,occurred_at,kind,details)
            values (?,?,?,?,?,?::jsonb) on conflict do nothing
            """,id,key,actor,at(now),kind,json.writeValueAsString(details));
    }

    private void notice(Map<String,Object> row,String subject,String message,String key,boolean student,boolean pdt,boolean staff) {
        notice(row,subject,message,key,student,pdt,staff,false);
    }

    private void notice(Map<String,Object> row,String subject,String message,String key,boolean student,boolean pdt,boolean staff,boolean failedUse) {
        long request=Db.id(row,"requestId");
        String prefix="p2:"+Db.id(row,"sessionId")+":"+key+":";
        message+=" Phiên sử dụng lúc "+java.time.format.DateTimeFormatter.ofPattern("HH:mm dd/MM/uuuu")
            .withZone(BookingRules.ZONE).format(Db.time(row,"startAt"))+" (giờ Việt Nam).";
        if (student) bookings.handoverNotice(request,Db.id(row,"studentId"),subject,message,prefix+row.get("studentId"),failedUse);
        for (Long recipient:db.queryForList("""
            select id from users where active and ((? and role='PDT') or (? and role='LECTURE_STAFF'))
            """,Long.class,pdt,staff)) bookings.handoverNotice(request,recipient,subject,message,prefix+recipient);
    }

    @Transactional
    public void reconcile() {
        lock();
        db.query("select p2_seed(null,?)",(rs,n)->true,at(clock.instant()));
        db.update("""
            update booking_handovers h set status='WITHDRAWN',ended_at=?
            from booking_sessions s join booking_requests b on b.id=s.request_id
            where s.id=h.session_id and h.status in ('PENDING','INCIDENT') and b.status<>'APPROVED'
            """,at(clock.instant()));
    }

    @Transactional
    public boolean bind(long id,long processKey) {
        lock();
        boolean bound=db.update("""
            update booking_handovers set process_key=? where session_id=? and status<>'WITHDRAWN' and (process_key is null or process_key=?)
            """,processKey,id,processKey)==1;
        if (bound) {
            var row=get(id);
            if (WAITING.contains(status(row))) notice(row,"Lịch bàn giao","Đã có lịch bàn giao "+row.get("code")+" tại "+row.get("actualRoom")+".","scheduled",false,false,true);
        }
        return bound;
    }

    @Transactional
    public void scheduleOpened(long id) {
        lock();
        var row=get(id);
        Instant now=clock.instant();
        if (!WAITING.contains(status(row)) || window(row).expired(now)) return;
        if (now.isBefore(Db.time(row,"opensAt"))) throw new IllegalStateException("Handover window has not opened");
        if (db.update("update booking_handovers set notified_at=? where session_id=? and notified_at is null",at(now),id)==1)
            notice(row,"Đã đến giờ nhận phòng","Đã đến giờ nhận phòng cho "+row.get("code")+" tại "+row.get("actualRoom")+".","open",true,false,true);
    }

    @Transactional
    public boolean settle(long id,boolean deadline) {
        lock();
        var row=get(id);
        Instant now=clock.instant();
        if (deadline && WAITING.contains(status(row))) {
            if (!window(row).expired(now)) throw new IllegalStateException("Handover window remains open");
            expirePickup(row,now);
        }
        return SUCCESS.contains(status(row));
    }

    private void expirePickup(Map<String,Object> row, Instant now) {
        String reason="Hủy lượt do quá hạn bàn giao.";
        finish(row,"OVERDUE",reason,"overdue",now);
        event(Db.id(row,"sessionId"),"overdue",null,now,"OVERDUE",Map.of("display",reason));
    }

    @org.springframework.scheduling.annotation.Scheduled(fixedDelay=1000,initialDelay=4000)
    @Transactional
    public void reconcilePickupDeadline() {
        lock();
        Instant now = clock.instant();
        for (long id : db.queryForList("""
            select h.session_id from booking_handovers h join booking_sessions s on s.id=h.session_id
            join booking_requests b on b.id=s.request_id
            where h.status in ('PENDING','INCIDENT') and least(h.deadline_at,p2_reception_deadline(s.start_at,s.end_at))<=?
              and b.status='APPROVED' and b.illustration_key is null
            order by h.deadline_at,h.session_id limit 100
            """,Long.class,at(now))) expirePickup(get(id),now);
    }

    @Transactional
    public void started(long id) {
        lock();
        var row=get(id);
        Instant now=clock.instant();
        if (now.isBefore(Db.time(row,"startAt"))) throw new IllegalStateException("Session has not started");
        if (db.update("update booking_handovers set status='IN_USE' where session_id=? and status='HANDED_OVER'",id)==1)
            event(id,"started",null,now,"IN_USE",Map.of("display","Đến giờ bắt đầu sử dụng phòng."));
        roomUse.seed(id,now);
    }
}
