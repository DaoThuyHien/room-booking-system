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
public class RoomReturnService {
    private static final String SUMMARY = """
        select p.session_id,p.handover_id,p.calendar_id,coalesce(r.room_id,p.room_id) room_id,
               room.name room_name,p.status,p.return_evidence_missing_at,
               s.start_at,r.submitted_at,r.actual_end_at,coalesce(r.effective_end_at,c.end_at) effective_end_at,r.incident_id,r.evidence_note,
               case when p.return_evidence_missing_at is not null then 'NO_EVIDENCE'
                    when r.incident_id is not null then 'SAFETY_EXCEPTION'
                    when r.actual_end_at>r.effective_end_at then 'LATE' else 'ON_TIME' end return_outcome,
               case when r.incident_id is null and r.actual_end_at>r.effective_end_at
                    then floor(extract(epoch from r.actual_end_at-r.effective_end_at))::bigint end late_seconds,
               b.id request_id,b.code,b.student_id,b.booking_mode,b.illustration_key,student.full_name student_name,
               (r.incident_id is null and r.actual_end_at>r.effective_end_at) late,
               i.checked_at,i.confirmed_at,i.completed_at,i.room_condition,i.room_safe,i.equipment::text equipment,
               i.abnormality,i.follow_up,checker.full_name checked_by,receiver.full_name confirmed_by,
               block.blocked_at,block.cleared_at,
               exists(select from p1_calendar next where next.active and room_shares_resource(next.room_id,r.room_id)
                    and next.id<>p.calendar_id and next.start_at>=r.effective_end_at
                    and next.start_at<=r.effective_end_at+interval '15 minutes') priority
        from room_use_sessions p left join room_use_returns r on p.session_id=r.session_id
        join room_calendar c on c.id=p.calendar_id
        join booking_sessions s on s.id=p.session_id join booking_requests b on b.id=s.request_id
        join rooms room on room.id=coalesce(r.room_id,p.room_id) join users student on student.id=b.student_id
        left join room_return_inspections i on i.session_id=r.session_id
        left join users checker on checker.id=i.checked_by
        left join users receiver on receiver.id=i.confirmed_by
        left join room_return_safety_blocks block on block.session_id=r.session_id
        where (r.session_id is not null or p.return_evidence_missing_at is not null)
        """;

    public record Equipment(@NotBlank @Size(max=150) String name,
                            @Min(0) @Max(999) int quantity,
                            @NotBlank @Pattern(regexp="OK|DAMAGED|MISSING|OTHER") String condition,
                            @Size(max=500) String note) {}
    public record Command(@NotNull UUID operationId,@NotBlank String type,Boolean evidenceChecked,
                          Boolean roomSafe,@Size(max=2000) String roomCondition,
                          @Size(max=50) List<@NotNull @Valid Equipment> equipment,
                          @Size(max=2000) String abnormality,@Size(max=2000) String followUp,
                          @Size(max=2000) String note,
                          @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
                          @Pattern(regexp="GOOD|OTHER") String roomConditionKind) {}
    private final JdbcTemplate db;
    private final BookingService bookings;
    private final Clock clock;
    private final JsonMapper json;

    public RoomReturnService(JdbcTemplate db,BookingService bookings,Clock clock,JsonMapper json) {
        this.db=db; this.bookings=bookings; this.clock=clock; this.json=json;
    }

    private static Timestamp at(Instant instant) { return Timestamp.from(instant); }
    private void lock() { db.execute("select pg_advisory_xact_lock(71001001)"); }

    private void canRead(User user) {
        if (!user.is("STUDENT") && !user.is("LECTURE_STAFF") && !user.is("PDT")) throw ApiException.forbidden();
    }

    private void canRead(User user,Map<String,Object> row) {
        canRead(user);
        if (user.is("STUDENT") && user.id()!=Db.id(row,"studentId")) throw ApiException.forbidden();
    }

    private Map<String,Object> row(long id) {
        return db.query(SUMMARY+" and p.session_id=?",Db.MAP,id).stream().findFirst()
            .orElseThrow(()->new ApiException(404,"RETURN_NOT_FOUND","Không tìm thấy hồ sơ trả phòng."));
    }

