package vn.edu.uet.booking;

import java.sql.Timestamp;
import java.time.*;
import java.time.format.DateTimeFormatter;
import static vn.edu.uet.booking.BusinessCalendar.earlier;
import static vn.edu.uet.booking.BusinessCalendar.later;
import vn.edu.uet.booking.mail.MailConfiguration;
import vn.edu.uet.booking.mail.BookingMailContent;
import vn.edu.uet.booking.mail.MailPolicy;
import vn.edu.uet.booking.mail.MailConfiguration.Settings;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class BookingService {
    private final JdbcTemplate db;
    private final AuthService auth;
    private final RepresentativeService representatives;
    private final Clock clock;
    private final Duration confirmationDuration;
    private final String publicUrl;
    private final boolean demo;
    private final boolean demoEmailFailure;
    private final boolean smtpRequested;
    private QuickDemoPolicy timing=QuickDemoPolicy.normal();

    @org.springframework.beans.factory.annotation.Autowired
    void quickDemoPolicy(QuickDemoPolicy timing) { this.timing=timing; }

    private static final Duration MINIMUM_REVIEW_TIME = Duration.ofMinutes(30);
    private static final Duration URGENT_REVIEW_TIME = Duration.ofHours(3);
    private static final DateTimeFormatter MAIL_TIME = DateTimeFormatter.ofPattern("HH:mm dd/MM/uuuu")
        .withZone(BookingRules.ZONE);
    private static final String DETAILS="""
        select b.*,(select c.completed_at from booking_request_completions c where c.request_id=b.id) completed_at,
        s.full_name student_name,coalesce(profile.student_code,s.user_code) student_code,s.email student_email,
        coalesce(case when rep.kind='CLASS' then rep.unit_name end,profile.class_code) student_class_code,
        coalesce(rep.unit_name,o.name) organization_name,coalesce(rep.kind,o.type) organization_type,
        coalesce(rep.signer_name,a.full_name) approver_name,coalesce(rep.signer_email,a.email) approver_email,
        rep.signer_role,rep.club_id,rep.academic_year,
        r.name room_name,r.capacity room_capacity,r.building,
        exists(select 1 from booking_approvals d where d.request_id=b.id and
            ((b.status='PENDING_CONFIRMATION' and d.level=1) or (b.status='PENDING_REVIEW' and d.level=2))) decision_pending,
        (select d.approved from booking_approvals d where d.request_id=b.id and d.level=1) level_one_approved,
        exists(select 1 from booking_approvals d where d.request_id=b.id and d.level=2) level_two_decided,
        (select d.approved from booking_approvals d where d.request_id=b.id and d.level=2) level_two_approved,
        exists(select from booking_audit x where x.request_id=b.id and x.action='REVIEW_REJECTED_CONFLICT') review_rejected_conflict,
        (select x.created_at from booking_audit x where x.request_id=b.id and x.action='STUDENT_CANCELLED'
            and x.to_status='CANCELLED' order by x.id desc limit 1) student_cancelled_at,
        exists(select from booking_audit x where x.request_id=b.id and x.action='REPLACED_BY_APPROVED_REVISION') replaced_by_revision,
        (select max(t.expires_at) from confirmation_tokens t where t.request_id=b.id and b.status='PENDING_CONFIRMATION'
            and not t.revoked and t.used_at is null and t.expires_at>?
            and (b.confirmation_safe_at is null or b.confirmation_first_delivered_at is not null)) link_expires_at,
        (select t.issued_at + 3 * (t.expires_at - t.issued_at) from confirmation_tokens t
            where t.request_id=b.id and t.reminder=0 and b.confirmation_safe_at is null
            and b.status='PENDING_CONFIRMATION') legacy_confirmation_end,
        (select x.id from booking_requests x where x.revision_of_id=b.id and x.status in ('SUBMITTING','PENDING_CONFIRMATION','PENDING_REVIEW') limit 1) pending_revision_id
        from booking_requests b join users s on s.id=b.student_id join organizations o on o.id=b.organization_id
        join users a on a.id=b.approver_id join rooms r on r.id=b.room_id
        left join booking_representatives rep on rep.request_id=b.id
        left join academic_student_accounts directory on directory.user_id=b.student_id
        left join academic_students profile on profile.student_code=directory.student_code
        """;
    public BookingService(JdbcTemplate db,AuthService auth,RepresentativeService representatives,Clock clock,
        @Value("${app.confirmation-duration:PT8H}") Duration confirmationDuration,
        @Value("${app.public-url:http://localhost:5173}") String publicUrl,@Value("${app.demo:true}") boolean demo,@Value("${app.demo-email-failure:false}") boolean demoEmailFailure, Settings mail) {
        this.db=db;this.auth=auth;this.representatives=representatives;this.clock=clock;this.confirmationDuration=confirmationDuration;this.publicUrl=publicUrl;this.demo=demo;this.demoEmailFailure=demo && demoEmailFailure;this.smtpRequested=demo && mail.enabled();
    }
    private Timestamp now() { return Timestamp.from(clock.instant()); }
    private Timestamp at(Instant value) { return Timestamp.from(value); }
    /** Coarse-grained P1 mutation mutex, complemented by room locks and the database exclusion constraint. */
    private void lock() { db.execute("select pg_advisory_xact_lock(71001001)"); }
    private Map<String,Object> row(long id) {
        var rows=db.query("select * from booking_requests where id=? for update",Db.MAP,id);
        if(rows.isEmpty()) throw new ApiException(404,"NOT_FOUND","Không tìm thấy yêu cầu.");
        return rows.getFirst();
    }
    private List<Map<String,Object>> ancestry(long id) {
        return db.query("with recursive ancestors as (select b.*,0 depth from booking_requests b where id=? union all select b.*,a.depth+1 from booking_requests b join ancestors a on b.id=a.revision_of_id) select * from ancestors order by depth",Db.MAP,id);
    }
    private Long approvedAncestor(Map<String,Object> r) {
        return ancestry(Db.id(r,"id")).stream().filter(a->"APPROVED".equals(status(a))).map(a->Db.id(a,"id")).findFirst().orElse(null);
    }
    private String status(Map<String,Object> r) { return (String)r.get("status"); }
    private void visible(User u,Map<String,Object> r) {
        if(u.is("PDT") || (u.is("STUDENT") && Db.id(r,"studentId")==u.id()) || ((!u.is("STUDENT")) && Db.id(r,"approverId")==u.id())) return;
        throw ApiException.forbidden();
    }
    public List<Map<String,Object>> organizations(User u) {
        String filter=u.is("STUDENT") ? """
            and (exists(select from organization_members m where m.organization_id=o.id and m.user_id=? and m.can_book)
                or (o.type='CLASS' and exists(
                    select from academic_student_accounts a join academic_students profile using(student_code)
                    join academic_class_advisors class_advisor on class_advisor.class_code=profile.class_code
                        and class_advisor.academic_year='2026-2027'
                    where a.user_id=? and profile.directory_scope='IN_SCOPE' and o.class_code=profile.class_code
                        and class_advisor.teacher_key=link.teacher_key)
                    and not exists(select from organization_members m where m.organization_id=o.id and m.user_id=?)))
            """ : u.is("PDT") ? "" : " and o.approver_id=?";
        String sql="""
            select o.id,o.name,o.type,o.club_id,o.confirmer_role,o.approver_id,
                coalesce(t.full_name,u.full_name) approver_name,coalesce(t.email,u.email) approver_email
            from organizations o join users u on u.id=o.approver_id
            left join academic_teacher_accounts link on link.user_id=u.id
            left join academic_teachers t on t.teacher_key=link.teacher_key where o.active
            """+filter+" order by o.type,o.name";
        if (u.is("STUDENT")) return db.query(sql,Db.MAP,u.id(),u.id(),u.id());
        return filter.isEmpty()?db.query(sql,Db.MAP):db.query(sql,Db.MAP,u.id());
    }
    public List<Map<String,Object>> rooms(User u,Instant start,Instant end,int attendees,Long revisionOfId,BookingMode mode,boolean recommend,String representativeType) {
        if (!Set.of("CLASS","CLUB","OTHER").contains(representativeType))
            throw ApiException.bad("INVALID_REPRESENTATIVE","Chọn đối tượng đại diện hợp lệ.");
        boolean standardOnly=u.is("STUDENT") && !"OTHER".equals(representativeType);
        if (u.is("STUDENT") && !standardOnly && !representatives.canRepresentResearch(u)) throw ApiException.forbidden();
        Long ignoreRequest=null;
        if(revisionOfId!=null) {
            u.require("STUDENT");var original=row(revisionOfId);visible(u,original);
            ignoreRequest=approvedAncestor(original);
        }
        // Keep the unfiltered catalogue and PĐT teaching-room lookup compatible.
        var slots = !recommend && start == null && end == null ? List.of(new BookingMode.Slot(null,null)) :
            mode.sessions(start,end,attendees,clock.instant(),u.is("STUDENT"),timing);
        List<Object> args = new ArrayList<>();
        args.add(start == null ? null : at(start));
        args.add(end == null ? null : at(end));
        for (var slot : slots) {
            args.add(slot.start() == null ? null : at(slot.start()));
            args.add(slot.end() == null ? null : at(slot.end()));
        }
        args.add(attendees);
        args.add(ignoreRequest);
        args.add(standardOnly);
        args.add(standardOnly);
        String values = String.join(",", Collections.nCopies(slots.size(), "(?::timestamptz,?::timestamptz)"));
        // Ranking sees only rooms that passed the existing checks for every slot.
        String result = recommend ? """
            select *,capacity = min(capacity) over () as recommended
            from candidates where reason is null
            order by recommended desc, floor_no asc nulls last, building asc nulls last, name asc, id asc
            """ : "select * from candidates order by name";
        var rooms = db.query("""
            with coverage as (
                select exists(select from academic_timetable_coverage
                    where first_day <= (?::timestamptz at time zone 'Asia/Ho_Chi_Minh')::date
                      and last_day >= (?::timestamptz at time zone 'Asia/Ho_Chi_Minh')::date) covers_request
            ), candidates as (
                select id,name,building,floor_no,capacity,category,
                    case when exists(select from room_return_safety_blocks hold
                        where hold.room_id=r.id and hold.cleared_at is null) then 'LOCKED' else status end status,
                    note,loan_authorized,timetable_verified,
                    case when catalog_source='CSV' and not loan_authorized then 'ACADEMIC_ONLY' else 'STANDARD' end room_scope,
                    (timetable_verified and covers_request) timetable_covered,
                    (select failure from (values %s) as slot(s,e)
                     cross join lateral (select p1_room_reason(r,s,e,?,?::bigint,?) as failure offset 0) result
                     where failure is not null order by s limit 1) reason
                from rooms r cross join coverage where listed and (not ? or catalog_source<>'CSV' or loan_authorized)
            )
            %s
            """.formatted(values,result),Db.MAP,args.toArray());
        for(var r:rooms) {
            boolean available=r.get("reason")==null;
            r.put("available",available);
            if(available) r.put("reason","Phòng đáp ứng điều kiện tra cứu; chưa giữ chỗ.");
        }
        return rooms;
    }

    private String roomReason(Map<String,Object> room,Instant start,Instant end,int attendees,Long ignoreRequest,boolean needsLoan) {
        return db.queryForObject("select p1_room_reason(r,?,?,?,?::bigint,?) from rooms r where id=?",
            String.class,at(start),at(end),attendees,ignoreRequest,needsLoan,Db.id(room,"id"));
    }
    private List<BookingMode.Slot> validate(User u,BookingInput in,Long ignoreRequest) {
        u.require("STUDENT");
        boolean standard=in.representative()==null || !"OTHER".equals(in.representative().type());
        if (!standard && !representatives.canRepresentResearch(u)) throw ApiException.forbidden();
        var scopes = db.queryForList("""
            select s.directory_scope from academic_student_accounts link join academic_students s using (student_code)
            where link.user_id=? for share of s,link
            """, String.class, u.id());
        if (!scopes.isEmpty() && !"IN_SCOPE".equals(scopes.getFirst()))
            throw new ApiException(403, "STUDENT_OUT_OF_SCOPE", "Hồ sơ ngoài danh mục đăng ký hiện hành.");
        var slots = in.bookingMode().sessions(in.startAt().toInstant(),in.endAt().toInstant(),in.attendees(),clock.instant(),true,timing);
        var rooms=db.query("select * from rooms where id=? for update",Db.MAP,in.roomId());
        if(rooms.isEmpty()) throw ApiException.bad("UNKNOWN_ROOM","Phòng không tồn tại.");
        for (var slot : slots) {
            String reason = roomReason(rooms.getFirst(),slot.start(),slot.end(),in.attendees(),ignoreRequest,standard);
            if (reason != null) throw ApiException.conflict(reason);
        }
        if(in.purpose()==null || in.purpose().trim().length()<10 || in.purpose().length()>2000) throw ApiException.bad("PURPOSE_REQUIRED","Mục đích sử dụng cần từ 10 đến 2000 ký tự.");
        return slots;
    }
    private Instant registrationDeadline(Instant firstUse, boolean accepted) {
        if (timing.enabled()) return null;
        var calendar = businessCalendar();
        Instant current = clock.instant();
        Instant safe = calendar.beforeWorking(firstUse, MINIMUM_REVIEW_TIME);
        if (!current.isBefore(safe))
            throw ApiException.bad("PDT_REVIEW_TIME_UNAVAILABLE","Không còn đủ thời gian làm việc để Phòng Đào tạo xét duyệt. Vui lòng điều chỉnh lịch đăng ký.");
        if (!accepted && current.plus(Duration.ofHours(24)).isAfter(safe))
            throw new ApiException(409,"PDT_REVIEW_TIME_RISK","Nguy cơ không được xét duyệt kịp thời",safe);
        return safe;
    }

    private Instant safeConfirmation(Map<String,Object> request, BusinessCalendar calendar) {
        Instant use = Db.time(request,"startAt");
        if (timing.enabled() || use == null) return null;
        Instant currentSafe = calendar.beforeWorking(use, MINIMUM_REVIEW_TIME);
        Instant saved = Db.time(request,"confirmationSafeAt");
        return saved == null ? currentSafe : earlier(saved, currentSafe);
    }

    private Instant confirmationEnd(Map<String,Object> request, BusinessCalendar calendar) {
        Instant safe = safeConfirmation(request,calendar);
        Instant expiry = Db.time(request,"confirmationExpiresAt");
        if (expiry == null) expiry = Db.time(request,"legacyConfirmationEnd");
        if (expiry == null) return safe;
        return safe == null ? expiry : earlier(safe,expiry);
    }

    // A first email can be sent before the first successful delivery starts the token window.
    public boolean confirmationDeliveryOpen(Map<String,Object> request, Instant current) {
        if (timing.enabled()) return true;
        Instant end = confirmationEnd(request,businessCalendar());
        return end == null || current.isBefore(end);
    }

    private boolean confirmationOpen(Map<String,Object> request, Instant now, BusinessCalendar calendar) {
        if (timing.enabled()) return true;
        Instant end = confirmationEnd(request,calendar);
        return (end == null || now.isBefore(end))
            && (request.get("confirmationSafeAt") == null || request.get("confirmationFirstDeliveredAt") != null);
    }

    private String payload(BookingInput in,Long revision) {
        var rep=in.representative();
        // Preserve hashes of historical retries. Length-prefix user-entered fields to avoid delimiter ambiguity.
        String representation="";
        if (rep!=null) {
            var parts=Arrays.asList(rep.type(),rep.clubId(),rep.groupName(),rep.signerName(),rep.signerEmail(),rep.signerRole());
            var encoded=new StringBuilder("v12:");
            for (var part:parts) {
                String value=Objects.toString(part,"");
                encoded.append(value.length()).append(':').append(value);
            }
            representation=encoded.toString();
        }
        return AuthService.hash(representation+in.organizationId()+"|"+in.approverId()+"|"+in.roomId()+"|"+in.purpose().trim()+"|"+in.startAt().toInstant()+"|"+in.endAt().toInstant()+"|"+in.attendees()+"|"+revision+(in.bookingMode()==BookingMode.SINGLE_DAY?"":"|"+in.bookingMode()));
    }
    @Transactional public Map<String,Object> submit(User u,BookingInput in) { lock();return insert(u,in,null); }
    private Map<String,Object> insert(User u,BookingInput in,Long revision) {
        return insert(u,in,revision,null);
    }

    private Map<String,Object> insert(User u,BookingInput in,Long revision,Long source) {
        String hash=source==null ? payload(in,revision) : AuthService.hash("reapply:"+source+":"+payload(in,null));
        var duplicate=db.query("select * from booking_requests where student_id=? and idempotency_key=?",Db.MAP,u.id(),in.idempotencyKey());
        if(!duplicate.isEmpty()) {
            if(!hash.equals(duplicate.getFirst().get("payloadHash"))) throw ApiException.conflict("Mã gửi lại đã được dùng cho nội dung khác. Vui lòng tạo thao tác mới.");
            return detail(u,Db.id(duplicate.getFirst(),"id"));
        }
        var slots = validate(u,in,revision==null?null:approvedAncestor(row(revision)));
        Instant safe = registrationDeadline(slots.getFirst().start(), Boolean.TRUE.equals(in.acceptReviewRisk()));
        var representative=representatives.resolve(u,in);
        long id=Objects.requireNonNull(db.queryForObject("select nextval(pg_get_serial_sequence('booking_requests','id'))",Long.class));
        String code="P1-"+String.format("%06d",id);
        db.update("insert into booking_requests(id,code,student_id,organization_id,approver_id,room_id,purpose,start_at,end_at,attendees,status,created_at,revision_of_id,idempotency_key,payload_hash,confirmation_duration,booking_mode,confirmation_safe_at,confirmation_expires_at) values (?,?,?,?,?,?,?,?,?,?,'SUBMITTING',?,?,?,?,?,?,?,?)",id,code,u.id(),representative.organizationId(),representative.approverId(),in.roomId(),in.purpose().trim(),at(in.startAt().toInstant()),at(in.endAt().toInstant()),in.attendees(),now(),revision,in.idempotencyKey(),hash,confirmationDuration.toString(),in.bookingMode().name(),safe==null?null:at(safe),safe==null?null:at(safe));
        representatives.save(id,representative);
        for (var slot : slots)
            db.update("insert into booking_sessions(request_id,start_at,end_at) values (?,?,?)",id,at(slot.start()),at(slot.end()));
        audit(id,u.id(),"SUBMITTED",null,"SUBMITTING",revision==null?"Tiếp nhận yêu cầu; đang khởi tạo quy trình Camunda.":"Yêu cầu điều chỉnh #"+revision+"; lịch đã chốt được giữ nguyên đến khi điều chỉnh được duyệt.","submitted:"+id);
        if(source!=null) audit(id,u.id(),"REAPPLIED",null,null,"Đăng ký lại từ yêu cầu #"+source+".","reapplied:"+id);
        if(revision!=null) audit(revision,u.id(),"REVISION_REQUESTED",null,null,"Đã tạo đơn điều chỉnh "+code+"; lịch gốc vẫn có hiệu lực nếu đã được duyệt.","revision:"+id);
        return detail(u,id);
    }
    @Transactional public Map<String,Object> revise(User u,long id,BookingInput in) {
        lock();u.require("STUDENT");var old=row(id);visible(u,old);
        var duplicate=db.query("select id from booking_requests where student_id=? and idempotency_key=?",Db.MAP,u.id(),in.idempotencyKey());
        if(!duplicate.isEmpty()) return insert(u,in,id);
        if("CANCELLED".equals(status(old))) throw ApiException.conflict("Yêu cầu đã hủy không thể chỉnh sửa. Vui lòng tạo yêu cầu mới.");
        if(!Db.time(old,"startAt").isAfter(clock.instant())) throw ApiException.conflict("Đã đến giờ sử dụng; điều chỉnh P1 không còn khả dụng.");
        long lineageRoot=Db.id(ancestry(id).getLast(),"id");
        if(Boolean.TRUE.equals(db.queryForObject("with recursive family as (select id,status from booking_requests where id=? union all select b.id,b.status from booking_requests b join family f on b.revision_of_id=f.id) select exists(select 1 from family where id<>? and status in ('SUBMITTING','PENDING_CONFIRMATION','PENDING_REVIEW'))",Boolean.class,lineageRoot,id))) throw ApiException.conflict("Đang có đơn điều chỉnh khác chờ xử lý. Vui lòng xử lý hoặc hủy đơn đó trước.");
        // Validate before changing the prior pending process, so failures leave it intact.
        validate(u,in,approvedAncestor(old));
        if(Set.of("SUBMITTING","PENDING_CONFIRMATION","PENDING_REVIEW").contains(status(old))) {
            transition(old,"CANCELLED",u.id(),"REPLACED_BY_REVISION","Thay bằng đơn điều chỉnh mới.","replace-pending:"+id);
            revoke(id);command(id,"CANCEL",null,"Thay bằng đơn điều chỉnh",u.id());
        }
        return insert(u,in,id);
    }
    @Transactional public Map<String,Object> reapply(User u,long id,BookingInput in) {
        lock();
        u.require("STUDENT");
        var source=row(id);
        visible(u,source);
        var state=status(source);
        if (!Set.of("CANCELLED","SUPERSEDED","REJECTED","EXPIRED","REVIEW_EXPIRED","CONFLICT").contains(state)) {
            if ("PENDING_REVIEW".equals(state)) source.put("levelTwoDecided",hasApproval(id,2));
            showReviewExpiry(source,businessCalendar());
            studentSessionOutcomes(List.of(source));
            if (!"REVIEW_EXPIRED".equals(status(source)) && ((List<?>)source.get("sessionOutcomes")).isEmpty())
                throw ApiException.conflict("Yêu cầu này chỉ có thể điều chỉnh theo quy trình hiện hành.");
        }
        // A new application checks every booking, including any surviving slots of the original.
        return insert(u,in,null,id);
    }

    public List<Map<String,Object>> list(User u) {
        String clause=u.is("PDT")?"":u.is("STUDENT")?" where b.student_id=?":" where b.approver_id=?";
        var results=clause.isEmpty()?db.query(DETAILS+" order by b.created_at,b.confirmed_at nulls last,b.id",Db.MAP,now()):db.query(DETAILS+clause+" order by b.created_at,b.confirmed_at nulls last,b.id",Db.MAP,now(),u.id());
        var calendar = businessCalendar();
        for(var r:results) { showReviewExpiry(r,calendar); addReviewSla(u,r,calendar); r.remove("payloadHash");r.remove("idempotencyKey"); }
        if (u.is("STUDENT")) studentSessionOutcomes(results);
        return results;
    }
    private void studentSessionOutcomes(List<Map<String,Object>> requests) {
        if (requests.isEmpty()) return;
        var rows=new org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate(db).query("""
            select s.request_id,s.id session_id,s.start_at,room.name room_name,
                case when x.initiated_by_student then 'STUDENT_CANCELLED'
                     when x.session_id is not null then 'PDT_CANCELLED'
                     when h.status='OVERDUE' then 'NO_SHOW'
                     when h.status='FAILED' then 'HANDOVER_FAILED'
                     when ret.incident_id is not null then 'ENDED_EARLY' end outcome,
                case when ret.incident_id is not null then incident.response else coalesce(x.reason,h.failure_reason) end reason,
                coalesce(x.cancelled_at,h.ended_at) handover_outcome_at,
                coalesce(early.occurred_at,ret.submitted_at) early_at,
                coalesce(cancelled_by.full_name,acted_by.full_name,early_by.full_name) actor_name,
                p.status use_status
            from booking_sessions s join booking_requests b on b.id=s.request_id
            left join room_calendar cal on cal.request_id=b.id and cal.start_at=s.start_at and cal.kind='BOOKING'
            left join room_use_sessions p on p.session_id=s.id
            join rooms room on room.id=coalesce(p.room_id,cal.room_id,b.room_id)
            left join lateral (
                select handover.* from handover_slots slot
                join booking_handovers handover on handover.session_id=slot.handover_id
                where slot.session_id=s.id order by (handover.session_id=s.id) desc,handover.opens_at desc limit 1
            ) h on true
            left join booking_session_cancellations x on x.session_id=s.id
            left join users cancelled_by on cancelled_by.id=x.actor_id
            left join room_use_returns ret on ret.session_id=s.id
            left join room_use_incidents incident on incident.id=ret.incident_id
            left join lateral (
                select actor_id,occurred_at from room_use_events
                where session_id=s.id and kind in ('DECLINE','NO_REPLACEMENT') and outcome='RETURN_PENDING_INSPECTION'
                order by id desc limit 1
            ) early on true
            left join users early_by on early_by.id=early.actor_id
            left join lateral (
                select actor_id from handover_events where session_id=h.session_id and kind in ('DECIDE','NO_REPLACEMENT','OVERDUE')
                order by id desc limit 1
            ) recorded on true
            left join users acted_by on acted_by.id=recorded.actor_id
            where s.request_id in (:ids) order by s.start_at,s.id
            """, Map.of("ids",requests.stream().map(row->Db.id(row,"id")).toList()),Db.MAP);
        var byRequest=new HashMap<Long,List<Map<String,Object>>>();
        for (var row:rows) byRequest.computeIfAbsent(Db.id(row,"requestId"),key->new ArrayList<>()).add(row);
        for (var row:requests) {
            var sessions=byRequest.getOrDefault(Db.id(row,"id"),List.of());
            row.put("sessionCount",sessions.size());
            row.put("sessionOutcomes",sessions.stream().filter(item->item.get("outcome")!=null).toList());
        }
    }

    void requireConfirmationRecipient(User user,long id) {
        if (!(user.is("ADVISOR") || user.is("CLUB_MANAGER")) ||
            !Boolean.TRUE.equals(db.queryForObject("""
                select exists(select from booking_requests where id=? and approver_id=?)
                """,Boolean.class,id,user.id()))) throw ApiException.forbidden();
    }

    public Map<String,Object> detailForLink(User user, long id, String token) {
        if (token != null) requireConfirmationRecipient(user,id);
        var detail = detail(user, id);
        if (token != null && (user.is("ADVISOR") || user.is("CLUB_MANAGER"))
                && user.id() == Db.id(detail, "approverId")) {
            var calendar = businessCalendar();
            Instant current = clock.instant();
            boolean active = token.length() <= 100 && detail.get("linkExpiresAt") != null
                && confirmationOpen(detail,current,calendar)
                && Boolean.TRUE.equals(db.queryForObject("""
                    select exists(select 1 from confirmation_tokens
                    where request_id=? and token_hash=? and not revoked and used_at is null and expires_at>?)
                    """, Boolean.class, id, AuthService.hash(token), at(current)));
            detail.put("confirmationLinkValid", active);
        }
        return detail;
    }

    public Map<String,Object> detail(User u,long id) {
        var rows=db.query(DETAILS+" where b.id=?",Db.MAP,now(),id);
        if(rows.isEmpty()) throw new ApiException(404,"NOT_FOUND","Không tìm thấy yêu cầu.");
        var r=rows.getFirst();visible(u,r);
        var calendar = businessCalendar();
        showReviewExpiry(r,calendar);
        if (u.is("STUDENT")) studentSessionOutcomes(List.of(r));
        r.put("sessions", db.query("""
            select s.id,coalesce(c.room_id,b.room_id) room_id,room.name room_name,s.start_at,s.end_at,
                   x.reason cancellation_reason,x.cancelled_at,x.initiated_by_student,actor.full_name cancelled_by
            from booking_sessions s join booking_requests b on b.id=s.request_id
            left join room_calendar c on c.request_id=b.id and c.start_at=s.start_at and c.kind='BOOKING'
            join rooms room on room.id=coalesce(c.room_id,b.room_id)
            left join booking_session_cancellations x on x.session_id=s.id left join users actor on actor.id=x.actor_id
            where s.request_id=? order by s.start_at
            """,Db.MAP,id));
        if (u.is("PDT")) r.put("cancellableSessions",cancellableSessions(id));
        if (u.is("STUDENT")) {
            var eligible=studentCancellationSlots(r,clock.instant());
            r.put("studentCancellableSessions",eligible.stream().map(slot->slot.get("id")).toList());
        }
        addReviewSla(u,r,calendar);
        if ("PENDING_CONFIRMATION".equals(status(r)) && !timing.enabled()) {
            Instant end = confirmationEnd(r,calendar);
            r.put("confirmationExpiresAt",end);
            Instant link = Db.time(r,"linkExpiresAt");
            if (link != null && end != null) r.put("linkExpiresAt",end.isAfter(clock.instant()) ? earlier(link,end) : null);
        }
        r.put("reviewAllowed",!"REVIEW_EXPIRED".equals(status(r)) && reviewOpen() && Db.time(r,"startAt").isAfter(clock.instant()));
        if (u.is("PDT") && "PENDING_REVIEW".equals(status(r)) && !Boolean.TRUE.equals(r.get("decisionPending"))) {
            try { r.put("reviewAvailability",reviewAvailability(r)); }
            catch (DataAccessException failure) {
                r.put("reviewAvailability",new ReviewAvailability("UNKNOWN","Chưa kiểm tra được lịch phòng. Vui lòng tải lại.",List.of()));
            }
        }
        r.put("history",db.query("select a.id,a.action,a.from_status,a.to_status,a.reason,a.created_at,a.actor_id is not null performed_by_user,coalesce(u.full_name,'Hệ thống Camunda') actor_name from booking_audit a left join users u on u.id=a.actor_id where a.request_id=? order by a.created_at,a.id",Db.MAP,id));
        r.put("approvals",db.query("select a.id,a.level,a.approved,a.reason,a.created_at,u.full_name actor_name from booking_approvals a join users u on u.id=a.actor_id where a.request_id=? order by a.level",Db.MAP,id));
        // Never return hash, token or idempotency internals in request DTOs.
        r.remove("payloadHash");r.remove("idempotencyKey");
        return r;
    }
    @Transactional public Map<String,Object> confirm(User u,long id,String token,boolean approved,String reason) {
        lock();var r=row(id);visible(u,r);
        if(u.id()==Db.id(r,"studentId") || u.id()!=Db.id(r,"approverId") || !(u.is("ADVISOR") || u.is("CLUB_MANAGER"))) throw ApiException.forbidden();
        var prior=db.queryForList("select approved from booking_approvals where request_id=? and level=1",Boolean.class,id);
        if(!prior.isEmpty()) throw ApiException.conflict(prior.getFirst()
            ? "Yêu cầu đã được xác nhận thành công"
            : "Yêu cầu đã bị từ chối ở cấp 1.");
        if(!"PENDING_CONFIRMATION".equals(status(r))) throw ApiException.conflict("Yêu cầu không còn chờ xác nhận cấp 1.");
        representatives.checkCurrentSigner(id,u);
        requireReason(approved,reason);
        if(token==null || token.length()>100) throw ApiException.bad("TOKEN_REQUIRED","Vui lòng mở liên kết xác nhận trong email demo.");
        var tokens=db.query("select * from confirmation_tokens where request_id=? and token_hash=? for update",Db.MAP,id,AuthService.hash(token));
        if(tokens.isEmpty()) throw ApiException.bad("INVALID_TOKEN","Liên kết xác nhận không hợp lệ.");
        var t=tokens.getFirst();
        var calendar = businessCalendar();
        Instant decisionAt = clock.instant();
        if(Boolean.TRUE.equals(t.get("revoked")) || t.get("usedAt")!=null || !Db.time(t,"expiresAt").isAfter(decisionAt)
                || !confirmationOpen(r,decisionAt,calendar)) throw ApiException.conflict("Liên kết đã hết hạn, bị thay thế hoặc đã được sử dụng. Vui lòng kiểm tra email mới nhất.");
        db.update("update confirmation_tokens set used_at=? where id=?",at(decisionAt),Db.id(t,"id"));
        db.update("insert into booking_approvals(request_id,level,actor_id,approved,reason,created_at) values (?,1,?,?,?,?)",id,u.id(),approved,clean(reason),at(decisionAt));
        revoke(id);
        audit(id,u.id(),approved?"CONFIRM_ACCEPTED":"CONFIRM_REJECTED",status(r),status(r),clean(reason),"decision1:"+id);
        command(id,"CONFIRM",approved,clean(reason),u.id());
        return detail(u,id);
    }
    private record Occupation(Instant startAt, Instant endAt, String kind, boolean bufferOnly) {}
    private record AffectedSlot(Instant startAt, Instant endAt, String reason, List<Occupation> occupations) {}
    private record ReviewAvailability(String status, String reason, List<AffectedSlot> sessions) {}

    private ReviewAvailability reviewAvailability(Map<String,Object> request) {
        long id=Db.id(request,"id"), roomId=Db.id(request,"roomId");
        Long original=request.get("revisionOfId")==null ? null : approvedAncestor(row(Db.id(request,"revisionOfId")));
        var sessions=db.query("""
            select s.start_at,s.end_at,p1_room_reason(r,s.start_at,s.end_at,?,?::bigint,booking_needs_standard(s.request_id)) reason
            from booking_sessions s join rooms r on r.id=? where s.request_id=? order by s.start_at
            """,Db.MAP,request.get("attendees"),original,roomId,id);
        if (sessions.isEmpty()) return new ReviewAvailability("UNKNOWN","Chưa kiểm tra được lịch đăng ký. Vui lòng tải lại.",List.of());
        var affected=new ArrayList<AffectedSlot>();
        for (var session : sessions) {
            String issue=(String)session.get("reason");
            if (issue==null) continue;
            Instant start=Db.time(session,"startAt"), end=Db.time(session,"endAt");
            List<Occupation> overlaps=issue.startsWith("Trùng lịch ") ? db.query("""
                select c.start_at,c.end_at,c.kind,not (c.start_at<? and c.end_at>?) buffer_only
                from p1_calendar c where c.active and room_shares_resource(c.room_id,?)
                  and (c.kind<>'BOOKING' or c.request_id is distinct from ?::bigint)
                  and c.start_at<? and c.occupied_until>?
                order by c.start_at,c.end_at,c.kind
                """,(rs,n)->new Occupation(rs.getTimestamp(1).toInstant(),rs.getTimestamp(2).toInstant(),
                    rs.getString(3),rs.getBoolean(4)),at(end),at(start),roomId,original,at(end.plus(Duration.ofMinutes(15))),at(start))
                : List.of();
            affected.add(new AffectedSlot(start,end,issue,overlaps));
        }
        if (affected.isEmpty()) return new ReviewAvailability("AVAILABLE",null,List.of());
        var conflicts=affected.stream().filter(slot->!slot.occupations().isEmpty()).toList();
        if (conflicts.isEmpty()) {
            if (affected.stream().anyMatch(slot->slot.reason().startsWith("Trùng lịch ")))
                return new ReviewAvailability("UNKNOWN","Lịch phòng vừa thay đổi. Vui lòng tải lại.",List.of());
            return new ReviewAvailability("UNAVAILABLE",affected.getFirst().reason(),affected);
        }
        var first=conflicts.getFirst();
        boolean buffer=first.occupations().stream().allMatch(Occupation::bufferOnly);
        String roomName=db.queryForObject("select name from rooms where id=?",String.class,roomId);
        var date=DateTimeFormatter.ofPattern("dd/MM/uuuu").withZone(BookingRules.ZONE);
        var time=DateTimeFormatter.ofPattern("HH:mm").withZone(BookingRules.ZONE);
        String reason="Phòng "+roomName+(buffer ? " không đáp ứng khoảng đệm 15 phút trước hoặc sau lịch sử dụng"
            : " đã có lịch sử dụng trùng với thời gian đăng ký")+" ngày "+date.format(first.startAt())
            +", từ "+time.format(first.startAt())+" đến "+time.format(first.endAt())+".";
        if (conflicts.size()>1) reason+=" Có "+conflicts.size()+" phiên bị ảnh hưởng.";
        return new ReviewAvailability("CONFLICT",reason+" Vui lòng lựa chọn phòng hoặc khung giờ khác.",affected);
    }

    @Transactional public Map<String,Object> review(User u,long id,boolean approved,String reason) {
        return review(u,id,approved,reason,false);
    }

    @Transactional public Map<String,Object> review(User u,long id,boolean approved,String reason,boolean scheduleConflict) {
        u.require("PDT");lock();var r=row(id);
        if ("REVIEW_EXPIRED".equals(status(r))) throw ApiException.conflict("Yêu cầu đã quá hạn xét duyệt.");
        if(!"PENDING_REVIEW".equals(status(r)) || !positive(id,1)) throw ApiException.conflict("Chỉ xét duyệt đơn đã được xác nhận hợp lệ ở cấp 1.");
        if(hasApproval(id,2)) throw ApiException.conflict("Quyết định đã được tiếp nhận. Vui lòng tải lại yêu cầu.");
        Instant deadline = reviewDeadline(r);
        if (!clock.instant().isBefore(deadline)) throw ApiException.conflict("Yêu cầu đã quá hạn xét duyệt.");
        if(!reviewOpen()) throw ApiException.conflict("Hiện ngoài giờ xét duyệt.");
        if(!Db.time(r,"startAt").isAfter(clock.instant())) throw ApiException.conflict("Đã đến giờ sử dụng; không được xử lý/chốt lịch trong quá khứ.");
        if (approved && scheduleConflict) throw ApiException.bad("REVIEW_ACTION","Chọn một quyết định xét duyệt.");
        if (approved || scheduleConflict) {
            ReviewAvailability availability;
            try { availability=reviewAvailability(r); }
            catch (DataAccessException failure) {
                throw new ApiException(503,"REVIEW_CHECK_UNAVAILABLE","Chưa kiểm tra được lịch phòng. Vui lòng tải lại.");
            }
            if (approved && !"AVAILABLE".equals(availability.status()))
                throw new ApiException(409,"REVIEW_NOT_AVAILABLE",availability.reason());
            if (scheduleConflict) {
                if (!"CONFLICT".equals(availability.status()))
                    throw new ApiException(409,"REVIEW_CONFLICT_CHANGED","Xung đột chưa được xác nhận. Vui lòng tải lại trước khi quyết định.");
                reason=availability.reason();
            }
        }
        requireReason(approved,reason);
        if(approved) ensureFifo(r);
        // Sample again after validating the request, while the expiry worker is excluded.
        Instant decisionAt = clock.instant();
        if (!decisionAt.isBefore(deadline)) throw ApiException.conflict("Yêu cầu đã quá hạn xét duyệt.");
        if (!timing.enabled() && !businessCalendar().isWorking(decisionAt)) throw ApiException.conflict("Hiện ngoài giờ xét duyệt.");
        db.update("insert into booking_approvals(request_id,level,actor_id,approved,reason,created_at) values (?,2,?,?,?,?)",id,u.id(),approved,clean(reason),at(decisionAt));
        audit(id,u.id(),approved?"REVIEW_ACCEPTED":scheduleConflict?"REVIEW_REJECTED_CONFLICT":"REVIEW_REJECTED",status(r),status(r),clean(reason),"decision2:"+id);
        command(id,"REVIEW",approved,clean(reason),u.id());
        return detail(u,id);
    }
    private void ensureFifo(Map<String,Object> r) {
        var first=db.queryForList("""
            select b.id from booking_requests b
            where b.status='PENDING_REVIEW' and room_shares_resource(b.room_id,?)
              and (b.pdt_overdue_at is null or b.pdt_overdue_at>? or exists (
                select from booking_approvals a where a.request_id=b.id and a.level=2))
              and exists (
                select from booking_sessions other join booking_sessions mine
                  on other.start_at < mine.end_at + interval '15 minutes'
                 and mine.start_at < other.end_at + interval '15 minutes'
                where other.request_id=b.id and mine.request_id=?)
            order by b.created_at,b.confirmed_at,b.id limit 1
            """,Long.class,Db.id(r,"roomId"),now(),Db.id(r,"id"));
        if(!first.isEmpty() && first.getFirst()!=Db.id(r,"id")) throw ApiException.conflict("Cần xử lý đơn đăng ký sớm hơn #"+first.getFirst()+" cho cùng phòng/khung giờ trước (BR41).");
    }
    private boolean hasApproval(long id,int level) { return Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from booking_approvals where request_id=? and level=?)",Boolean.class,id,level)); }
    private boolean positive(long id,int level) { return Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from booking_approvals where request_id=? and level=? and approved)",Boolean.class,id,level)); }
    private void requireReason(boolean approved,String reason) { if(!approved && (reason==null || reason.trim().isEmpty())) throw ApiException.bad("REJECTION_REASON_REQUIRED","Vui lòng ghi rõ lý do từ chối.");if(reason!=null && reason.length()>2000) throw ApiException.bad("REASON_TOO_LONG","Lý do không được vượt 2000 ký tự."); }
    private String clean(String s) { return s==null?null:s.trim(); }
    private void command(long id,String type,Boolean approved,String reason,Long actor) {
        db.update("insert into workflow_commands(request_id,command_type,approved,reason,actor_id,created_at) values (?,?,?,?,?,?) on conflict(request_id,command_type) do nothing",id,type,approved,reason,actor,now());
    }
    private List<Map<String,Object>> studentCancellationSlots(Map<String,Object> request,Instant at) {
        if (request.get("illustrationKey")!=null || request.get("completedAt")!=null) return List.of();
        String state=status(request);
        long id=Db.id(request,"id");
        if ("APPROVED".equals(state)) return db.query("""
            select s.id,c.id calendar_id,c.room_id,r.name room_name,s.start_at,s.end_at,h.session_id handover_id
            from booking_sessions s join room_calendar c
                on c.request_id=s.request_id and c.start_at=s.start_at and c.kind='BOOKING' and c.active
            join rooms r on r.id=c.room_id
            left join booking_handovers h on h.session_id=s.id
            where s.request_id=? and coalesce(h.opens_at,p2_reception_opens_at(s.start_at))>?
              and (h.session_id is null or h.status in ('PENDING','INCIDENT'))
              and not exists(select from handover_records where session_id=s.id)
              and not exists(select from handover_daily_access where session_id=s.id)
              and not exists(select from room_use_sessions where session_id=s.id)
              and not exists(select from booking_session_cancellations where session_id=s.id)
            order by s.start_at
            """,Db.MAP,id,at(at));
        if (!Set.of("SUBMITTING","PENDING_CONFIRMATION","PENDING_REVIEW").contains(state)
            || ("PENDING_REVIEW".equals(state) && request.get("pdtOverdueAt")!=null
                && !at.isBefore(Db.time(request,"pdtOverdueAt")) && !hasApproval(id,2))) return List.of();
        return db.query("""
            select s.id from booking_sessions s where s.request_id=?
              and not exists(select from booking_sessions first where first.request_id=s.request_id
                  and p2_reception_opens_at(first.start_at)<=?)
              and not exists(select from booking_approvals where request_id=s.request_id and not approved)
              and not exists(select from confirmation_tokens t where t.request_id=s.request_id and t.reminder=2
                  and t.expires_at<=? and not exists(select from booking_approvals a where a.request_id=s.request_id and a.level=1))
            order by s.start_at
            """,Db.MAP,id,at(at),at(at));
    }

    @Transactional public Map<String,Object> cancel(User u,long id,UUID operationId) {
        lock();u.require("STUDENT");var request=row(id);visible(u,request);
        UUID operation=operationId==null ? UUID.randomUUID() : operationId;
        if (Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from booking_audit where request_id=? and actor_id=? and
                (event_key=? or (action='STUDENT_CANCELLED' and to_status='CANCELLED')))
            """,Boolean.class,id,u.id(),"student-cancel:"+id+":"+operation))) return detail(u,id);
        Instant time=clock.instant();
        var targets=studentCancellationSlots(request,time);
        if (targets.isEmpty())
            throw ApiException.conflict("Yêu cầu đã kết thúc hoặc các lượt còn lại đã đến thời điểm nhận phòng.");
        if (!"APPROVED".equals(status(request))) {
            finishStudentCancellation(request,u.id(),operation);
            return detail(u,id);
        }

        var affected=new ArrayList<String>();
        boolean reanchor=false;
        for (var slot:targets) {
            long session=Db.id(slot,"id");
            db.update("""
                insert into booking_session_cancellations
                    (session_id,request_id,actor_id,cancelled_at,operation_id,initiated_by_student)
                values (?,?,?,?,?,true)
                """,session,id,u.id(),at(time),operation);
            db.update("update room_calendar set active=false where id=?",slot.get("calendarId"));
            if (slot.get("handoverId")!=null) {
                withdrawHandover(session,null,time);
                reanchor=true;
            }
            suppressReceptionReminder(id,session);
            affected.add(slot.get("roomName")+" · "+MAIL_TIME.format(Db.time(slot,"startAt"))+
                " – "+MAIL_TIME.format(Db.time(slot,"endAt")));
        }
        boolean full=Boolean.TRUE.equals(db.queryForObject("""
            select not exists(select from booking_sessions s left join booking_session_cancellations x on x.session_id=s.id
                    where s.request_id=? and x.session_id is null)
                and not exists(select from room_use_sessions p join booking_sessions s on s.id=p.session_id where s.request_id=?)
            """,Boolean.class,id,id));
        if (full) finishStudentCancellation(request,u.id(),operation);
        else {
            String key="student-cancel:"+id+":"+operation;
            audit(id,u.id(),"STUDENT_CANCELLED_SESSIONS","APPROVED","APPROVED",null,key);
            notifyStudent(request,"Đã hủy một số lượt sử dụng","Bạn đã hủy các lượt sau lúc "+
                MAIL_TIME.format(time)+" (giờ Việt Nam).\n"+String.join("\n",affected),key);
            reconcileAfterScheduleCancellation(request,reanchor);
        }
        return detail(u,id);
    }

    private void finishStudentCancellation(Map<String,Object> request,long student,UUID operation) {
        long id=Db.id(request,"id");
        String key="student-cancel:"+id+":"+operation;
        stopStudentRequest(request,student,key);
        notifyStudent(request,"Yêu cầu mượn phòng đã được hủy",
            "Yêu cầu đăng ký mượn phòng của bạn đã được hủy thành công.\nThời điểm hủy: "+
                MAIL_TIME.format(clock.instant())+" (giờ Việt Nam).",key);
        notifyApprover(request,"Sinh viên đã hủy yêu cầu "+request.get("code")+".","cancel-approver:"+id);
        notifyPdt(request,"Sinh viên đã hủy yêu cầu "+request.get("code")+".","cancel-pdt:"+id);
        for (var child:db.query("""
            with recursive family as (select id from booking_requests where revision_of_id=?
                union all select b.id from booking_requests b join family f on f.id=b.revision_of_id)
            select b.* from booking_requests b join family f on f.id=b.id
            where b.status in ('SUBMITTING','PENDING_CONFIRMATION','PENDING_REVIEW')
            """,Db.MAP,id)) {
            long childId=Db.id(child,"id");
            stopStudentRequest(child,student,"student-cancel-parent:"+childId);
            notification(student,childId,"Đơn điều chỉnh dừng xử lý vì bạn đã hủy yêu cầu gốc.",
                "student-cancel-parent:"+childId);
        }
    }

    private void stopStudentRequest(Map<String,Object> request,long student,String key) {
        long id=Db.id(request,"id");
        transition(request,"CANCELLED",student,"STUDENT_CANCELLED",null,key);
        revoke(id);
        db.update("""
            update email_outbox set status='BLOCKED',last_error='BOOKING_CANCELLED'
            where request_id=? and (confirmation_token is not null or delivery_key like 'p2:%:open:%'
                or delivery_key like 'approved:%' or delivery_key like 'review-ready-student:%')
              and status in ('PENDING','FAILED','DEMO_READY','SENDING') and smtp_sent_at is null
            """,id);
        db.update("""
            update workflow_commands set processed_at=?,last_error='BOOKING_CANCELLED'
            where request_id=? and command_type<>'CANCEL' and processed_at is null
            """,now(),id);
        command(id,"CANCEL",null,null,student);
    }

    private void suppressReceptionReminder(long id,long session) {
        db.update("""
            update email_outbox set status='BLOCKED',last_error='SESSION_CANCELLED'
            where request_id=? and delivery_key like ? and smtp_sent_at is null
              and status in ('PENDING','FAILED','DEMO_READY','SENDING')
            """,id,"p2:"+session+":open:%");
    }

    private void withdrawHandover(long session,String reason,Instant now) {
        db.update("""
            update booking_handovers set status='WITHDRAWN',ended_at=?,failure_reason=?,proposed_room_id=null
            where session_id=?
            """,at(now),reason,session);
    }

    List<Map<String,Object>> cancellableSessions(long id) {
        return db.query("""
            select s.id,c.id calendar_id,r.name room_name,s.start_at,c.end_at,h.session_id handover_id
            from booking_sessions s join booking_requests b on b.id=s.request_id
            join room_calendar c on c.request_id=b.id and c.start_at=s.start_at and c.kind='BOOKING'
            join rooms r on r.id=c.room_id
            left join booking_handovers h on h.session_id=s.id
            where s.request_id=? and b.status='APPROVED' and b.illustration_key is null and c.active
              and not exists(select from room_use_sessions p where p.session_id=s.id)
              and not exists(select from handover_daily_access a where a.session_id=s.id)
              and not exists(select from handover_records rec where rec.session_id=s.id)
              and (h.status in ('PENDING','INCIDENT') and h.deadline_at>?
                or (h.session_id is null and b.booking_mode='CONSECUTIVE_DAYS' and s.start_at>?))
            order by s.start_at
            """,Db.MAP,id,now(),now());
    }

    @Transactional
    public Map<String,Object> cancelScheduledSessions(User user,long id,Long session,UUID operation,String reason) {
        user.require("PDT");
        lock();
        var booking=row(id);
        var replay=db.queryForList("""
            select distinct actor_id from booking_session_cancellations where request_id=? and operation_id=?
            """,Long.class,id,operation);
        if (!replay.isEmpty()) {
            if (replay.getFirst()!=user.id()) throw ApiException.conflict("Mã thao tác đã được sử dụng.");
            return detail(user,id);
        }
        String why=clean(reason);
        if (why==null || why.isEmpty() || why.length()>2000)
            throw ApiException.bad("CANCELLATION_REASON","Ghi rõ lý do hủy trong tối đa 2000 ký tự.");
        var targets=cancellableSessions(id).stream().filter(slot -> session==null || Db.id(slot,"id")==session).toList();
        if (targets.isEmpty()) throw ApiException.conflict("Lượt đã bàn giao, đã hủy hoặc không còn có thể hủy.");
        boolean reanchor=false;
        for (var slot : targets) {
            long day=Db.id(slot,"id");
            db.update("""
                insert into booking_session_cancellations(session_id,request_id,actor_id,cancelled_at,reason,operation_id)
                values (?,?,?,?,?,?)
                """,day,id,user.id(),now(),why,operation);
            db.update("update room_calendar set active=false where id=?",slot.get("calendarId"));
            if (slot.get("handoverId")!=null) {
                withdrawHandover(day,why,clock.instant());
                reanchor=true;
            }
            audit(id,user.id(),"PDT_SESSION_CANCELLED","APPROVED","APPROVED",why,"pdt-session-cancel:"+day);
            var format=java.time.format.DateTimeFormatter.ofPattern("HH:mm dd/MM/uuuu").withZone(BookingRules.ZONE);
            String message="Lịch "+booking.get("code")+" tại phòng "+slot.get("roomName")+
                " từ "+format.format(Db.time(slot,"startAt"))+" đến "+format.format(Db.time(slot,"endAt"))+
                " đã được Phòng Đào tạo hủy. Lý do: "+why;
            handoverNotice(id,Db.id(booking,"studentId"),"Phòng Đào tạo đã hủy lịch sử dụng",message,"pdt-session-cancel:"+day);
        }
        boolean anyActive=Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from room_calendar where request_id=? and kind='BOOKING' and active)
            """,Boolean.class,id));
        if (!anyActive && !Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from booking_sessions s join room_use_sessions p on p.session_id=s.id where s.request_id=?)
            """,Boolean.class,id))) {
            transition(booking,"CANCELLED",user.id(),"PDT_SCHEDULE_CANCELLED",why,"pdt-schedule-cancel:"+id);
            db.update("""
                update booking_handovers set status='WITHDRAWN',ended_at=?,failure_reason=coalesce(failure_reason,?)
                where session_id in (select id from booking_sessions where request_id=?)
                  and status in ('PENDING','INCIDENT')
                """,now(),why,id);
            for (var child:db.query("""
                with recursive family as (select id from booking_requests where revision_of_id=?
                    union all select b.id from booking_requests b join family f on b.revision_of_id=f.id)
                select b.* from booking_requests b join family f on f.id=b.id
                where b.status in ('SUBMITTING','PENDING_CONFIRMATION','PENDING_REVIEW')
                """,Db.MAP,id)) cancelRow(child,user.id(),"Lịch của đơn gốc đã được Phòng Đào tạo hủy.");
        } else reconcileAfterScheduleCancellation(booking,reanchor);
        return detail(user,id);
    }

    private void reconcileAfterScheduleCancellation(Map<String,Object> booking,boolean reanchor) {
        long id=Db.id(booking,"id");
        if (reanchor && "CONSECUTIVE_DAYS".equals(booking.get("bookingMode"))) db.update("""
            insert into booking_handovers(session_id,original_room_id,opens_at,deadline_at)
            select s.id,c.room_id,p2_reception_opens_at(s.start_at),p2_reception_deadline(s.start_at,s.end_at)
            from booking_sessions s join room_calendar c on c.request_id=s.request_id
                and c.start_at=s.start_at and c.kind='BOOKING' and c.active
            where s.request_id=? order by s.start_at limit 1 on conflict do nothing
            """,id);
        db.queryForObject("select mark_booking_completed_if_settled(?,?)",Boolean.class,id,now());
    }

    private void cancelRow(Map<String,Object> r,long actor,String reason) {
        long id=Db.id(r,"id");String prior=status(r);
        requireBeforeHandover(id);
        transition(r,"CANCELLED",actor,"CANCELLED",reason,"cancel:"+id);revoke(id);
        db.update("update room_calendar set active=false where request_id=?",id);
        command(id,"CANCEL",null,reason,actor);
        notifyStudent(r,"Yêu cầu đã hủy","Yêu cầu "+r.get("code")+" đã được hủy. "+reason,"cancel:"+id);
        notifyApprover(r,"Yêu cầu "+r.get("code")+" đã được hủy.","cancel-approver:"+id);
        if(Set.of("PENDING_REVIEW","APPROVED").contains(prior)) notifyPdt(r,"Sinh viên đã hủy yêu cầu "+r.get("code")+"; lịch đặt tương ứng (nếu có) đã được giải phóng.","cancel-pdt:"+id);
    }
    private void requireBeforeHandover(long id) {
        if(Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from handover_records r join booking_sessions s on s.id=r.session_id
                          where s.request_id=?)
            """,Boolean.class,id))) throw ApiException.conflict("Phòng đã bàn giao. Kết thúc sử dụng qua quy trình trả phòng.");
    }
    void handoverNotice(long requestId,long recipient,String subject,String message,String key) {
        handoverNotice(requestId,recipient,subject,message,key,false);
    }
    void handoverNotice(long requestId,long recipient,String subject,String message,String key,boolean failedUse) {
        notification(recipient,requestId,message,key);
        email(requestId,recipient,subject,message,null,null,key,false,failedUse);
    }
    private void revoke(long id) {
        db.update("update confirmation_tokens set revoked=true where request_id=? and used_at is null and not revoked",id);
        db.update("""
            update email_outbox set status='BLOCKED',last_error='CONFIRMATION_LINK_INACTIVE'
            where request_id=? and confirmation_token is not null and status in ('PENDING','FAILED','DEMO_READY')
            """,id);
    }
    private void audit(long id,Long actor,String action,String from,String to,String reason,String event) {
        db.update("insert into booking_audit(request_id,actor_id,action,from_status,to_status,reason,created_at,event_key) values (?,?,?,?,?,?,?,?) on conflict(event_key) do nothing",id,actor,action,from,to,reason,now(),event);
    }
    private void transition(Map<String,Object> r,String next,Long actor,String action,String reason,String event) {
        if(next.equals(status(r))) return;
        db.update("update booking_requests set status=? where id=?",next,Db.id(r,"id"));audit(Db.id(r,"id"),actor,action,status(r),next,reason,event);r.put("status",next);
    }
    private void email(long requestId,long recipient,String subject,String body,String token,Instant expires,String key) {
        email(requestId,recipient,subject,body,token,expires,key,false);
    }

    private void email(long requestId,long recipient,String subject,String body,String token,Instant expires,String key,boolean conflictRejection) {
        email(requestId,recipient,subject,body,token,expires,key,conflictRejection,false);
    }

    private void email(long requestId,long recipient,String subject,String body,String token,Instant expires,String key,
                       boolean conflictRejection,boolean failedUse) {
        var address=db.query("select role,full_name,coalesce(notification_email,email) address from users where id=? and active",Db.MAP,recipient);
        if (address.isEmpty()) return;
        var person=address.getFirst();
        String role=(String)person.get("role");
        if (!MailPolicy.allows(role, token != null)) return;
        String label=MailPolicy.recipientLabel(role);
        String state = smtpRequested ? "PENDING" : demoEmailFailure ? "FAILED" : "DEMO_READY";
        var request = db.query(DETAILS+" where b.id=?",Db.MAP,now(),requestId).getFirst();
        if ("ADVISOR".equals(role) && "OTHER".equals(request.get("organizationType"))) label="Giảng viên";
        var sessions=db.query("select start_at,end_at from booking_sessions where request_id=? order by start_at",Db.MAP,requestId);
        List<Map<String,Object>> reception=key.startsWith("approved:") ? db.query("""
            select h.opens_at,h.deadline_at from booking_handovers h join booking_sessions s on s.id=h.session_id
            where s.request_id=? order by h.opens_at
            """,Db.MAP,requestId) : List.of();
        String link=token==null ? null : MailConfiguration.confirmationLink(publicUrl,requestId,token);
        var name=person.get("fullName").toString();
        if (token!=null && request.get("approverName")!=null) name=request.get("approverName").toString();
        String text=BookingMailContent.render(request,sessions,reception,name,role,key,body,link,expires,conflictRejection,failedUse);
        String subjectCode=key.startsWith("student-cancel:") ? "" : " · "+request.get("code");
        String subjectName=name.replaceAll("[\\p{Cntrl}]+"," ").strip();
        String subjectLine = key.startsWith("p3:return-reminder:")
            ? "[StudentHub Demo][Sinh viên] Nhắc nhở trả phòng – "+request.get("code")
            : "[StudentHub Demo]["+label+"]["+subjectName+"] "+subject+subjectCode;
        db.update("""
            insert into email_outbox(request_id,recipient_user_id,to_email,subject,body,confirmation_token,
                expires_at,delivery_key,created_at,status,last_error,smtp_requested,attempts,centralized_delivery)
            values (?,?,?,?,?,?,?,?,?,?,?,?,?,true) on conflict(delivery_key) do nothing
            """,requestId,recipient,person.get("address"),subjectLine,text,token,expires==null?null:at(expires),
            key,now(),state,(!smtpRequested && demoEmailFailure)?"Lỗi gửi mô phỏng (DEMO_EMAIL_FAILURE=true)":null,
            smtpRequested,smtpRequested?0:1);
    }

    private void notification(long user,long request,String message,String key) { db.update("insert into notifications(user_id,request_id,message,created_at,event_key) values (?,?,?,?,?) on conflict(event_key) do nothing",user,request,message,now(),key); }
    void returnReminder(long request, long student, long session, String message) {
        email(request,student,"Nhắc nhở trả phòng",message,null,null,"p3:return-reminder:"+session);
    }

    private void notifyStudent(Map<String,Object> r,String subject,String message,String key) { long id=Db.id(r,"id");notification(Db.id(r,"studentId"),id,message,key);email(id,Db.id(r,"studentId"),subject,message,null,null,key); }
    private void notifyApprover(Map<String,Object> r,String message,String key) { notification(Db.id(r,"approverId"),Db.id(r,"id"),message,key); }
    private void notifyPdt(Map<String,Object> r,String message,String key) {
        for(Long id:db.queryForList("select id from users where role='PDT' and active",Long.class)) notification(id,Db.id(r,"id"),message,key+":"+id);
    }
    // These callbacks are invoked only by Camunda job workers. No frontend state simulation.
    @Transactional public void workflowInitialConfirmation(long id) {
        lock();var r=row(id);
        if(!Set.of("SUBMITTING","PENDING_CONFIRMATION").contains(status(r)) || hasApproval(id,1)) return;
        transition(r,"PENDING_CONFIRMATION",null,"CONFIRMATION_REQUESTED","Camunda đã tiếp nhận quy trình P1.","workflow-start:"+id);
        if (r.get("confirmationSafeAt") != null && !clock.instant().isBefore(confirmationEnd(r,businessCalendar()))) {
            expireConfirmation(r,"Đã hết hạn xác nhận trước khi gửi email xác nhận.");
            return;
        }
        issueToken(r,0);
    }
    private Duration confirmationWindow(Map<String,Object> request) {
        Duration saved = Duration.parse((String)request.get("confirmationDuration"));
        return saved.compareTo(Duration.ofHours(8)) > 0 ? Duration.ofHours(8) : saved;
    }

    // Callers hold the request row lock across delivery and deadline persistence.
    public void recordFirstConfirmationDelivery(long id, Instant delivered) {
        var request = row(id);
        if (request.get("confirmationSafeAt") == null || request.get("confirmationFirstDeliveredAt") != null) return;
        Instant safe = confirmationEnd(request,businessCalendar());
        Duration window = confirmationWindow(request);
        Instant linkExpiry = earlier(safe,delivered.plus(window));
        Instant expiry = earlier(safe,delivered.plus(window.multipliedBy(3)));
        db.update("""
            update booking_requests set confirmation_first_delivered_at=?, confirmation_expires_at=? where id=?
            """,at(delivered),at(expiry),id);
        db.update("update confirmation_tokens set expires_at=? where request_id=? and reminder=0",at(linkExpiry),id);
        db.update("update email_outbox set expires_at=? where delivery_key=?",at(linkExpiry),"confirmation:"+id+":0");
    }

    /** Same checkpoint for Camunda and recovery after a backend/broker outage. Null denotes a legacy timer. */
    @Transactional public Instant workflowConfirmationCheckpoint(long id) {
        lock();var request=row(id);
        if (request.get("confirmationSafeAt") == null) return null;
        Instant current = clock.instant();
        if (!Set.of("SUBMITTING","PENDING_CONFIRMATION").contains(status(request)) || hasApproval(id,1)) return current;
        Instant end = confirmationEnd(request,businessCalendar());
        if (!current.isBefore(end)) {
            expireConfirmation(request,"Đã hết hạn xác nhận hoặc không còn đủ thời gian xét duyệt.");
            return current;
        }
        Instant firstDelivered = Db.time(request,"confirmationFirstDeliveredAt");
        if (firstDelivered == null) return end;
        Duration window = confirmationWindow(request);
        int reminder = (int) Math.min(2,Duration.between(firstDelivered,current).dividedBy(window));
        if (reminder > 0) issueToken(request,reminder);
        return earlier(end, firstDelivered.plus(window.multipliedBy(reminder+1L)));
    }

    @Scheduled(fixedDelay=2000, initialDelay=2000)
    @Transactional public void reconcileConfirmationExpiry() {
        lock();
        for (long id : db.queryForList("""
            select b.id from booking_requests b
            where b.status in ('SUBMITTING','PENDING_CONFIRMATION') and b.confirmation_safe_at is not null
              and not exists(select from booking_approvals a where a.request_id=b.id and a.level=1)
              and (b.confirmation_expires_at<=? or (b.confirmation_first_delivered_at is not null and
                (select max(expires_at) from confirmation_tokens where request_id=b.id)<=?))
            order by b.confirmation_expires_at,b.id limit 100
            """,Long.class,now(),now())) workflowConfirmationCheckpoint(id);
        if (timing.enabled()) return;
        var affected = db.query("""
            select b.* from booking_requests b
            where b.status in ('SUBMITTING','PENDING_CONFIRMATION') and b.confirmation_safe_at is not null
              and not exists(select from booking_approvals a where a.request_id=b.id and a.level=1)
              and exists(select from business_holidays h where h.holiday_date between
                (b.confirmation_expires_at at time zone 'Asia/Ho_Chi_Minh')::date and
                (b.start_at at time zone 'Asia/Ho_Chi_Minh')::date)
            for update of b skip locked
            """,Db.MAP);
        if (!affected.isEmpty()) {
            var calendar = businessCalendar();
            Instant current = clock.instant();
            for (var request : affected) {
                Instant end = confirmationEnd(request,calendar);
                if (!current.isBefore(end)) {
                    expireConfirmation(request,"Không còn đủ thời gian xét duyệt.");
                } else if (end.isBefore(Db.time(request,"confirmationExpiresAt"))) {
                    long id = Db.id(request,"id");
                    db.update("update booking_requests set confirmation_expires_at=? where id=?",at(end),id);
                    db.update("""
                        update confirmation_tokens set expires_at=? where request_id=? and not revoked and expires_at>?
                        """,at(end),id,at(end));
                    db.update("""
                        update email_outbox set expires_at=? where request_id=? and confirmation_token is not null
                          and expires_at>?
                        """,at(end),id,at(end));
                }
            }
        }
        var legacy = db.query("""
            select b.*, t.issued_at + 3 * (t.expires_at - t.issued_at) legacy_confirmation_end
            from booking_requests b left join confirmation_tokens t on t.request_id=b.id and t.reminder=0
            where b.status='PENDING_CONFIRMATION' and b.confirmation_safe_at is null
              and not exists(select from booking_approvals a where a.request_id=b.id and a.level=1)
            """,Db.MAP);
        if (!legacy.isEmpty()) {
            var calendar = businessCalendar();
            Instant current = clock.instant();
            for (var request : legacy) if (!current.isBefore(confirmationEnd(request,calendar)))
                expireConfirmation(row(Db.id(request,"id")),"Không còn đủ thời gian xét duyệt.");
        }
    }

    private void issueToken(Map<String,Object> r,int reminder) {
        long id=Db.id(r,"id");
        if(Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from confirmation_tokens where request_id=? and reminder=?)",Boolean.class,id,reminder))) return;
        revoke(id);
        String token=auth.randomToken();
        Instant issued=clock.instant();
        Instant initial=issued;
        Duration frozenDuration=Duration.parse((String)r.get("confirmationDuration"));
        boolean dynamic = r.get("confirmationSafeAt") != null;
        if (dynamic) {
            initial = reminder == 0 ? issued : Db.time(r,"confirmationFirstDeliveredAt");
            frozenDuration = confirmationWindow(r);
        } else if(reminder>0) {
            var first=db.query("select issued_at,expires_at from confirmation_tokens where request_id=? and reminder=0",Db.MAP,id).getFirst();
            initial=Db.time(first,"issuedAt");
            frozenDuration=Duration.between(initial,Db.time(first,"expiresAt"));
        }
        Instant expiry=initial.plus(frozenDuration.multipliedBy(reminder+1L));
        if (dynamic) {
            Instant end = confirmationEnd(r,businessCalendar());
            expiry = (reminder == 0 && (smtpRequested || demoEmailFailure)) ? end : earlier(expiry,end);
        }
        db.update("insert into confirmation_tokens(request_id,token_hash,expires_at,issued_at,reminder) values (?,?,?,?,?)",id,AuthService.hash(token),at(expiry),at(issued),reminder);
        // Retain the absolute timer checkpoint for Camunda catch-up after downtime.
        // An elapsed window must never produce a fresh email or notification.
        if (!expiry.isAfter(issued)) return;
        if (dynamic && reminder == 0 && !smtpRequested && !demoEmailFailure)
            recordFirstConfirmationDelivery(id,issued);
        email(id,Db.id(r,"approverId"),reminder==0 ? "Yêu cầu xác nhận đăng ký mượn phòng" :
            "Nhắc xác nhận đăng ký mượn phòng lần "+reminder,"",token,expiry,"confirmation:"+id+":"+reminder);
        notification(Db.id(r,"approverId"),id,"Yêu cầu "+r.get("code")+" chờ bạn xác nhận. Vui lòng mở liên kết xác nhận còn hiệu lực.","confirm-notice:"+id+":"+reminder);
        if(reminder>0) audit(id,null,"CONFIRMATION_REMINDER",status(r),status(r),"Đã gửi nhắc lần "+reminder+"; liên kết cũ đã bị vô hiệu.","reminder:"+id+":"+reminder);
    }
    @Transactional public void workflowRotateConfirmation(long id,int reminder) {
        lock();var r=row(id);
        if(!"PENDING_CONFIRMATION".equals(status(r)) || hasApproval(id,1)) return;
        if(reminder<1 || reminder>2) throw new IllegalArgumentException("P1 allows at most two reminders");
        if (r.get("confirmationSafeAt") != null) workflowConfirmationCheckpoint(id);
        else {
            Instant end = r.get("startAt") == null ? null : confirmationEnd(r,businessCalendar());
            if (end != null && !clock.instant().isBefore(end)) expireConfirmation(r,"Không còn đủ thời gian xét duyệt.");
            else issueToken(r,reminder);
        }
    }
    @Transactional public void workflowExpireConfirmation(long id) {
        lock();var r=row(id);
        if(!"PENDING_CONFIRMATION".equals(status(r)) || hasApproval(id,1)) return;
        if (r.get("confirmationSafeAt") != null) {
            workflowConfirmationCheckpoint(id);
            return;
        }
        expireConfirmation(r,"Không có quyết định cấp 1 trước hạn xác nhận.");
    }

    private void expireConfirmation(Map<String,Object> r, String reason) {
        long id = Db.id(r,"id");
        revoke(id);
        transition(r,"EXPIRED",null,"CONFIRMATION_EXPIRED",reason,"expired:"+id);
        command(id,"CANCEL",null,reason,null);
        notifyStudent(r,"Quá hạn xác nhận","Yêu cầu "+r.get("code")+" đã quá hạn xác nhận. Không tự động chuyển PĐT. Bạn có thể điều chỉnh và gửi lại.","expired:"+id);
    }
    @Transactional public void workflowMarkReview(long id) {
        lock();var r=row(id);
        if(!"PENDING_CONFIRMATION".equals(status(r)) || !positive(id,1)) return;
        var when=db.queryForObject("select created_at from booking_approvals where request_id=? and level=1",Timestamp.class,id);
        db.update("update booking_requests set confirmed_at=? where id=?",when,id);
        revoke(id);
        var calendar = businessCalendar();
        Instant transferred = clock.instant();
        if (!timing.enabled() && transferred.isAfter(calendar.beforeWorking(Db.time(r,"startAt"),MINIMUM_REVIEW_TIME))) {
            expireReview(r,transferred,"Không còn đủ 30 phút làm việc để chuyển đến Phòng Đào tạo.");
            return;
        }
        db.update("update booking_requests set review_started_at=? where id=?",at(transferred),id);
        ensureReviewDeadlines(id);
        transition(r,"PENDING_REVIEW",null,"SENT_TO_PDT","Đã xác nhận cấp 1; Camunda chuyển đến PĐT.","review-ready:"+id);
        notifyStudent(r,"Đã xác nhận cấp 1","Yêu cầu "+r.get("code")+" đã được xác nhận cấp 1 và đang chờ PĐT xét duyệt.","review-ready-student:"+id);
        notifyPdt(r,"Yêu cầu "+r.get("code")+" đã đủ điều kiện xét duyệt cấp 2. Vui lòng xử lý theo thứ tự đăng ký.","review-ready-pdt:"+id);
        workflowPdtReminder(id);
    }
    @Transactional public String workflowFinalize(long id) {
        lock();var r=row(id);
        if("APPROVED".equals(status(r))) return "APPROVED"; // safe retry after job-completion response loss
        if(!"PENDING_REVIEW".equals(status(r)) || !positive(id,1) || !positive(id,2)) return "CONFLICT";
        Long original=r.get("revisionOfId")==null?null:approvedAncestor(row(Db.id(r,"revisionOfId")));
        boolean cancelledAncestor=ancestry(id).stream().skip(1).anyMatch(a->"CANCELLED".equals(status(a)) && Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from booking_audit where request_id=? and action in ('CANCELLED','STUDENT_CANCELLED'))",Boolean.class,Db.id(a,"id"))));
        Map<String,Object> previous=original==null?null:row(original);
        // Lock both rooms in a deterministic order, then atomically replace an approved revision's occupancy.
        List<Long> roomIds=new ArrayList<>();roomIds.add(Db.id(r,"roomId"));
        if(previous!=null) roomIds.add(Db.id(previous,"roomId"));
        for(Long roomId:roomIds.stream().distinct().sorted().toList()) db.queryForList("select id from rooms where id=? for update",roomId);
        String reason=null;
        if(cancelledAncestor) reason="Đơn gốc đã được sinh viên hủy, không tự khôi phục lịch.";
        var sessions=db.query("select start_at,end_at from booking_sessions where request_id=? order by start_at",Db.MAP,id);
        var room=db.query("select * from rooms where id=?",Db.MAP,Db.id(r,"roomId")).getFirst();
        int attendees=((Number)r.get("attendees")).intValue();
        if (sessions.isEmpty()) reason="Đơn chưa có lịch sử dụng.";
        boolean standard=Boolean.TRUE.equals(db.queryForObject("select booking_needs_standard(?)",Boolean.class,id));
        try {
            ensureFifo(r);
            if (original!=null) requireBeforeHandover(original);
            for (var session : sessions) {
                Instant start=Db.time(session,"startAt"), end=Db.time(session,"endAt");
                BookingRules.validateSlot(start,end,attendees,clock.instant(),false,timing);
                String failure=roomReason(room,start,end,attendees,original,standard);
                if (failure!=null) {
                    reason=start.atZone(BookingRules.ZONE).toLocalDate()+": "+failure;
                    break;
                }
            }
        } catch(ApiException e) { reason=e.getMessage(); }
        if(reason!=null) {
            transition(r,"CONFLICT",null,"FINAL_CHECK_FAILED",reason,"conflict:"+id);
            notifyStudent(r,"Xung đột khi chốt lịch","Chưa thể chốt lịch: "+reason+" Bạn có thể điều chỉnh phòng hoặc thời gian và gửi lại. Lịch gốc đã được duyệt (nếu có) được giữ nguyên.","conflict:"+id);
            notifyPdt(r,"Xung đột trước khi chốt "+r.get("code")+": "+reason,"conflict-pdt:"+id);
            return "CONFLICT";
        }
        if(previous!=null && "APPROVED".equals(status(previous))) {
            db.update("update room_calendar set active=false where request_id=?",original);
            transition(previous,"CANCELLED",null,"REPLACED_BY_APPROVED_REVISION","Lịch được thay thế sau khi đơn điều chỉnh "+r.get("code")+" hoàn tất xác nhận và xét duyệt.","replacement:"+id);
        }
        Long continuousKey=timing.enabled() && "CONSECUTIVE_DAYS".equals(r.get("bookingMode")) ? id : null;
        db.update("""
            insert into room_calendar(room_id,request_id,kind,title,start_at,end_at,occupied_until,continuous_booking_key)
            select ?,request_id,'BOOKING',?,start_at,end_at,end_at+interval '15 minutes',?
            from booking_sessions where request_id=? order by start_at
            """,Db.id(r,"roomId"),"Mượn phòng · "+r.get("code"),continuousKey,id);
        transition(r,"APPROVED",null,"BOOKING_COMMITTED","Camunda đã ghi lịch chính thức sau khi kiểm tra lại; P1 kết thúc.","approved:"+id);
        db.query("select p2_seed(?,?)", (rs,n)->true, id, now());
        notifyStudent(r,"Đặt phòng thành công","Yêu cầu "+r.get("code")+" đã được phê duyệt và ghi lịch chính thức. Xem thời gian nhận phòng trong Chi tiết yêu cầu.","approved:"+id);
        notifyApprover(r,"Yêu cầu "+r.get("code")+" đã được PĐT phê duyệt và chốt lịch.","approved-approver:"+id);
        return "APPROVED";
    }
    @Transactional public Instant workflowPdtReminder(long id) {
        lock();var request=row(id);
        if (!"PENDING_REVIEW".equals(status(request)) || hasApproval(id,2)) return null;
        Instant deadline = reviewDeadline(request);
        Instant current = clock.instant();
        if (!current.isBefore(deadline)) {
            expireReview(request,current,"Đã hết thời gian làm việc có thể xét duyệt yêu cầu.");
            return null;
        }
        Instant next = deadline;
        next = reviewReminder(request,current,next,"pdtRemindAt","pdtRemindedAt","pdt_reminded_at",3,"pdt-sla-reminder:");
        next = reviewReminder(request,current,next,"pdtRemindSixAt","pdtRemindedSixAt","pdt_reminded_six_at",6,"pdt-sla-reminder-6:");
        next = reviewReminder(request,current,next,"pdtRemindNineAt","pdtRemindedNineAt","pdt_reminded_nine_at",9,"pdt-sla-reminder-9:");
        Instant urgent = Db.time(request,"pdtUrgentAt");
        if (urgent != null && request.get("pdtUrgentNotifiedAt") == null) {
            if (current.isBefore(urgent)) return earlier(next,urgent);
            db.update("update booking_requests set pdt_urgent_notified_at=? where id=?",at(current),id);
            notifyPdt(request,"GẤP · Yêu cầu "+request.get("code")+" cần được xét duyệt trước "+
                MAIL_TIME.format(deadline)+".","pdt-sla-urgent:"+id);
        }
        return next;
    }

    private Instant reviewReminder(Map<String,Object> request, Instant current, Instant next,
                                   String dueField, String sentField, String sentColumn, int hours, String event) {
        Instant due = Db.time(request,dueField);
        if (due == null || request.get(sentField) != null || !due.isBefore(Db.time(request,"pdtOverdueAt"))) return next;
        if (current.isBefore(due)) return earlier(next,due);
        long id = Db.id(request,"id");
        db.update("update booking_requests set "+sentColumn+"=? where id=?",at(current),id);
        String reason = "Nhắc xét duyệt "+request.get("code")+": đã qua "+hours+" giờ làm việc, chưa có quyết định.";
        audit(id,null,"PDT_REMINDER",status(request),status(request),reason,event+id);
        notifyPdt(request,reason,event+id);
        return next;
    }

    // Reconcile overdue jobs as well as reminders and urgency from old process definitions.
    @Scheduled(fixedDelay=2000, initialDelay=2000)
    @Transactional public void reconcileReviewExpiry() {
        lock();
        if (!timing.enabled()) {
            // Old Camunda timers can still be waiting on a deadline from before a holiday was added.
            var calendar = businessCalendar();
            for (var request : db.query("""
                select b.* from booking_requests b where b.status='PENDING_REVIEW' and b.pdt_urgent_at is not null
                  and not exists(select from booking_approvals a where a.request_id=b.id and a.level=2)
                  and exists(select from business_holidays h where h.holiday_date between
                    (b.review_started_at at time zone 'Asia/Ho_Chi_Minh')::date and (b.start_at at time zone 'Asia/Ho_Chi_Minh')::date)
                """,Db.MAP)) refreshHolidayReviewSchedule(request,calendar,true);
        }
        var ids = db.queryForList("""
            with checkpoint as (select b.id, least(b.pdt_overdue_at,
                case when b.pdt_reminded_at is null then b.pdt_remind_at end,
                case when b.pdt_reminded_six_at is null then b.pdt_remind_six_at end,
                case when b.pdt_reminded_nine_at is null then b.pdt_remind_nine_at end,
                case when b.pdt_urgent_notified_at is null then b.pdt_urgent_at end) as due
                from booking_requests b where b.status='PENDING_REVIEW'
                  and not exists(select from booking_approvals a where a.request_id=b.id and a.level=2))
            select c.id from checkpoint c join booking_requests b on b.id=c.id
            where c.due is null or c.due<=? or (? and b.pdt_urgent_at is null)
            order by c.due nulls first,c.id limit 100
            """,Long.class,now(),!timing.enabled());
        for (long id : ids) workflowPdtReminder(id);
    }

    private void expireReview(Map<String,Object> request, Instant current, String reason) {
        long id = Db.id(request,"id");
        String message = "Yêu cầu "+request.get("code")+" đã quá hạn xét duyệt. "+reason;
        db.update("update booking_requests set pdt_warned_at=coalesce(pdt_warned_at,?) where id=?",at(current),id);
        revoke(id);
        boolean transferred = "PENDING_REVIEW".equals(status(request));
        transition(request,"REVIEW_EXPIRED",null,"REVIEW_EXPIRED",message,"review-expired:"+id);
        command(id,"CANCEL",null,message,null);
        notifyStudent(request,"Quá hạn xét duyệt",message,"review-expired:"+id);
        if (transferred) notifyPdt(request,message,"review-expired-pdt:"+id);
    }

    private void addReviewSla(User user, Map<String,Object> request, BusinessCalendar calendar) {
        if (!user.is("PDT") || timing.enabled() || !"PENDING_REVIEW".equals(status(request))
                || Boolean.TRUE.equals(request.get("decisionPending")) || request.get("pdtOverdueAt") == null) return;
        Instant current = clock.instant();
        Duration remaining = calendar.workingTime(current,Db.time(request,"pdtOverdueAt"));
        long minutes = remaining.toMinutes();
        request.put("pdtRemainingWorkingMinutes",remaining.minusMinutes(minutes).isZero() ? minutes : minutes+1);
        request.put("pdtUrgent",remaining.isPositive() && remaining.compareTo(URGENT_REVIEW_TIME)<=0);
    }

    private void showReviewExpiry(Map<String,Object> request, BusinessCalendar calendar) {
        if (!"PENDING_REVIEW".equals(status(request)) || Boolean.TRUE.equals(request.get("levelTwoDecided"))) return;
        if (!timing.enabled()) refreshHolidayReviewSchedule(request,calendar,false);
        Instant deadline = Db.time(request,"pdtOverdueAt");
        if (deadline != null && !clock.instant().isBefore(deadline)) request.put("status","REVIEW_EXPIRED");
    }

    private Instant reviewDeadline(Map<String,Object> request) {
        if (request.get("pdtOverdueAt") == null || request.get("pdtRemindAt") == null
                || (!timing.enabled() && request.get("pdtUrgentAt") == null)) {
            long id = Db.id(request,"id");
            ensureReviewDeadlines(id);
            request.putAll(row(id));
        } else if (!timing.enabled() && request.get("reviewStartedAt") != null) {
            refreshHolidayReviewSchedule(request,businessCalendar(),true);
        }
        return Db.time(request,"pdtOverdueAt");
    }

    public Map<String,Object> timePolicy() {
        var windows=db.query("""
            select first_day::text, last_day::text from academic_timetable_coverage
            """,Db.MAP);
        var policy=new LinkedHashMap<String,Object>();
        policy.put("zone","Asia/Ho_Chi_Minh");
        policy.put("reviewAllowedNow",reviewOpen());
        policy.put("serverTime",clock.instant().toString());
        if (timing.enabled()) {
            policy.put("quickDemo",true);
            policy.put("minimumAdvanceMinutes",timing.lead().toMinutes());
        }
        policy.put("holidays",db.queryForList("select holiday_date::text from business_holidays order by holiday_date",String.class));
        policy.put("academicWindow",windows.isEmpty()?null:windows.getFirst());
        return policy;
    }
    private boolean reviewOpen() {
        return timing.enabled() || businessCalendar().isWorking(clock.instant());
    }
    private BusinessCalendar businessCalendar() {
        return new BusinessCalendar(new HashSet<>(db.queryForList("select holiday_date from business_holidays",java.sql.Date.class).stream().map(java.sql.Date::toLocalDate).toList()));
    }
    @Transactional public void ensureReviewDeadlines(long id) {
        lock();var r=row(id);
        if (r.get("pdtRemindAt")!=null && r.get("pdtOverdueAt")!=null
                && (timing.enabled() || r.get("pdtUrgentAt")!=null)) return;
        Instant started=r.get("reviewStartedAt")!=null?Db.time(r,"reviewStartedAt"):r.get("confirmedAt")!=null?Db.time(r,"confirmedAt"):Db.time(r,"createdAt");
        if (timing.enabled()) {
            db.update("""
                update booking_requests set review_started_at=coalesce(review_started_at,?),
                    pdt_remind_at=coalesce(pdt_remind_at,?),pdt_overdue_at=coalesce(pdt_overdue_at,?) where id=?
                """,at(started),at(started.plus(timing.reminder())),at(started.plus(timing.deadline())),id);
            return;
        }
        BusinessCalendar calendar=businessCalendar();
        Instant overdue = earlier(calendar.addWorkingHours(started,10),calendar.reviewCutoff(Db.time(r,"startAt")));
        Instant legacy = Db.time(r,"pdtOverdueAt");
        // Extend only still-live legacy reviews, keeping their original working clock and saved decisions.
        if (legacy != null && !clock.instant().isBefore(legacy) && !hasApproval(id,2)) overdue = earlier(overdue,legacy);
        saveReviewSchedule(id,started,reviewSchedule(calendar,started,overdue));
    }

    private record ReviewSchedule(Instant firstReminder, Instant secondReminder, Instant thirdReminder,
                                  Instant overdue, Instant urgent) {
        static ReviewSchedule from(Map<String,Object> request) {
            return new ReviewSchedule(Db.time(request,"pdtRemindAt"),Db.time(request,"pdtRemindSixAt"),
                Db.time(request,"pdtRemindNineAt"),Db.time(request,"pdtOverdueAt"),Db.time(request,"pdtUrgentAt"));
        }

        void applyTo(Map<String,Object> request) {
            request.put("pdtRemindAt",firstReminder);
            request.put("pdtRemindSixAt",secondReminder);
            request.put("pdtRemindNineAt",thirdReminder);
            request.put("pdtOverdueAt",overdue);
            request.put("pdtUrgentAt",urgent);
        }
    }

    private ReviewSchedule reviewSchedule(BusinessCalendar calendar, Instant started, Instant overdue) {
        return new ReviewSchedule(calendar.addWorkingHours(started,3),calendar.addWorkingHours(started,6),
            calendar.addWorkingHours(started,9),overdue,later(started,calendar.beforeWorking(overdue,URGENT_REVIEW_TIME)));
    }

    private void refreshHolidayReviewSchedule(Map<String,Object> request, BusinessCalendar calendar, boolean persist) {
        Instant started = Db.time(request,"reviewStartedAt"), use = Db.time(request,"startAt");
        if (started == null || request.get("pdtUrgentAt") == null || !calendar.hasHolidayBetween(started,use)) return;
        Instant overdue = earlier(calendar.addWorkingHours(started,10),calendar.reviewCutoff(use));
        var schedule = reviewSchedule(calendar,started,overdue);
        if (schedule.equals(ReviewSchedule.from(request))) return;
        if (persist) saveReviewSchedule(Db.id(request,"id"),started,schedule);
        schedule.applyTo(request);
    }

    private void saveReviewSchedule(long id, Instant started, ReviewSchedule schedule) {
        db.update("""
            update booking_requests set review_started_at=coalesce(review_started_at,?),pdt_remind_at=?,
                pdt_remind_six_at=?,pdt_remind_nine_at=?,pdt_overdue_at=?,pdt_urgent_at=? where id=?
            """,at(started),at(schedule.firstReminder()),at(schedule.secondReminder()),
            at(schedule.thirdReminder()),at(schedule.overdue()),at(schedule.urgent()),id);
    }
    @Transactional public void workflowEnd(long id,String outcome) {
        lock();var r=row(id);
        if("EXPIRED".equals(outcome)) { workflowExpireConfirmation(id);return; }
        if("CANCELLED".equals(outcome)) return; // actor-authorized cancellation has already committed in its API transaction
        if(!Set.of("PENDING_CONFIRMATION","PENDING_REVIEW").contains(status(r))) return;
        int level="CONFIRM_REJECTED".equals(outcome)?1:2;
        var decisions=db.query("select * from booking_approvals where request_id=? and level=? and not approved",Db.MAP,id,level);
        if(decisions.isEmpty()) return;
        String why=(String)decisions.getFirst().get("reason");
        revoke(id);
        transition(r,"REJECTED",null,outcome,why,"rejected:"+id);
        boolean scheduleConflict=level==2 && Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from booking_audit where request_id=? and action='REVIEW_REJECTED_CONFLICT')
            """,Boolean.class,id));
        String key="rejected:"+id;
        notification(Db.id(r,"studentId"),id,"Yêu cầu "+r.get("code")+" chưa được chấp thuận. "+why,key);
        String subject=level==1 ? "Kết quả xác nhận yêu cầu mượn phòng" : "Kết quả xét duyệt yêu cầu mượn phòng";
        email(id,Db.id(r,"studentId"),subject,why,null,null,key,scheduleConflict);
    }
    public List<Map<String,Object>> outbox(User u) {
        // Even PDT cannot see another recipient's one-use confirmation token.
        return db.query("select id,request_id,to_email,subject,body,status,attempts,created_at,last_error,confirmation_token,expires_at,smtp_sent_at from email_outbox where recipient_user_id=? order by created_at desc,id desc",Db.MAP,u.id());
    }
    @Transactional public Map<String,Object> retryEmail(User u,long id) {
        lock();var rows=db.query("select * from email_outbox where id=? and recipient_user_id=? for update",Db.MAP,id,u.id());
        if(rows.isEmpty()) throw ApiException.forbidden();
        var e=rows.getFirst();
        if (!MailPolicy.allows(u.role(), e.get("confirmationToken") != null)) throw ApiException.conflict("Không thể gửi lại email này theo chính sách thông báo hiện tại.");
        if(Boolean.TRUE.equals(e.get("smtpRequested"))) throw ApiException.conflict("Email SMTP tự thử lại khi lỗi tạm thời. Kiểm tra trạng thái trong outbox.");
        if (((String)e.get("deliveryKey")).startsWith("p3:return-reminder:"))
            throw ApiException.conflict("Email nhắc trả phòng chỉ được gửi tự động trong thời gian còn nhận minh chứng.");
        if(!"FAILED".equals(e.get("status"))) return outbox(u).stream().filter(x->Db.id(x,"id")==id).findFirst().orElseThrow();
        if (e.get("confirmationToken") != null) {
            var request = row(Db.id(e,"requestId"));
            Instant current = clock.instant();
            if (Db.time(e,"expiresAt")==null || !Db.time(e,"expiresAt").isAfter(current)
                    || !confirmationDeliveryOpen(request,current)
                    || !Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from confirmation_tokens where token_hash=? and not revoked and used_at is null)",
                        Boolean.class,AuthService.hash((String)e.get("confirmationToken")))))
                throw ApiException.conflict("Liên kết này đã hết hiệu lực. Vui lòng dùng email nhắc mới nhất.");
        }
        db.update("update email_outbox set status='DEMO_READY',attempts=attempts+1,last_error=null where id=?",id);
        if (("confirmation:"+e.get("requestId")+":0").equals(e.get("deliveryKey")))
            recordFirstConfirmationDelivery(Db.id(e,"requestId"),clock.instant());
        return outbox(u).stream().filter(x->Db.id(x,"id")==id).findFirst().orElseThrow();
    }
    @Transactional public void simulateEmailFailure(User u,long id) {
        if(!demo || MailPolicy.recipientLabel(u.role())==null) throw ApiException.forbidden();
        int changed=db.update("update email_outbox set status='FAILED',last_error='Lỗi gửi mô phỏng do người nhận chủ động kiểm thử' where id=? and recipient_user_id=? and not smtp_requested and status='DEMO_READY' and (confirmation_token is not null)=?",id,u.id(),!u.is("STUDENT"));
        if(changed==0) throw ApiException.forbidden();
    }
    public List<Map<String,Object>> notifications(User u) { return db.query("""
        select id,request_id,message,created_at,read,coalesce(event_key like 'p2:%' or event_key like 'p3:%' or event_key like 'p4:%',false) handover,
               coalesce((event_key like 'p3:%' and event_key not like 'p3:affected:%')
                   or event_key like 'p4:inspection:%',false) room_use,
               substring(event_key from '^p4:inspection:([0-9]+):')::bigint return_session_id
        from notifications where user_id=? order by created_at desc,id desc
        """,Db.MAP,u.id()); }
    public void readNotification(User u,long id) { if(db.update("update notifications set read=true where id=? and user_id=?",id,u.id())==0) throw ApiException.forbidden(); }
    public List<Map<String,Object>> calendar(Long roomId) {
        String sql="select id,room_id,request_id booking_id,request_id,source_type,kind,title,start_at,end_at,status,active from p1_calendar";
        return roomId==null?db.query(sql+" order by start_at,id",Db.MAP):db.query(sql+" where room_id=? order by start_at,id",Db.MAP,roomId);
    }
    public List<Map<String,Object>> calendarDay(User user, LocalDate date, Long roomId) {
        if (!user.is("PDT") && !user.is("LECTURE_STAFF")) throw ApiException.forbidden();
        var start = at(date.atStartOfDay(BookingRules.ZONE).toInstant());
        var end = at(date.plusDays(1).atStartOfDay(BookingRules.ZONE).toInstant());
        String sql = """
            select e.id,e.room_id,r.name room_name,e.request_id booking_id,e.source_type,e.kind,e.title,
                   e.start_at,e.end_at,e.status,c.booking_end_at,b.code booking_code,b.purpose,
                   case when b.room_id<>e.room_id then original.name end original_room_name,
                   p.status use_status
            from p1_calendar e join rooms r on r.id=e.room_id
            left join room_calendar c on c.id=e.id
            left join booking_requests b on b.id=e.request_id
            left join rooms original on original.id=b.room_id
            left join room_use_sessions p on p.calendar_id=c.id
            where e.active and e.start_at<? and e.end_at>?
            """;
        String order = " order by e.start_at,r.name,e.id";
        return roomId==null ? db.query(sql+order,Db.MAP,end,start)
            : db.query(sql+" and e.room_id=?"+order,Db.MAP,end,start,roomId);
    }
    public List<Map<String,Object>> weeklyTimetable(long roomId) {
        return db.query("""
            select t.term,t.week_one,t.total_weeks,s.sheet,s.row_no,s.cohort,s.course_code,s.subject,
                   s.section,s.group_name,s.lesson_type,s.weekday,s.shift,s.note,s.week_rule,
                   s.weeks,s.first_week,s.issue,s.duplicate_of
            from academic_source_rows s cross join academic_term t
            where s.room_id=? order by s.weekday,s.shift,s.sheet,s.row_no
            """,Db.MAP,roomId);
    }
    @Transactional public Map<String,Object> syncTimetable(User u,String externalKey,long roomId,String title,Instant start,Instant end) {
        lock();u.require("PDT");
        if(externalKey==null || externalKey.isBlank() || externalKey.length()>100 || title==null || title.isBlank() || title.length()>200) throw ApiException.bad("INVALID_INPUT","Cần mã lịch ngoài và tên lớp học phần mẫu hợp lệ.");
        BookingRules.validateSlot(start,end,1,clock.instant(),false);
        var duplicate=db.query("select * from timetable_conflicts where external_key=?",Db.MAP,externalKey);
        if(!duplicate.isEmpty()) {
            var existing=duplicate.getFirst();
            if(Db.id(existing,"roomId")!=roomId || !Db.time(existing,"startAt").equals(start) || !Db.time(existing,"endAt").equals(end) || !title.equals(existing.get("title"))) throw ApiException.conflict("Mã đồng bộ đã được dùng cho nội dung khác.");
            return existing;
        }
        var room=db.query("select * from rooms where id=? for update",Db.MAP,roomId);
        if(room.isEmpty()) throw ApiException.bad("UNKNOWN_ROOM","Phòng không tồn tại.");
        String reason=roomReason(room.getFirst(),start,end,1,null,false);
        String state=reason==null?"IMPORTED":"PENDING_RESOLUTION";
        long conflictId=Objects.requireNonNull(db.queryForObject("insert into timetable_conflicts(external_key,room_id,title,start_at,end_at,status,reason,created_at) values (?,?,?,?,?,?,?,?) returning id",Long.class,externalKey,roomId,title,at(start),at(end),state,reason,now()));
        if(reason==null) db.update("insert into room_calendar(room_id,kind,title,start_at,end_at,occupied_until) values (?,'TEACHING',?,?,?,?)",roomId,title,at(start),at(end),at(end.plus(Duration.ofMinutes(15))));
        else {
            for(var request:db.query("select b.* from booking_requests b join room_calendar c on c.request_id=b.id where c.active and room_shares_resource(c.room_id,?) and coalesce(c.occupancy_start_at,c.start_at)<? and c.occupied_until>?",Db.MAP,roomId,at(end.plus(Duration.ofMinutes(15))),at(start))) {
                long id=Db.id(request,"id");
                audit(id,u.id(),"TIMETABLE_CONFLICT",status(request),status(request),"Lịch học mới "+title+" đang chờ phối hợp xử lý; giữ nguyên lịch đã chốt.","timetable:"+conflictId+":"+id);
                notifyStudent(request,"Xung đột thời khóa biểu","Cảnh báo: lịch học mẫu mới xung đột yêu cầu "+request.get("code")+". Lịch mượn vẫn giữ nguyên; PĐT sẽ phối hợp phương án.","timetable-student:"+conflictId+":"+id);
                notifyPdt(request,"Lịch học mới xung đột "+request.get("code")+". Không hủy/ghi đè lịch đã chốt; ưu tiên tìm phòng khác cho lớp học phần.","timetable-pdt:"+conflictId+":"+id);
            }
        }
        return db.query("select * from timetable_conflicts where id=?",Db.MAP,conflictId).getFirst();
    }
    private static final String CONFLICT_DETAILS="""
        select t.*,r.name room_name,u.full_name resolved_by_name,c.room_id resolved_room_id,
        cr.name resolved_room_name,c.start_at resolved_start_at,c.end_at resolved_end_at
        from timetable_conflicts t join rooms r on r.id=t.room_id
        left join users u on u.id=t.resolved_by left join room_calendar c on c.id=t.resolved_calendar_id
        left join rooms cr on cr.id=c.room_id
        """;
    private Map<String,Object> conflictDetail(long id) {
        var r=db.query(CONFLICT_DETAILS+" where t.id=?",Db.MAP,id).getFirst();
        r.remove("resolutionPayloadHash");return r;
    }
    public List<Map<String,Object>> timetableConflicts(User u) {
        u.require("PDT");var results=db.query(CONFLICT_DETAILS+" order by t.created_at desc,t.id desc",Db.MAP);
        for(var r:results) r.remove("resolutionPayloadHash");return results;
    }
    @Transactional public Map<String,Object> resolveTimetable(User u,long conflictId,long roomId,Instant start,Instant end,String reason) {
        lock();u.require("PDT");
        if(reason==null || reason.trim().isEmpty() || reason.length()>2000) throw ApiException.bad("RESOLUTION_REASON_REQUIRED","Vui lòng ghi phương án phối hợp xử lý (tối đa 2000 ký tự).");
        String payloadHash=AuthService.hash(roomId+"|"+start+"|"+end+"|"+reason.trim());
        var rows=db.query("select * from timetable_conflicts where id=? for update",Db.MAP,conflictId);
        if(rows.isEmpty()) throw new ApiException(404,"NOT_FOUND","Không tìm thấy xung đột thời khóa biểu.");
        var original=rows.getFirst();
        if("RESOLVED".equals(original.get("status"))) {
            if(payloadHash.equals(original.get("resolutionPayloadHash"))) return conflictDetail(conflictId);
            throw ApiException.conflict("Xung đột đã được giải quyết bằng phương án khác. Không tự sửa lịch đã ghi.");
        }
        if(!"PENDING_RESOLUTION".equals(original.get("status"))) throw ApiException.conflict("Chỉ giải quyết lịch học đang chờ phối hợp xử lý.");
        BookingRules.validateSlot(start,end,1,clock.instant(),false); // teaching change is exempt from P1's 48-hour advance rule
        var rooms=db.query("select * from rooms where id=? for update",Db.MAP,roomId);
        if(rooms.isEmpty()) throw ApiException.bad("UNKNOWN_ROOM","Phòng thay thế không tồn tại.");
        String unavailable=roomReason(rooms.getFirst(),start,end,1,null,false);
        if(unavailable!=null) throw ApiException.conflict("Chưa thể áp dụng phương án: "+unavailable+" Lịch mượn đã chốt được giữ nguyên.");
        long calendarId=Objects.requireNonNull(db.queryForObject("insert into room_calendar(room_id,kind,title,start_at,end_at,occupied_until) values (?,'TEACHING',?,?,?,?) returning id",Long.class,roomId,original.get("title"),at(start),at(end),at(end.plus(Duration.ofMinutes(15)))));
        db.update("update timetable_conflicts set status='RESOLVED',resolved_by=?,resolved_at=?,resolution_note=?,resolved_calendar_id=?,resolution_payload_hash=? where id=?",u.id(),now(),reason.trim(),calendarId,payloadHash,conflictId);
        // Find all originally affected borrowers, including a borrower who has since approved an amendment.
        for(var request:db.query("select distinct b.* from booking_requests b join booking_audit a on a.request_id=b.id where a.action='TIMETABLE_CONFLICT' and a.event_key like ?",Db.MAP,"timetable:"+conflictId+":%")) {
            long requestId=Db.id(request,"id");
            String message="Xung đột lịch học liên quan "+request.get("code")+" đã được xử lý: lớp học chuyển sang "+rooms.getFirst().get("name")+", "+MAIL_TIME.format(start)+". Lịch mượn của bạn được giữ nguyên.";
            audit(requestId,u.id(),"TIMETABLE_RESOLVED",status(request),status(request),reason.trim(),"timetable-resolved:"+conflictId+":"+requestId);
            notifyStudent(request,"Đã xử lý xung đột lịch",message,"timetable-resolved-student:"+conflictId+":"+requestId);
            notifyPdt(request,message,"timetable-resolved-pdt:"+conflictId+":"+requestId);
        }
        return conflictDetail(conflictId);
    }
}
