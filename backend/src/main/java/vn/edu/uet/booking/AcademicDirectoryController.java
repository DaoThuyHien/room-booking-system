package vn.edu.uet.booking;

import java.util.List;
import java.util.Map;
import java.util.Locale;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/academic")
public class AcademicDirectoryController {
    private final JdbcTemplate db;
    private static final String CLASS_DETAILS = """
        select c.code class_code,c.cohort,m.code major_code,m.name major_name,
               f.code faculty_code,f.name faculty_name
        from academic_classes c join academic_majors m on m.code=c.major_code
        join academic_faculties f on f.code=m.faculty_code
        """;

    private final RepresentativeService representatives;

    public AcademicDirectoryController(JdbcTemplate db, RepresentativeService representatives) {
        this.db = db;
        this.representatives = representatives;
    }

    @GetMapping("/students/me/profile")
    public Map<String,Object> ownProfile(@AuthenticationPrincipal User user) {
        return representatives.directoryProfile(user);
    }

    @GetMapping("/teachers/me/profile")
    public Map<String,Object> ownTeacherProfile(@AuthenticationPrincipal User user) {
        user.require("ADVISOR");
        var rows=db.query("""
            select t.full_name,t.official_code,t.email original_email,t.academic_title,t.academic_degree,f.name faculty_name
            from academic_teacher_accounts a join academic_teachers t using(teacher_key)
            left join academic_faculties f on f.code=t.faculty_code where a.user_id=?
            """,Db.MAP,user.id());
        if (rows.isEmpty()) throw new ApiException(404,"TEACHER_NOT_LINKED","Tài khoản chưa được liên kết với hồ sơ giảng viên.");
        return rows.getFirst();
    }

    @GetMapping("/faculties")
    public List<Map<String,Object>> faculties() {
        return db.query("select code,name from academic_faculties order by code", Db.MAP);
    }

    @GetMapping("/faculties/{code}/majors")
    public List<Map<String,Object>> majors(@PathVariable String code) {
        String faculty = directoryCode(code);
        find("select code from academic_faculties where code=?", "FACULTY_NOT_FOUND",
            "Không tìm thấy khoa/viện.", faculty);
        return db.query("""
            select code,name,english_name,faculty_code from academic_majors where faculty_code=? order by code
            """, Db.MAP, faculty);
    }

    @GetMapping("/classes")
    public List<Map<String,Object>> classes(@RequestParam(required=false) String code,
            @RequestParam(required=false) String cohort, @RequestParam(required=false) String major,
            @RequestParam(defaultValue="0") int page, @RequestParam(defaultValue="25") int size) {
        String prefix = code == null ? "" : directoryCode(code);
        String admission = cohort == null ? "" : cohort.trim().toUpperCase(Locale.ROOT);
        if (cohort != null && !admission.matches("K[0-9]{1,10}"))
            throw ApiException.bad("INVALID_COHORT", "Khóa tuyển sinh cần có dạng K và số.");
        String majorCode = major == null ? "" : directoryCode(major);
        return db.query(CLASS_DETAILS + """
            where starts_with(c.code,?) and (?='' or c.cohort=?) and (?='' or m.code=?)
            order by c.code limit ? offset ?
            """, Db.MAP, prefix, admission, admission, majorCode, majorCode, size, offset(page, size));
    }

    @GetMapping("/classes/{code}")
    public Map<String,Object> classDetails(@PathVariable String code) {
        return find(CLASS_DETAILS + " where c.code=?", "CLASS_NOT_FOUND", "Không tìm thấy lớp khóa học.",
            directoryCode(code));
    }

