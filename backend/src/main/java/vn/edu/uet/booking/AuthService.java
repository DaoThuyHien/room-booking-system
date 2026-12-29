package vn.edu.uet.booking;

import java.nio.charset.StandardCharsets;
import java.security.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {
    static final String SESSION_REMAINING_HEADER = "X-Session-Remaining-Millis";
    private static final Duration SESSION_DURATION = Duration.ofMinutes(30);
    static final String DISABLED_PASSWORD_HASH="$2a$12$Vua0NlvLs3yVnkb66jY07OXYCaPy4D/ep53KaMiEv4K2FWH.jA3S2";
    private static final int MAX_FAILURES=5;
    private static final Duration FAILURE_WINDOW=Duration.ofMinutes(15);
    private static final Duration OPERATOR_DURATION = Duration.ofHours(12);

    private boolean operator(User user) { return user.is("PDT") || user.is("LECTURE_STAFF"); }
    private final JdbcTemplate db;
    private final Clock clock;
    private final BCryptPasswordEncoder bcrypt=passwordEncoder();
    static BCryptPasswordEncoder passwordEncoder() { return new BCryptPasswordEncoder(12); }

    @org.springframework.beans.factory.annotation.Value("${app.controlled-directory-passwords:false}")
    private boolean allowControlledPasswords;

    private boolean deniedControlledAccount(Map<String,Object> row) {
        return Boolean.TRUE.equals(row.get("controlled_directory_password")) &&
            (!allowControlledPasswords || !DirectoryAccountTool.controlledLoginDatabase(
                db.queryForObject("select current_database()",String.class)));
    }
    private final SecureRandom random=new SecureRandom();
    public AuthService(JdbcTemplate db,Clock clock) { this.db=db;this.clock=clock; }
    record IssuedSession(String token, User user, Instant expiresAt) {}
    record ActiveSession(User user, Instant expiresAt) {}

    long remainingMillis(Instant expiresAt) {
        return Math.max(0, Duration.between(clock.instant(), expiresAt).toMillis());
    }

    @Transactional(noRollbackFor=ApiException.class)
    public IssuedSession login(String email,String password,String role) {
        var rows=db.queryForList("select * from users where lower(email)=? for update",
            email==null?"":email.trim().toLowerCase(Locale.ROOT));
        var row=rows.size()==1 ? rows.getFirst() : null;
        var now=clock.instant();
        var start=row==null ? null : (Timestamp)row.get("login_failure_window_started_at");
        boolean inWindow=start!=null && now.isBefore(start.toInstant().plus(FAILURE_WINDOW));
        int failures=inWindow ? ((Number)row.get("login_failed_count")).intValue() : 0;
        if (failures>=MAX_FAILURES) throw new ApiException(429,"LOGIN_RATE_LIMIT","Thử đăng nhập quá nhiều lần. Vui lòng thử lại sau.");
        boolean enabled=row!=null && Boolean.TRUE.equals(row.get("active")) &&
            Boolean.TRUE.equals(row.get("directory_login_enabled")) && !deniedControlledAccount(row);
        String hash=enabled ? (String)row.get("password_hash") : DISABLED_PASSWORD_HASH;
        boolean valid=password!=null && password.getBytes(StandardCharsets.UTF_8).length<=72 && bcrypt.matches(password,hash);
        if (!valid || !enabled) {
            if (row!=null) db.update("update users set login_failed_count=?,login_failure_window_started_at=? where id=?",
                failures+1,inWindow?start:Timestamp.from(now),row.get("id"));
            throw new ApiException(401,"INVALID_CREDENTIALS","Email hoặc mật khẩu không chính xác.");
        }
        User u=user(row);
        if (role!=null && !u.is(role))
            throw new ApiException(401,"ROLE_MISMATCH","Tài khoản không thuộc vai trò đã chọn.");
        if (start!=null) db.update("update users set login_failed_count=0,login_failure_window_started_at=null where id=?",u.id());
        String token=randomToken();
        boolean renewable = operator(u);
        Instant expiresAt = clock.instant().plus(renewable ? OPERATOR_DURATION : SESSION_DURATION);
        db.update("insert into auth_sessions(token_hash,user_id,expires_at,renewable) values (?,?,?,?)",
            hash(token),u.id(),Timestamp.from(expiresAt),renewable);
        return new IssuedSession(token, u, expiresAt);
    }
    public ActiveSession authenticate(String token) {
        if(token==null || token.length()>256) return null;
        Instant now = clock.instant();
        String digest = hash(token);
        var rows=db.queryForList("""
            select u.*,s.renewable,s.expires_at as session_expires_at
            from auth_sessions s join users u on u.id=s.user_id
            where s.token_hash=? and s.expires_at>? and u.active=true and u.directory_login_enabled
            """,digest,Timestamp.from(now));
        if (rows.isEmpty()) return null;
        var row = rows.getFirst();
        if (deniedControlledAccount(row)) return null;
        User user = user(row);
        boolean renewable = Boolean.TRUE.equals(row.get("renewable"));
        if (renewable && !operator(user)) {
            logout(token);
            return null;
        }
        Instant expiry = ((Timestamp) row.get("session_expires_at")).toInstant();
        if (operator(user) && (!renewable || expiry.isBefore(now.plus(OPERATOR_DURATION.dividedBy(2))))) {
            Instant extended = now.plus(OPERATOR_DURATION);
            var refreshed = db.queryForList("""
                update auth_sessions s set expires_at=greatest(s.expires_at,?),renewable=true
                from users u where s.token_hash=? and s.expires_at>? and u.id=s.user_id and u.active
                  and u.directory_login_enabled and u.role in ('PDT','LECTURE_STAFF') returning s.expires_at
                """, Timestamp.class,Timestamp.from(extended),digest,Timestamp.from(now));
            if (refreshed.isEmpty()) return null;
            expiry = refreshed.getFirst().toInstant();
        }
        return new ActiveSession(user,expiry);
    }
    public void logout(String token) { db.update("delete from auth_sessions where token_hash=?",hash(token)); }
    public String encode(String value) { return bcrypt.encode(value); }
    public String randomToken() { byte[] b=new byte[32];random.nextBytes(b);return Base64.getUrlEncoder().withoutPadding().encodeToString(b); }
    public static String hash(String value) { try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); } catch(NoSuchAlgorithmException e) { throw new IllegalStateException(e); } }
    private User user(Map<String,Object> r) { return new User(((Number)r.get("id")).longValue(),(String)r.get("email"),(String)r.get("full_name"),(String)r.get("user_code"),(String)r.get("role")); }
}