    public List<Map<String,Object>> list(User user,Long handoverId,Boolean completed) {
        canRead(user);
        var filters=new StringBuilder();
        var args=new ArrayList<Object>();
        if (user.is("STUDENT")) {
            if (handoverId==null) throw ApiException.forbidden();
            filters.append(" and b.student_id=?");
            args.add(user.id());
        }
        if (handoverId!=null) {
            filters.append(" and p.handover_id=?");
            args.add(handoverId);
        } else if (completed != null) {
            filters.append(completed ? " and p.status='COMPLETED'" : " and p.status='RETURN_PENDING_INSPECTION'");
        }
        return db.query(SUMMARY+filters+" order by priority desc,coalesce(r.submitted_at,p.return_evidence_missing_at),p.session_id",Db.MAP,args.toArray())
            .stream().map(this::view).toList();
    }

    private Map<String,Object> view(Map<String,Object> row) {
        if (row.get("equipment") instanceof String data) row.put("equipment",json.readTree(data));
        return row;
    }

    public Map<String,Object> detail(User user,long id) {
        var row=row(id);
        canRead(user,row);
        row.put("photos",db.query("select position,media_type from room_use_return_photos where session_id=? order by position",Db.MAP,id));
        row.put("handover", db.query("""
            select h.handed_over_at,room.name room_name,h.recipient_name,h.inspection::text inspection
            from handover_records h join rooms room on room.id=h.actual_room_id where h.session_id=?
            """,Db.MAP,row.get("handoverId")).stream().findFirst().map(record->handedEquipment(record,user.is("LECTURE_STAFF"))).orElseThrow());
        row.put("dailyHandover",db.query("""
            select e.occurred_at handed_over_at,room.name room_name,e.details->'inspection' inspection
            from handover_events e join rooms room on room.id=?
            where e.session_id=? and e.kind='DAILY_OPEN' and e.details->>'dailySessionId'=?::text
              and jsonb_typeof(e.details->'inspection')='object'
            order by e.occurred_at desc,e.id desc limit 1
            """,Db.MAP,row.get("roomId"),row.get("handoverId"),id).stream().findFirst().map(record -> {
                record.put("inspection",json.readTree(record.get("inspection").toString()));
                return record;
            }).orElse(null));
        row.put("transfers",db.query("""
            select t.handed_over_at,room.name room_name,t.inspection::text inspection
            from room_use_transfers t join room_use_incidents incident on incident.id=t.incident_id
            join rooms room on room.id=t.to_room_id where incident.session_id=? and t.handed_over_at is not null
            order by t.handed_over_at
            """,Db.MAP,id).stream().map(record->handedEquipment(record,user.is("LECTURE_STAFF"))).toList());
        if (!user.is("STUDENT")) {
            row.put("registration",db.query("""
                select b.purpose,b.attendees,u.user_code student_code,room.name requested_room,
                       coalesce(rep.unit_name,o.name) unit_name
                from booking_requests b join users u on u.id=b.student_id join rooms room on room.id=b.room_id
                join organizations o on o.id=b.organization_id left join booking_representatives rep on rep.request_id=b.id
                where b.id=?
                """,Db.MAP,row.get("requestId")).getFirst());
            row.put("schedule",db.query("""
                select s.start_at,s.end_at,room.name room_name from booking_sessions s
                left join handover_slots slot on slot.session_id=s.id
                left join rooms room on room.id=slot.room_id where s.request_id=? order by s.start_at
                """,Db.MAP,row.get("requestId")));
        }
        if (!user.is("STUDENT")) row.put("affectedBookings",db.query("""
            select b.id request_id,b.code,c.start_at,c.end_at
            from room_return_affected_bookings affected join booking_requests b on b.id=affected.request_id
            join room_calendar c on c.id=affected.calendar_id where affected.session_id=? order by c.start_at
            """,Db.MAP,id));
        return view(row);
    }

    private Map<String,Object> handedEquipment(Map<String,Object> record,boolean staff) {
        var inspection=(tools.jackson.databind.node.ObjectNode)json.readTree((String)record.get("inspection"));
        if (!staff) inspection.remove("catalogReference");
        record.put("inspection",inspection);
        return record;
    }

    public ReturnPhoto photo(User user,long id,int position) {
        canRead(user,row(id));
        return db.query("select media_type,photo from room_use_return_photos where session_id=? and position=?",
                (rs,n)->new ReturnPhoto(rs.getString(1),rs.getBytes(2)),id,position).stream().findFirst()
            .orElseThrow(()->new ApiException(404,"RETURN_PHOTO_NOT_FOUND","Không tìm thấy ảnh minh chứng."));
    }

