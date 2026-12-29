package vn.edu.uet.booking;

import java.sql.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

/** Operator-only entry point. It does not start HTTP, Camunda or the mail worker. */
public final class DirectoryAccountTool {
    private record Entry(String kind, String key, String code, String name, String email, String local,
                         Long userId, String issue) {
        String role() { return kind.equals("student") ? "STUDENT" : "ADVISOR"; }
    }

    private static final String DIRECTORY = """
        with source as (
          select 'student' kind,s.student_code key,s.student_code code,s.full_name name,
                 s.student_code local,null::text source_email,a.user_id
          from academic_students s left join academic_student_accounts a using(student_code)
          where not s.is_demo and s.directory_scope='IN_SCOPE' and exists (
              select from academic_classes c where c.code=s.class_code and c.directory_scope='IN_SCOPE' and not c.is_demo)
          union all
          select 'teacher',t.teacher_key,'GV-'||t.teacher_key,t.full_name,
                 case when btrim(t.email) ~ '^[A-Za-z0-9_+.-]+@[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)+$'
                      then lower(split_part(btrim(t.email),'@',1)) end,lower(btrim(t.email)),a.user_id
          from academic_teachers t left join academic_teacher_accounts a using(teacher_key)
          where not t.is_demo
        ), identities as (
          select *,lower(local)||'.demo@vnu.edu.vn' email,
                 count(*) over(partition by lower(local)) duplicate_email,
                 count(*) over(partition by code) duplicate_code from source
        )
        select i.*,
          case
            when i.kind='teacher' and nullif(i.source_email,'') is null then
              case when i.user_id is not null and (not u.active or u.user_code<>i.code or u.role<>'ADVISOR')
                   then 'INVALID_EXISTING_LINK' else 'EMAIL_MISSING' end
            when btrim(i.name)='' or i.name ~ '[[:cntrl:]]' then 'INVALID_NAME'
            when i.local is null or i.local !~ '^[A-Za-z0-9_+.-]+$'
                 or i.local ~ '(\\.\\.|^\\.|\\.$)' or length(i.local)>59
                 or (i.kind='student' and i.local !~ '^[0-9]+$') then 'INVALID_IDENTITY_OR_SOURCE_EMAIL'
            when i.duplicate_email>1 then 'DUPLICATE_LOGIN'
            when i.duplicate_code>1 then 'DUPLICATE_USER_CODE'
            when exists(select from users other where (lower(other.email) in (i.email,i.source_email) or other.user_code=i.code)
                         and other.id is distinct from i.user_id) then 'EXISTING_USER_COLLISION'
            when i.user_id is not null and (not u.active or lower(u.email)<>i.email or u.user_code<>i.code
                 or u.role<>case when i.kind='student' then 'STUDENT' else 'ADVISOR' end) then 'INVALID_EXISTING_LINK'
          end issue
        from identities i left join users u on u.id=i.user_id order by i.kind,i.key
        """;

    private static final String MISSING_CLASS_ROUTES = """
        select a.class_code as name,'CLASS' as type,a.class_code,t.user_id
        from academic_class_advisors a join academic_teacher_accounts t using(teacher_key)
        join academic_classes c on c.code=a.class_code and c.directory_scope='IN_SCOPE' and not c.is_demo
        join academic_teachers teacher on teacher.teacher_key=t.teacher_key and not teacher.is_demo
            and nullif(btrim(teacher.email),'') is not null
        where a.academic_year='2026-2027' and not exists
            (select from organizations o where o.class_code=a.class_code)
        """;

    public static void main(String[] args) {
        try {
            if (args.length < 1 || args.length > 2 || !Set.of("Preview", "Apply", "Verify").contains(args[0])
                    || (args.length == 2 && !"--controlled-demo".equals(args[1])))
                throw new IllegalArgumentException("Use Preview, Apply or Verify [--controlled-demo].");
            run(args[0], args.length == 2);
        } catch (SQLException | org.springframework.dao.DataAccessException ex) {
            System.err.println("Account operation failed at the database. Check Flyway V26, permissions and database availability.");
            System.exit(1);
        } catch (Exception ex) {
            System.err.println(ex instanceof IllegalArgumentException || ex instanceof IllegalStateException
                ? ex.getMessage() : "Account operation failed.");
            System.exit(1);
        }
    }

