package vn.edu.uet.booking;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.sql.SQLException;
import java.util.Locale;
import java.util.Set;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

/** Local operator command. No HTTP endpoint or application startup. */
public final class DirectoryActivationTool {
    public static void main(String[] args) {
        try {
            if (args.length<2 || args.length>3 || !Set.of("Activate","Lock","Status","ResetPassword").contains(args[0])
                || (args.length==3 && (!Set.of("Activate","ResetPassword").contains(args[0]) || !"--local-default".equals(args[2]))))
                throw new IllegalArgumentException("Use Activate, Lock, Status or ResetPassword with an email or student code.");
            run(args[0],args[1].strip().toLowerCase(Locale.ROOT),args.length==3);
        } catch (SQLException | DataAccessException ex) {
            System.err.println("Account operation failed. Check database access and Flyway V26.");
            System.exit(1);
        } catch (Exception ex) {
            System.err.println(ex instanceof IllegalArgumentException ? ex.getMessage() : "Account operation failed.");
            System.exit(1);
        }
    }

    private static void run(String mode,String identity,boolean local) throws Exception {
        if (identity.isEmpty()) throw new IllegalArgumentException("Specify an email or student code.");
        var source=new DriverManagerDataSource(System.getenv("SPRING_DATASOURCE_URL"),
            System.getenv("SPRING_DATASOURCE_USERNAME"),System.getenv("SPRING_DATASOURCE_PASSWORD"));
        try (var connection=source.getConnection()) {
            connection.setAutoCommit(false);
            try {
                var db=new JdbcTemplate(new SingleConnectionDataSource(connection,true));
                if (!DirectoryAccountTool.controlledLoginDatabase(db.queryForObject("select current_database()",String.class)))
                    throw new IllegalArgumentException("The account tool requires the StudentHub database.");
                var rows=db.queryForList("""
                    select u.id,u.email,u.role,u.active,u.directory_login_enabled,u.controlled_directory_password,
                           a.student_code,t.email source_email
                    from source_directory_accounts a join users u on u.id=a.user_id
                    left join academic_teachers t on t.teacher_key=a.teacher_key
                    where lower(u.email)=? or a.student_code=? for update of u
                    """,identity,identity);
                if (rows.size()!=1) throw new IllegalArgumentException("Identity does not match one source account.");
                var row=rows.getFirst();
                long id=((Number)row.get("id")).longValue();
                boolean enabled=Boolean.TRUE.equals(row.get("directory_login_enabled"));
                if ("Lock".equals(mode)) {
                    db.update("update users set directory_login_enabled=false where id=?",id);
                    enabled=false;
                } else if ("Activate".equals(mode) || "ResetPassword".equals(mode)) {
                    if (!Boolean.TRUE.equals(row.get("active")))
                        throw new IllegalArgumentException("This identity is inactive in the directory.");
                    String defaultPassword=localPassword((String)row.get("student_code"),(String)row.get("source_email"));
                    if (local && !"true".equalsIgnoreCase(System.getenv("CONTROLLED_DIRECTORY_PASSWORDS")))
                        throw new IllegalArgumentException("Enable controlled local passwords only after restricting tunnel access.");
                    String password=local ? defaultPassword : new BufferedReader(
                        new InputStreamReader(System.in,StandardCharsets.UTF_8)).readLine();
                    if (local ? password==null : !strongPassword(password,defaultPassword))
                        throw new IllegalArgumentException(local ? "No valid directory identifier for a local password."
                            : "Use a new random password of 20–72 ASCII characters with at least three character types.");
                    enabled=enabled || "Activate".equals(mode);
                    db.update("""
                        update users set password_hash=?,directory_login_enabled=?,controlled_directory_password=?
                        where id=?
                        """,AuthService.passwordEncoder().encode(password),enabled,local,id);
                    row.put("controlled_directory_password",local);
                }
                if (!"Status".equals(mode)) {
                    db.update("delete from auth_sessions where user_id=?",id);
                    db.update("update users set login_failed_count=0,login_failure_window_started_at=null where id=?",id);
                }
                connection.commit();
                System.out.printf("email=%s role=%s login=%s identity=%s controlled_password=%s%n",
                    row.get("email"),row.get("role"),enabled?"ENABLED":"LOCKED",
                    row.get("active"),row.get("controlled_directory_password"));
            } catch (Exception ex) {
                connection.rollback();
                throw ex;
            }
        }
    }

    static String localPassword(String studentCode,String sourceEmail) {
        if (studentCode!=null) return studentCode.matches("[0-9]{1,64}") ? studentCode : null;
        if (sourceEmail==null || !sourceEmail.strip().matches("[A-Za-z0-9_+.-]{1,59}@[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)+"))
            return null;
        return sourceEmail.strip().split("@",2)[0];
    }

    static boolean strongPassword(String password,String identifier) {
        if (password==null || !password.matches("[!-~]{20,72}") || password.equalsIgnoreCase(identifier)) return false;
        return (password.matches(".*[a-z].*")?1:0)+(password.matches(".*[A-Z].*")?1:0)
            +(password.matches(".*[0-9].*")?1:0)+(password.matches(".*[^A-Za-z0-9].*")?1:0)>=3;
    }

    private DirectoryActivationTool() {}
}
