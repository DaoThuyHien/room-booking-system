package vn.edu.uet.booking;

import java.util.Map;
import java.util.Objects;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class RepresentativeService {
    private final JdbcTemplate db;
    public RepresentativeService(JdbcTemplate db) { this.db=db; }

    public Map<String,Object> profile(User user) {
        var profile=directoryProfile(user);
        if (!"IN_SCOPE".equals(profile.get("directoryScope")))
            throw new ApiException(403,"STUDENT_OUT_OF_SCOPE","Hồ sơ ngoài danh mục đăng ký hiện hành.");
        if (profile.get("classCode")==null) throw new ApiException(409,"CLASS_MISSING","Hồ sơ chưa có mã lớp khóa học.");
        if (profile.get("advisorName")==null || profile.get("advisorName").toString().isBlank())
            throw new ApiException(409,"ADVISOR_MISSING","Lớp chưa có đầy đủ phân công GVCN.");
        if (profile.get("advisorEmail")==null || profile.get("advisorEmail").toString().isBlank())
            throw new ApiException(409,"ADVISOR_EMAIL_MISSING","GVCN chưa có email trong danh mục.");
        return profile;
    }

    Map<String,Object> directoryProfile(User user) {
        user.require("STUDENT");
        var rows = db.query("""
            select s.student_code,s.full_name,s.class_code,s.cohort,s.directory_scope,m.name major_name,a.academic_year,
                   t.full_name advisor_name,t.email advisor_email
            from academic_student_accounts link join academic_students s using (student_code)
            left join academic_majors m on m.code=s.major_code
            left join academic_class_advisors a on a.class_code=s.class_code and a.academic_year='2026-2027'
            left join academic_teachers t on t.teacher_key=a.teacher_key
            where link.user_id=?
            """, Db.MAP, user.id());
        if (rows.isEmpty()) throw new ApiException(404,"STUDENT_NOT_LINKED","Tài khoản chưa được liên kết với hồ sơ sinh viên.");
        return rows.getFirst();
    }

    record Snapshot(long organizationId, long approverId, String kind, String unit, Integer clubId,
                    String year, String name, String email, String role) {}

    Snapshot resolve(User user, BookingInput input) {
        user.require("STUDENT");
        var rep=input.representative();
        if (rep==null || input.organizationId()!=null || input.approverId()!=null)
            throw ApiException.bad("REPRESENTATIVE_REQUIRED","Chọn đối tượng đại diện trên biểu mẫu hiện tại.");
        String unit, name, email, role, year=null;
        Integer club=null;
        switch (rep.type()) {
            case "CLASS" -> {
                var p=profile(user);
                unit=(String)p.get("classCode");
                name=(String)p.get("advisorName");
                email=(String)p.get("advisorEmail");
                year=(String)p.get("academicYear");
                role="GVCN";
            }
            case "CLUB" -> {
                club=rep.clubId();
                var names=db.queryForList("select organization_name from academic_clubs where organization_id=? for share",
                    String.class,club);
                if (names.isEmpty()) throw ApiException.bad("UNKNOWN_CLUB","Chọn một câu lạc bộ trong danh mục.");
                unit=names.getFirst();
                name=required(rep.signerName());
                email=required(rep.signerEmail());
                role="Chủ nhiệm CLB";
            }
            case "OTHER" -> {
                unit=required(rep.groupName());
                name=required(rep.signerName());
                email=required(rep.signerEmail());
                role=required(rep.signerRole());
            }
            default -> throw ApiException.bad("INVALID_REPRESENTATIVE","Loại đối tượng đại diện không hợp lệ.");
        }
        if (!email.matches("[^\\s@]+@[^\\s@]+\\.[^\\s@]+"))
            throw ApiException.bad("INVALID_SIGNER_EMAIL","Email người xác nhận không hợp lệ.");
        if (user.email().equalsIgnoreCase(email))
            throw ApiException.bad("SELF_CONFIRMATION","Người đăng ký không thể tự xác nhận.");
        var matches=db.query("""
            select o.id,o.approver_id
            from organizations o join users u on u.id=o.approver_id
            left join organization_members m on m.organization_id=o.id and m.user_id=?
            left join academic_teacher_accounts link on link.user_id=u.id
            left join academic_teachers teacher on teacher.teacher_key=link.teacher_key
            left join academic_class_advisors a on a.class_code=o.class_code and a.academic_year=?
            where o.active and u.active and u.id<>? and o.type=?
              and coalesce(m.can_book,(o.type='CLASS' and a.teacher_key=link.teacher_key),false)
              and lower(trim(coalesce(teacher.email,u.email)))=lower(?)
              and lower(trim(coalesce(teacher.full_name,u.full_name)))=lower(trim(?))
              and ((o.type='CLASS' and o.class_code=? and u.role='ADVISOR'
                    and (link.user_id is null or a.teacher_key=link.teacher_key))
                or (o.type='CLUB' and o.club_id=? and u.role='CLUB_MANAGER')
                or (o.type='OTHER' and lower(trim(o.name))=lower(?) and lower(trim(o.confirmer_role))=lower(?)
                    and u.role='ADVISOR'))
            for share of o,u
            """,Db.MAP,user.id(),year,user.id(),rep.type(),email,name,unit,club,unit,role);
        if (matches.size()!=1) throw new ApiException(403,"REPRESENTATION_UNVERIFIED",
            rep.type().equals("CLUB")
                ? "Chưa xác minh được người có thẩm quyền hoặc quyền đại diện CLB. Vui lòng kiểm tra họ tên, email Chủ nhiệm CLB hoặc liên hệ PĐT."
                : "Chưa xác minh được quyền đại diện hoặc phân công người xác nhận. Vui lòng liên hệ PĐT.");
        var match=matches.getFirst();
        return new Snapshot(Db.id(match,"id"),Db.id(match,"approverId"),rep.type(),unit,club,year,name,email,role);
    }

    private static String required(String value) {
        if (value==null || value.isBlank() || value.chars().anyMatch(Character::isISOControl))
            throw ApiException.bad("REPRESENTATIVE_FIELD_REQUIRED","Điền đầy đủ thông tin đơn vị và người xác nhận.");
        return value.strip();
    }

    void checkCurrentSigner(long requestId, User user) {
        // Historical requests already have an assigned account. For V12 also honor withdrawn routes.
        var flags=db.queryForList("""
            select o.active and o.approver_id=? and
                ((rep.kind='CLASS' and o.class_code=rep.unit_name and ?='ADVISOR'
                     and (link.user_id is null or assignment.teacher_key=link.teacher_key))
                 or (rep.kind='CLUB' and o.club_id=rep.club_id and ?='CLUB_MANAGER')
                 or (rep.kind='OTHER' and ?='ADVISOR' and lower(trim(o.name))=lower(rep.unit_name)
                     and lower(trim(o.confirmer_role))=lower(rep.signer_role))) as authorized
            from booking_representatives rep join booking_requests b on b.id=rep.request_id
            join organizations o on o.id=b.organization_id
            left join academic_teacher_accounts link on link.user_id=o.approver_id
            left join academic_class_advisors assignment on assignment.class_code=o.class_code
                and assignment.academic_year=rep.academic_year
            where b.id=? for share of o
            """,Boolean.class,user.id(),user.role(),user.role(),user.role(),requestId);
        if (!flags.isEmpty() && !Boolean.TRUE.equals(flags.getFirst())) throw ApiException.forbidden();
    }

    boolean canRepresentResearch(User student) {
        return Boolean.TRUE.equals(db.queryForObject("""
            select exists(select from organization_members m join organizations o on o.id=m.organization_id
                join users u on u.id=o.approver_id
                where m.user_id=? and m.can_book and o.active and o.type='OTHER' and u.active and u.role='ADVISOR')
            """,Boolean.class,student.id()));
    }

    void save(long id, Snapshot r) {
        db.update("""
            insert into booking_representatives(request_id,kind,unit_name,club_id,academic_year,signer_name,signer_email,signer_role)
            values (?,?,?,?,?,?,?,?)
            """,id,r.kind(),r.unit(),r.clubId(),r.year(),r.name(),r.email(),r.role());
    }
}