    @Transactional
    public Map<String,Object> act(User user,long id,Command input) {
        user.require("CLEAR_SAFETY".equals(input.type()) ? "PDT" : "LECTURE_STAFF");
        lock();
        var row=row(id);
        if (row.get("illustrationKey")!=null) throw ApiException.conflict("Hồ sơ minh họa chỉ dùng để xem.");
        Instant now=clock.instant();
        String fingerprint=AuthService.hash(json.writeValueAsString(input));
        var replay=db.query("""
            select actor_id,fingerprint from room_return_operations where session_id=? and operation_id=?
            """,Db.MAP,id,input.operationId());
        if (!replay.isEmpty()) {
            if (!Objects.equals(replay.getFirst().get("actorId"),user.id()) ||
                    !fingerprint.equals(replay.getFirst().get("fingerprint")))
                throw ApiException.conflict("Mã thao tác đã dùng với nội dung khác.");
            return detail(user,id);
        }
        switch (input.type()) {
            case "INSPECT" -> inspect(user,row,input,now);
            case "CONFIRM" -> {
                if (!"RETURN_PENDING_INSPECTION".equals(row.get("status")) ||
                    row.get("checkedAt")==null || row.get("confirmedAt")!=null)
                    throw ApiException.conflict("Cần kiểm tra trước khi xác nhận tiếp nhận phòng.");
                db.update("update room_return_inspections set confirmed_by=?,confirmed_at=? where session_id=?",
                    user.id(),at(now),id);
            }
            case "CLEAR_SAFETY" -> {
                note(input.note(),"Ghi kết quả kiểm tra an toàn trước khi gỡ chặn.");
                if (!"COMPLETED".equals(row.get("status")) || db.update("""
                    update room_return_safety_blocks set cleared_at=?,cleared_by=?
                    where session_id=? and cleared_at is null
                    """,at(now),user.id(),id)!=1)
                    throw ApiException.conflict("Chưa có kết quả hoàn tất hoặc phòng đã được xác nhận an toàn.");
            }
            default -> throw ApiException.bad("RETURN_ACTION","Thao tác trả phòng không hợp lệ.");
        }
        db.update("""
            insert into room_return_operations(session_id,operation_id,actor_id,kind,fingerprint,occurred_at,details)
            values (?,?,?,?,?,?,?::jsonb)
            """,id,input.operationId(),user.id(),input.type(),fingerprint,at(now),json.writeValueAsString(input));
        return detail(user,id);
    }

    private String note(String value,String error) {
        if (value==null || value.isBlank()) throw ApiException.bad("RETURN_INSPECTION",error);
        return value.strip();
    }