    private static String env(String name) {
        var value=System.getenv(name);
        if (value==null || value.isBlank()) throw new IllegalArgumentException("Missing "+name+".");
        return value;
    }

    private static void run(String mode, boolean controlled) throws Exception {
        var source=new DriverManagerDataSource(env("SPRING_DATASOURCE_URL"),env("SPRING_DATASOURCE_USERNAME"),
            env("SPRING_DATASOURCE_PASSWORD"));
        try (var connection=source.getConnection()) {
            var db=new JdbcTemplate(new SingleConnectionDataSource(connection,true));
            if (controlled && !controlledDatabase(db.queryForObject("select current_database()",String.class)))
                throw new IllegalArgumentException("Predictable demo passwords require an isolated StudentHub QA database.");
            var entries=plan(db);
            if (!"Apply".equals(mode)) {
                report(db,entries,"Verify".equals(mode));
                return;
            }

            report(db,entries,false);
            var pending=entries.stream().filter(e->e.userId()==null && e.issue()==null).toList();
            connection.setAutoCommit(false);
            try {
                db.execute("select pg_advisory_xact_lock(71001001)");
                db.execute("lock table users,academic_student_accounts,academic_teacher_accounts,organizations in share row exclusive mode");
                db.execute("lock table academic_students,academic_teachers,academic_classes,academic_class_advisors in share mode");
                if (!entries.equals(plan(db))) throw new IllegalStateException("Directory or accounts changed during preparation. Run Preview again.");
                for (var e:pending) {
                    Long id=db.queryForObject("""
                        insert into users(email,full_name,user_code,role,password_hash,directory_login_enabled)
                        values(?,?,?,?,?,false) returning id
                        """,Long.class,e.email(),e.name(),e.code(),e.role(),AuthService.DISABLED_PASSWORD_HASH);
                    if (e.kind().equals("student"))
                        db.update("insert into academic_student_accounts(user_id,student_code) values (?,?)",id,e.key());
                    else
                        db.update("insert into academic_teacher_accounts(user_id,teacher_key) values (?,?)",id,e.key());
                }
                if (Boolean.TRUE.equals(db.queryForObject("""
                    select exists (select from (
                    """+MISSING_CLASS_ROUTES+"""
                    ) candidates)
                    """,Boolean.class))) {
                    // Seed scripts inserted reserved organization IDs explicitly.
                    db.queryForObject("""
                        select setval(pg_get_serial_sequence('organizations','id'),greatest(max(id),
                            pg_sequence_last_value(pg_get_serial_sequence('organizations','id')::regclass),1),true)
                        from organizations
                        """,Long.class);
                }
                int routes=db.update("""
                    insert into organizations(name,type,class_code,approver_id)
                    """+MISSING_CLASS_ROUTES);
                report(db,plan(db),true);
                connection.commit();
                System.out.printf("Committed accounts=%d class_routes=%d%n",pending.size(),routes);
            } catch (Exception failure) {
                connection.rollback();
                throw failure;
            }
        }
    }

    static boolean controlledDatabase(String database) {
        return database!=null && (database.matches("studenthub_[a-z0-9_]*qa[a-z0-9_]*")
            || database.equals("studenthub_quick_demo"));
    }

    private static List<Entry> plan(JdbcTemplate db) {
        return db.query(DIRECTORY,(rs,index)->new Entry(rs.getString("kind"),rs.getString("key"),rs.getString("code"),
            rs.getString("name"),rs.getString("email"),rs.getString("local"),rs.getObject("user_id",Long.class),
            rs.getString("issue")));
    }