    @GetMapping("/classes/{code}/advisor")
    public Map<String,Object> advisor(@AuthenticationPrincipal User user, @PathVariable String code,
            @RequestParam String academicYear) {
        user.require("PDT");
        if (!academicYear.matches("[0-9]{4}-[0-9]{4}") ||
            Integer.parseInt(academicYear.substring(5)) != Integer.parseInt(academicYear.substring(0, 4)) + 1)
            throw ApiException.bad("INVALID_ACADEMIC_YEAR", "Năm học cần có dạng 2026-2027.");
        return find("""
            select c.code class_code,c.cohort,m.code major_code,m.name major_name,
                   f.code faculty_code,f.name faculty_name,?::text academic_year,
                   t.full_name advisor_name,t.email advisor_email,
                   case when t.teacher_key is null then 'NO_ASSIGNMENT'
                        when t.email is null then 'EMAIL_MISSING' else 'ASSIGNED' end advisor_status
            from academic_classes c join academic_majors m on m.code=c.major_code
            join academic_faculties f on f.code=m.faculty_code
            left join academic_class_advisors a on a.class_code=c.code and a.academic_year=?
            left join academic_teachers t on t.teacher_key=a.teacher_key where c.code=?
            """, "CLASS_NOT_FOUND", "Không tìm thấy lớp khóa học.", academicYear, academicYear, directoryCode(code));
    }

    @GetMapping("/students/me")
    public Map<String,Object> myProfile(@AuthenticationPrincipal User user) {
        return representatives.profile(user);
    }

    @GetMapping("/clubs")
    public List<Map<String,Object>> clubs(@AuthenticationPrincipal User user, @RequestParam(defaultValue="") String q) {
        return db.query("""
            select organization_id,organization_name from academic_clubs
            where (not is_demo or exists (
                select from organizations o join organization_members m on m.organization_id=o.id
                where o.club_id=academic_clubs.organization_id and o.active and m.user_id=? and m.can_book
            )) and strpos(lower(unaccent(normalize(organization_name))),lower(unaccent(normalize(?::text))))>0
            order by organization_id
            """, Db.MAP, user.id(), q.strip());
    }

    @GetMapping("/students/{code}")
    public Map<String,Object> student(@AuthenticationPrincipal User user, @PathVariable String code) {
        user.require("PDT");
        return find("""
            select s.student_code,s.full_name,s.email,s.cohort,s.class_code,s.major_code,m.name major_name,
                   s.source_academic_year,s.source_semester,s.verification_status,s.directory_scope
            from academic_students s left join academic_majors m on m.code=s.major_code where s.student_code=?
            """, "STUDENT_NOT_FOUND", "Không tìm thấy hồ sơ sinh viên.", identifier(code));
    }

    @GetMapping("/teachers")
    public List<Map<String,Object>> teachers(@AuthenticationPrincipal User user, @RequestParam String q,
            @RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="25") int size) {
        user.require("PDT");
        String query = q.trim();
        if (query.length() < 2 || query.length() > 100 || query.chars().anyMatch(Character::isISOControl))
            throw ApiException.bad("INVALID_SEARCH", "Nhập từ 2 đến 100 ký tự để tìm giảng viên.");
        return db.query("""
            select t.teacher_key,t.official_code,t.full_name,t.email,t.academic_title,t.academic_degree,
                   t.faculty_code,f.name faculty_name
            from academic_teachers t left join academic_faculties f on f.code=t.faculty_code
            where strpos(lower(t.full_name),lower(?))>0 or t.official_code=? or t.teacher_key=?
            order by lower(t.full_name),t.teacher_key limit ? offset ?
            """, Db.MAP, query, query, query, size, offset(page, size));
    }

    private Map<String,Object> find(String sql, String error, String message, Object... args) {
        var rows = db.query(sql, Db.MAP, args);
        if (rows.isEmpty()) throw new ApiException(404, error, message);
        return rows.getFirst();
    }

    private static String directoryCode(String input) { return identifier(input).toUpperCase(Locale.ROOT); }

    private static String identifier(String input) {
        if (!input.matches("[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}"))
            throw ApiException.bad("INVALID_CODE", "Mã tra cứu không hợp lệ.");
        return input;
    }

    private static long offset(int page, int size) {
        if (page < 0 || size < 1 || size > 100)
            throw ApiException.bad("INVALID_PAGE", "Trang phải từ 0 và kích thước trang từ 1 đến 100.");
        return (long) page * size;
    }
}
