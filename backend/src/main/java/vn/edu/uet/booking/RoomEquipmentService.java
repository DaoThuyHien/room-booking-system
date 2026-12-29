package vn.edu.uet.booking;

import jakarta.validation.constraints.*;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class RoomEquipmentService {
    private static final String ITEMS = """
        select e.room_id,t.code,t.name,t.unit,e.standard_count,e.effective_actual_count actual_count,
               e.effective_good_count good_count,e.effective_damaged_count damaged_count,e.effective_maintenance_count maintenance_count,
               e.count_source,e.managed_at,
               case when e.effective_actual_count is not null then greatest(e.standard_count-e.effective_actual_count,0) end missing_count,
               e.note,e.inspected_at,u.full_name inspected_by,e.revision,e.demo_catalog,
               case when e.demo_catalog and e.effective_actual_count is null then e.standard_count end illustrative_count,
               case when e.effective_actual_count < e.standard_count then 'MISSING'
                    when e.effective_actual_count is null and not e.demo_catalog then 'UNVERIFIED'
                    when e.effective_damaged_count+e.effective_maintenance_count>0 then 'CHECK'
                    else 'FULL' end status
        from effective_room_equipment e join equipment_types t on t.code=e.type_code
        left join users u on u.id=e.inspected_by
        """;
    private static final String ROOMS = """
        select r.id,r.name,r.building,
          case when r.catalog_source='CSV' and not r.loan_authorized then 'ACADEMIC_ONLY' else 'STANDARD' end room_scope,
          sum(coalesce(e.effective_good_count,case when e.demo_catalog then e.standard_count end)) good_count,
          sum(coalesce(e.effective_damaged_count,case when e.demo_catalog then 0 end)) damaged_count,
          sum(case when e.effective_actual_count is not null then greatest(e.standard_count-e.effective_actual_count,0) when e.demo_catalog then 0 end) missing_count,
          sum(coalesce(e.effective_maintenance_count,case when e.demo_catalog then 0 end)) maintenance_count,
          case when count(*) filter (where e.effective_actual_count<e.standard_count)>0 then 'MISSING'
               when count(*) filter (where e.effective_damaged_count+e.effective_maintenance_count>0)>0 then 'CHECK'
               when count(*) filter (where e.standard_count>0 and e.effective_actual_count is null and not e.demo_catalog)>0 then 'UNVERIFIED'
               when count(*) filter (where e.standard_count>0)>0 then 'FULL'
               else 'UNVERIFIED' end status,
          coalesce(bool_or(e.demo_catalog),false) has_illustrative_catalog,
          max(e.inspected_at) inspected_at
        from rooms r left join effective_room_equipment e on e.room_id=r.id
        """;
    public record Catalog(@NotNull @Min(0) @Max(999) Integer standardCount, @Min(0) long revision) {}
    public record Inventory(@NotNull @Min(0) @Max(999) Integer actualCount,
                            @NotNull @Min(0) @Max(999) Integer goodCount,
                            @NotNull @Min(0) @Max(999) Integer damagedCount,
                            @NotNull @Min(0) @Max(999) Integer maintenanceCount,
                            @Size(max=1000) String note, @Min(1) long revision,
                            @Positive Long incidentId, @Positive Long returnSessionId) {}
    public record Management(@NotNull @Min(0) @Max(999) Integer goodCount,
                             @NotNull @Min(0) @Max(999) Integer damagedCount,
                             @NotNull @Min(0) @Max(999) Integer missingCount,
                             @NotNull @Min(0) @Max(999) Integer maintenanceCount,
                             @Min(1) long revision) {}
    private final JdbcTemplate db;
    private final Clock clock;

    private final RepresentativeService representatives;

    public RoomEquipmentService(JdbcTemplate db, Clock clock, RepresentativeService representatives) {
        this.db=db;
        this.clock=clock;
        this.representatives=representatives;
    }

    public List<Map<String,Object>> operatorRooms(User user) {
        requireOperator(user);
        return db.query(ROOMS+" where r.listed group by r.id order by r.building,r.name", Db.MAP);
    }

    public List<Map<String,Object>> summaries(User user) {
        user.require("STUDENT");
        boolean research=representatives.canRepresentResearch(user);
        var rooms=db.query(ROOMS+" where r.listed and (? or r.catalog_source<>'CSV' or r.loan_authorized) group by r.id",
            Db.MAP,research);
        var itemsByRoom=new LinkedHashMap<Long,List<Map<String,Object>>>();
        db.query(ITEMS+" where e.standard_count>0 or e.effective_actual_count>0 order by t.sort_order",Db.MAP)
            .forEach(item->itemsByRoom.computeIfAbsent(Db.id(item,"roomId"),ignored->new ArrayList<>())
                .add(Map.of("code",item.get("code"),"name",item.get("name"),"status",item.get("status"))));
        return rooms.stream().map(room->Map.<String,Object>of("roomId",room.get("id"),"status",room.get("status"),
            "hasIllustrativeCatalog",room.get("hasIllustrativeCatalog"),
            "items",itemsByRoom.getOrDefault(Db.id(room,"id"),List.of()))).toList();
    }

    public Map<String,Object> detail(User user, long room) {
        requireOperator(user);
        requireRoom(room);
        return Map.of("types",db.query("select code,name,unit from equipment_types order by sort_order",Db.MAP),
            "items",db.query(ITEMS+" where e.room_id=? order by t.sort_order",Db.MAP,room),
            "history",db.query("""
                select h.id,h.recorded_at,h.event_kind,h.incident_id,h.return_session_id,t.name,u.full_name actor,h.snapshot::text snapshot
                from room_equipment_history h join equipment_types t on t.code=h.type_code
                join users u on u.id=h.actor_id where h.room_id=? order by h.id desc limit 100
                """,Db.MAP,room));
    }

    @Transactional
    public void catalog(User user, long room, String type, Catalog input) {
        user.require("PDT");
        requireRoom(room);
        if (!Boolean.TRUE.equals(db.queryForObject("select exists(select from equipment_types where code=?)", Boolean.class,type)))
            throw ApiException.bad("EQUIPMENT_TYPE","Loại thiết bị không hợp lệ.");
        int writes=input.revision()==0 ? db.update("""
            insert into room_equipment(room_id,type_code,standard_count) values(?,?,?) on conflict do nothing
            """,room,type,input.standardCount()) : db.update("""
            update room_equipment set standard_count=?,demo_catalog=false,revision=revision+1 where room_id=? and type_code=? and revision=?
            """,input.standardCount(),room,type,input.revision());
        saveHistory(writes,user,room,type,"CATALOG",null,null);
    }

    @Transactional
    public void inventory(User user, long room, String type, Inventory input) {
        user.require("LECTURE_STAFF");
        requireRoom(room);
        if (input.actualCount()!=input.goodCount()+input.damagedCount()+input.maintenanceCount())
            throw ApiException.bad("EQUIPMENT_TOTAL","Số thực tế phải bằng tổng số tốt, hỏng và đang bảo trì.");
        checkSource(room,input);
        int writes=db.update("""
            update room_equipment set actual_count=?,good_count=?,damaged_count=?,maintenance_count=?,
                note=nullif(trim(?),''),inspected_by=?,inspected_at=?,revision=revision+1,
                managed_actual_count=null,managed_good_count=null,managed_damaged_count=null,managed_maintenance_count=null,managed_at=null
            where room_id=? and type_code=? and revision=?
            """,input.actualCount(),input.goodCount(),input.damagedCount(),input.maintenanceCount(),input.note(),
            user.id(),Timestamp.from(clock.instant()),room,type,input.revision());
        saveHistory(writes,user,room,type,"INVENTORY",input.incidentId(),input.returnSessionId());
    }

    @Transactional
    public void manage(User user,long room,String type,Management input) {
        user.require("PDT");
        requireRoom(room);
        var rows=db.queryForList("select standard_count from room_equipment where room_id=? and type_code=? and revision=? for update",
            Integer.class,room,type,input.revision());
        if (rows.isEmpty()) throw ApiException.conflict("Danh mục hoặc kiểm kê đã thay đổi. Vui lòng tải lại dữ liệu.");
        int actual=input.goodCount()+input.damagedCount()+input.maintenanceCount();
        if (actual>999 || input.missingCount()!=Math.max(0,rows.getFirst()-actual))
            throw ApiException.bad("EQUIPMENT_TOTAL","Số thiếu phải bằng phần chênh giữa số lượng chuẩn và tổng tốt, hỏng, bảo trì.");
        int writes=db.update("""
            update room_equipment set managed_actual_count=?,managed_good_count=?,managed_damaged_count=?,
                managed_maintenance_count=?,managed_at=?,demo_catalog=false,revision=revision+1 where room_id=? and type_code=? and revision=?
            """,actual,input.goodCount(),input.damagedCount(),input.maintenanceCount(),Timestamp.from(clock.instant()),
            room,type,input.revision());
        saveHistory(writes,user,room,type,"MANAGEMENT",null,null);
    }

    private void checkSource(long room, Inventory input) {
        if (input.incidentId()!=null && input.returnSessionId()!=null)
            throw ApiException.bad("EQUIPMENT_SOURCE","Chọn một hồ sơ liên quan.");
        if (input.incidentId()!=null && !Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from room_use_incidents where id=? and room_id=? and status<>'REPORTED')
            """,Boolean.class,input.incidentId(),room)))
            throw ApiException.bad("EQUIPMENT_SOURCE","Sự cố chưa được kiểm tra hoặc không thuộc phòng này.");
        if (input.returnSessionId()!=null && !Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from room_use_returns r join room_return_inspections i using(session_id)
                where r.session_id=? and r.room_id=?)
            """,Boolean.class,input.returnSessionId(),room)))
            throw ApiException.bad("EQUIPMENT_SOURCE","Hồ sơ trả phòng chưa được kiểm tra hoặc không thuộc phòng này.");
    }

    private void saveHistory(int writes,User user,long room,String type,String kind,Long incident,Long returned) {
        if (writes!=1) throw ApiException.conflict("Danh mục hoặc kiểm kê đã thay đổi. Vui lòng tải lại dữ liệu.");
        db.update("""
            insert into room_equipment_history(room_id,type_code,event_kind,actor_id,recorded_at,incident_id,return_session_id,snapshot)
            select room_id,type_code,?,?,?,?,?,jsonb_build_object('standardCount',standard_count,'actualCount',effective_actual_count,
                'goodCount',effective_good_count,'damagedCount',effective_damaged_count,'maintenanceCount',effective_maintenance_count,
                'missingCount',case when effective_actual_count is not null then greatest(standard_count-effective_actual_count,0) end,
                'demoCatalog',demo_catalog,'note',note)
            from effective_room_equipment where room_id=? and type_code=?
            """,kind,user.id(),Timestamp.from(clock.instant()),incident,returned,room,type);
    }

    private void requireRoom(long room) {
        if (!Boolean.TRUE.equals(db.queryForObject("select exists(select from rooms where id=? and listed)",Boolean.class,room)))
            throw new ApiException(404,"ROOM_NOT_FOUND","Không tìm thấy phòng trong danh mục.");
    }

    private void requireOperator(User user) {
        if (!user.is("PDT") && !user.is("LECTURE_STAFF")) throw ApiException.forbidden();
    }

    String handoverSnapshot(long room, HandoverService.Inspection inspection, tools.jackson.databind.json.JsonMapper json) {
        tools.jackson.databind.node.ObjectNode snapshot=json.valueToTree(inspection);
        var reference=handoverReference(room);
        if (!reference.isEmpty()) snapshot.set("catalogReference",json.valueToTree(reference));
        return json.writeValueAsString(snapshot);
    }

    List<Map<String,Object>> handoverReference(long room) {
        return db.query("""
            select e.type_code code,t.name,t.unit,e.standard_count,e.actual_count,e.good_count,
                   e.damaged_count,e.maintenance_count,e.demo_catalog
            from room_equipment e join equipment_types t on t.code=e.type_code
            where e.room_id=? and (e.standard_count>0 or e.actual_count>0) order by t.sort_order
            """,Db.MAP,room);
    }
}