    private static void report(JdbcTemplate db,List<Entry> entries,boolean verify) {
        long errors=0;
        for (var entry:entries) {
            String issue=entry.issue();
            if (issue!=null && !"EMAIL_MISSING".equals(issue)) {
                errors++;
                System.out.printf("%s key=%s issue=%s%n",entry.kind(),entry.key(),issue);
            }
        }
        for (var kind:List.of("student","teacher")) {
            var list=entries.stream().filter(e->e.kind().equals(kind)).toList();
            long linked=list.stream().filter(e->e.userId()!=null && e.issue()==null).count();
            long pending=list.stream().filter(e->e.userId()==null && e.issue()==null).count();
            long missing=list.stream().filter(e->"EMAIL_MISSING".equals(e.issue())).count();
            System.out.printf("%s directory=%d linked=%d to_create=%d EMAIL_MISSING=%d%n",kind,list.size(),linked,pending,missing);
            if (verify) errors+=pending;
        }

        var routes=db.queryForMap("""
            select count(*) filter (where nullif(trim(t.email),'') is not null and o.id is null) routes_to_create,
                   count(*) filter (where nullif(trim(t.email),'') is not null and o.active and o.approver_id=link.user_id) routes_linked,
                   count(*) filter (where o.id is not null and nullif(trim(t.email),'') is not null
                        and (not o.active or o.approver_id is distinct from link.user_id)) routes_conflicted,
                   count(*) filter (where t.teacher_key is null) missing_advisor,
                   count(*) filter (where t.teacher_key is not null and nullif(trim(t.email),'') is null) advisor_email_missing
            from academic_classes c left join academic_class_advisors a
                on a.class_code=c.code and a.academic_year='2026-2027'
            left join academic_teachers t on t.teacher_key=a.teacher_key and not t.is_demo
            left join academic_teacher_accounts link on link.teacher_key=t.teacher_key
            left join organizations o on o.class_code=c.code where not c.is_demo and c.directory_scope='IN_SCOPE'
            """);
        System.out.println(routes);
        System.out.printf("teacher_group_routes=%d%n",db.queryForObject("""
            select count(*) from organizations o join academic_teacher_accounts t on t.user_id=o.approver_id
            join users u on u.id=t.user_id
            where o.type='OTHER' and o.active and u.active and u.role='ADVISOR'
            """,Long.class));
        var conflicts=db.queryForList("""
            select c.code from academic_classes c join academic_class_advisors a
                on a.class_code=c.code and a.academic_year='2026-2027'
            join academic_teachers t on t.teacher_key=a.teacher_key and not t.is_demo
            join organizations o on o.class_code=c.code
            left join academic_teacher_accounts link on link.teacher_key=t.teacher_key
            where not c.is_demo and c.directory_scope='IN_SCOPE' and nullif(trim(t.email),'') is not null and (not o.active or o.approver_id is distinct from link.user_id)
            order by c.code
            """,String.class);
        db.query("""
            select c.code,case when t.teacher_key is null then 'ADVISOR_UNAVAILABLE' else 'EMAIL_MISSING' end
            from academic_classes c
            left join academic_class_advisors a on a.class_code=c.code and a.academic_year='2026-2027'
            left join academic_teachers t on t.teacher_key=a.teacher_key and not t.is_demo
            where not c.is_demo and c.directory_scope='IN_SCOPE' and nullif(trim(t.email),'') is null
            order by c.code
            """,rs->{System.out.printf("class=%s no_route=%s%n",rs.getString(1),rs.getString(2));});
        conflicts.forEach(code->System.out.println("class="+code+" issue=EXISTING_APPROVER_ROUTE"));
        errors+=conflicts.size();
        if (verify) errors+=((Number)routes.get("routes_to_create")).longValue();
        System.out.printf("users_total=%d issues=%d%n",db.queryForObject("select count(*) from users",Long.class),errors);
        if (errors>0) throw new IllegalStateException("Review reported issues before continuing. No changes committed.");
        if (verify && entries.isEmpty()) throw new IllegalStateException("There are no non-demo directory records to verify.");
    }

    static boolean controlledLoginDatabase(String database) {
        return "studenthub".equals(database) || controlledDatabase(database);
    }

    private DirectoryAccountTool() {}
}
