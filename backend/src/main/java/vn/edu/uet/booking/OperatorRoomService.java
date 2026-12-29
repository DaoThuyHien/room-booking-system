package vn.edu.uet.booking;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class OperatorRoomService {
    public record LockCommand(@NotNull Boolean locked, @Size(max=2000) String reason, Instant expectedUntil) {}

    private final JdbcTemplate db;
    private final Clock clock;

    public OperatorRoomService(JdbcTemplate db, Clock clock) {
        this.db=db;
        this.clock=clock;
    }

    Map<String,Object> state(User user,long room) {
        user.require("PDT");
        var rows=db.query("""
            select r.id,r.name,coalesce(r.status,'AVAILABLE') status,x.reason,x.locked_at,x.expected_until,
                   u.full_name locked_by,(x.id is not null) operator_lock
            from rooms r left join operator_room_locks x on x.room_id=r.id and x.unlocked_at is null
            left join users u on u.id=x.locked_by where r.id=? and r.listed
            """,Db.MAP,room);
        if (rows.isEmpty()) throw new ApiException(404,"ROOM_NOT_FOUND","Không tìm thấy phòng trong danh mục.");
        var result=rows.getFirst();
        result.put("affectedBookings",db.query("""
            select c.id,b.id request_id,b.code,r.name room_name,c.start_at,c.end_at
            from room_calendar c join booking_requests b on b.id=c.request_id join rooms r on r.id=c.room_id
            where c.kind='BOOKING' and c.active and b.status='APPROVED' and b.illustration_key is null
                and c.end_at>? and room_shares_resource(c.room_id,?)
            order by c.start_at,c.id
            """,Db.MAP,Timestamp.from(clock.instant()),room));
        return result;
    }

    @Transactional
    public Map<String,Object> update(User user,long room,LockCommand input) {
        user.require("PDT");
        db.execute("select pg_advisory_xact_lock(71001001)");
        var state=state(user,room);
        boolean manual=Boolean.TRUE.equals(state.get("operatorLock"));
        var now=clock.instant();
        if (input.locked()) {
            if (manual) return state;
            if ("LOCKED".equals(state.get("status")))
                throw ApiException.conflict("Phòng đã bị khóa theo nghiệp vụ an toàn.");
            if (input.reason()==null || input.reason().isBlank())
                throw ApiException.bad("ROOM_LOCK_REASON","Ghi rõ lý do khóa phòng.");
            if (input.expectedUntil()!=null && !input.expectedUntil().isAfter(now))
                throw ApiException.bad("ROOM_LOCK_DATE","Thời điểm dự kiến phải sau thời điểm hiện tại.");
            db.update("""
                insert into operator_room_locks(room_id,locked_by,locked_at,reason,expected_until,prior_status)
                select id,?,?,?,?,status from rooms where id=?
                """,user.id(),Timestamp.from(now),input.reason().strip(),
                input.expectedUntil()==null?null:Timestamp.from(input.expectedUntil()),room);
            db.update("update rooms set status='LOCKED' where id=?",room);
        } else {
            if (!manual) throw ApiException.conflict("Chỉ mở khóa quản lý tại đây. Xử lý các khóa sự cố trong hồ sơ tương ứng.");
            if (Boolean.TRUE.equals(db.queryForObject("""
                select exists(select from room_use_safety_holds h where h.cleared_at is null and room_shares_resource(h.room_id,?))
                    or exists(select from room_return_safety_blocks b where b.cleared_at is null and room_shares_resource(b.room_id,?))
                    or exists(select from handover_incidents i where i.resolved_at is null and not i.repair_possible
                        and room_shares_resource(i.room_id,?))
                """,Boolean.class,room,room,room)))
                throw ApiException.conflict("Còn sự cố nghiêm trọng hoặc điều kiện mất an toàn chưa giải quyết.");
            db.update("""
                update rooms r set status=x.prior_status from operator_room_locks x
                where r.id=x.room_id and r.id=? and x.unlocked_at is null
                """,room);
            db.update("""
                update operator_room_locks set unlocked_by=?,unlocked_at=? where room_id=? and unlocked_at is null
                """,user.id(),Timestamp.from(now),room);
        }
        return state(user,room);
    }
}