    private void inspect(User user,Map<String,Object> row,Command input,Instant now) {
        if (!"RETURN_PENDING_INSPECTION".equals(row.get("status")) || row.get("checkedAt")!=null)
            throw ApiException.conflict("Phiên đã được kiểm tra hoặc chưa chờ kiểm tra trả phòng.");
        if (!Boolean.TRUE.equals(input.evidenceChecked()) || input.roomSafe()==null || input.equipment()==null)
            throw ApiException.bad("RETURN_INSPECTION","Cần đối chiếu minh chứng, kiểm tra phòng và ghi nhận thiết bị.");
        if (row.get("incidentId")!=null) note((String)row.get("evidenceNote"),
            "Cần ghi biên bản hoặc minh chứng thay thế trong hồ sơ sự cố khi đã an toàn.");
        else if (!Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from room_use_return_photos where session_id=?)
            """,Boolean.class,row.get("sessionId"))))
            throw ApiException.conflict("Hồ sơ chưa có ảnh minh chứng.");
        var expected=db.queryForList("""
            select device->>'name'
            from handover_records h cross join lateral jsonb_array_elements(coalesce((
                select t.inspection->'equipment' from room_use_transfers t
                join room_use_incidents i on i.id=t.incident_id where i.session_id=? and t.handed_over_at is not null
                order by t.handed_over_at desc limit 1
            ), (select e.details->'inspection'->'equipment' from handover_events e
                where e.session_id=h.session_id and e.kind='DAILY_OPEN' and e.details->>'dailySessionId'=?::text
                order by occurred_at desc,id desc limit 1
            ),h.inspection->'equipment','[]'::jsonb)) device where h.session_id=?
            """,String.class,row.get("sessionId"),row.get("sessionId"),row.get("handoverId"));
        if (expected.stream().anyMatch(name->input.equipment().stream()
                .noneMatch(item->item.name().strip().equalsIgnoreCase(name.strip()))))
            throw ApiException.bad("RETURN_EQUIPMENT","Đối chiếu từng thiết bị trong biên bản, kể cả thiết bị thất lạc.");

        String condition="GOOD".equals(input.roomConditionKind()) ? "Tốt"
            : note(input.roomCondition(),"Nhập mô tả tình trạng phòng khi chọn Khác.");
        boolean unsafe=!input.roomSafe();
        boolean damaged=input.equipment().stream().anyMatch(item->!"OK".equals(item.condition()));
        String abnormal=input.abnormality();
        if (unsafe || damaged) abnormal=note(abnormal,"Ghi rõ hỏng hóc, thất lạc hoặc vấn đề an toàn.");
        if (abnormal!=null && !abnormal.isBlank()) note(input.followUp(),"Ghi cách xử lý hoặc bộ phận tiếp nhận.");
        long id=Db.id(row,"sessionId");
        db.update("""
            insert into room_return_inspections(session_id,checked_by,checked_at,room_condition,room_safe,
                equipment,abnormality,follow_up) values (?,?,?,?,?,?::jsonb,nullif(trim(?),''),nullif(trim(?),''))
            """,id,user.id(),at(now),condition,input.roomSafe(),json.writeValueAsString(input.equipment()),abnormal,input.followUp());
        if (unsafe) db.update("insert into room_return_safety_blocks(session_id,room_id,blocked_at) values (?,?,?)",
            id,row.get("roomId"),at(now));
        if (unsafe || Boolean.TRUE.equals(row.get("late"))) affected(row,unsafe,now);
        if (abnormal!=null && !abnormal.isBlank()) notifyOperators(Db.id(row,"requestId"),
            "Trả phòng có bất thường",row.get("code")+" · "+abnormal+" · "+input.followUp(),"p4:inspection:"+id);
    }

    private void affected(Map<String,Object> row,boolean unsafe,Instant now) {
        long id=Db.id(row,"sessionId");
        var affected=db.query("""
            insert into room_return_affected_bookings(session_id,calendar_id,request_id)
            select ?,c.id,c.request_id from room_calendar c
            where c.active and c.kind='BOOKING' and room_shares_resource(c.room_id,?) and c.id<>?
              and c.end_at>?
              and (? or coalesce(c.occupancy_start_at,c.start_at)<?)
            on conflict do nothing returning calendar_id,request_id
            """,Db.MAP,id,row.get("roomId"),row.get("calendarId"),
            at(unsafe ? now : Db.time(row,"effectiveEndAt")),unsafe,at(Db.time(row,"actualEndAt").plusSeconds(900)));
        for (var next:affected) notifyOperators(Db.id(next,"requestId"),"Lịch phòng cần phối hợp",
            "Ca phòng "+row.get("roomName")+" bị ảnh hưởng bởi việc trả phòng của "+row.get("code")+".",
            "p4:affected:"+id+":"+next.get("calendarId"));
    }

    private void notifyOperators(long request,String subject,String message,String key) {
        for (Long recipient:db.queryForList("""
            select id from users where active and role in ('LECTURE_STAFF','PDT')
            """,Long.class)) bookings.handoverNotice(request,recipient,subject,message,key+":"+recipient);
    }

    @Transactional
    public void complete(long id) {
        lock();
        var row=row(id);
        if ("COMPLETED".equals(row.get("status"))) return;
        if (!"RETURN_PENDING_INSPECTION".equals(row.get("status")) || row.get("confirmedAt")==null)
            throw new IllegalStateException("Missing staff confirmation");
        Instant now=clock.instant();
        db.update("update room_return_inspections set completed_at=? where session_id=?",at(now),id);
        db.update("update room_use_sessions set status='COMPLETED' where session_id=?",id);
        db.update("""
            insert into handover_prior_checks(calendar_id,staff_id,checked_at,note)
            select ?,checked_by,checked_at,room_condition from room_return_inspections where session_id=?
            on conflict do nothing
            """,row.get("calendarId"),id);
        db.update("""
            update handover_daily_access a set closed_at=i.confirmed_at,closed_by=i.confirmed_by
            from room_return_inspections i where i.session_id=a.session_id and i.session_id=? and a.closed_at is null
            """,id);
        long request=Db.id(row,"requestId");
        boolean complete=Boolean.TRUE.equals(db.queryForObject("select mark_booking_completed_if_settled(?,?)",
            Boolean.class,request,at(now)));
        String message=row.get("code")+" · "+(complete ? "Đã hoàn tất yêu cầu mượn phòng." : "Đã hoàn tất một phiên sử dụng.");
        bookings.handoverNotice(request,Db.id(row,"studentId"),"Hoàn tất trả phòng",message,"p4:completed:"+id);
    }
}
