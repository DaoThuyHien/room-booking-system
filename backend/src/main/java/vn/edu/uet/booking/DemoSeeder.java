package vn.edu.uet.booking;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Explicit synthetic PostgreSQL StudentHub data; never contacts real StudentHub. */
@Component
public class DemoSeeder implements ApplicationRunner {
    private final JdbcTemplate db; private final AuthService auth;private final boolean demo;
    public DemoSeeder(JdbcTemplate db,AuthService auth,@Value("${app.demo:true}") boolean demo) { this.db=db;this.auth=auth;this.demo=demo; }
    @Override @Transactional public void run(ApplicationArguments args) {
        if(!demo) return;
        addUser("demo@vnu.edu.vn","Sinh viên Demo","SV-DEMO-01","STUDENT");
        addUser("cvht.demo@vnu.edu.vn","Cố vấn Demo","CVHT-DEMO-01","ADVISOR");
        addUser("clb.demo@vnu.edu.vn","Chủ nhiệm CLB Demo","CLB-DEMO-01","CLUB_MANAGER");
        addUser("pdt.demo@vnu.edu.vn","Cán bộ PĐT Demo","PDT-DEMO-01","PDT");
        addUser("staff.demo@example.invalid","Nhân viên phòng chờ giảng Demo","NVPCG-DEMO-01","LECTURE_STAFF");
        // Synthetic unauthorized student is useful for exercising server-side access checks.
        addUser("member.demo@vnu.edu.vn","Thành viên Demo","SV-DEMO-02","STUDENT");
        db.update("""
            with seeded as (
              insert into organizations(id,name,type,approver_id) values
              (1,'Lớp K71-CN1 (mẫu)','CLASS',(select id from users where email='cvht.demo@vnu.edu.vn')),
              (2,'CLB Công nghệ UET (mẫu)','CLUB',(select id from users where email='clb.demo@vnu.edu.vn'))
              on conflict do nothing returning id
            )
            insert into organization_members(organization_id,user_id,can_book)
            select s.id,u.id,u.user_code='SV-DEMO-01' from seeded s cross join users u
            where u.user_code='SV-DEMO-01' or (s.id=1 and u.user_code='SV-DEMO-02')
            """);
    }
    private void addUser(String email,String name,String code,String role) {
        if(Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from users where email=?)",Boolean.class,email))) return;
        db.update("insert into users(email,full_name,user_code,role,password_hash) values (?,?,?,?,?) on conflict do nothing",email,name,code,role,auth.encode("Demo@123456"));
    }
}
