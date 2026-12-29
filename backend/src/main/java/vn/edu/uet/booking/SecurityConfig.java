package vn.edu.uet.booking;

import java.io.IOException;
import java.util.List;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import org.springframework.context.annotation.*;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.filter.OncePerRequestFilter;

@Configuration
public class SecurityConfig {
    @Bean SecurityFilterChain chain(HttpSecurity http,AuthService auth) throws Exception {
        return http.csrf(c->c.disable()).sessionManagement(s->s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(a -> a
                .requestMatchers("/api/auth/login","/actuator/health","/error").permitAll()
                .requestMatchers(HttpMethod.GET,"/api/auth/me","/api/time-policy","/api/rooms","/api/rooms/*/weekly-timetable","/api/calendar").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/auth/logout").authenticated()
                .requestMatchers("/api/room-equipment/summaries").hasRole("STUDENT")
                .requestMatchers("/api/room-equipment","/api/room-equipment/**").hasAnyRole("PDT","LECTURE_STAFF")
                .requestMatchers("/api/returns","/api/returns/**").hasAnyRole("STUDENT","PDT","LECTURE_STAFF")
                .requestMatchers("/api/handovers","/api/handovers/**","/api/notifications","/api/notifications/**")
                    .hasAnyRole("STUDENT","PDT","LECTURE_STAFF","ADVISOR","CLUB_MANAGER")
                .anyRequest().hasAnyRole("STUDENT","ADVISOR","CLUB_MANAGER","PDT"))
            .exceptionHandling(e->e.authenticationEntryPoint((q,r,x)-> { r.setStatus(401);r.setContentType("application/json;charset=UTF-8");r.getWriter().write("{\"code\":\"UNAUTHENTICATED\",\"message\":\"Vui lòng đăng nhập để tiếp tục.\"}"); }))
            .addFilterBefore(new OncePerRequestFilter() {
                @Override protected void doFilterInternal(HttpServletRequest q,HttpServletResponse r,FilterChain f) throws ServletException,IOException {
                    String h=q.getHeader("Authorization");
                    if (h != null && h.startsWith("Bearer ")) {
                        var session = auth.authenticate(h.substring(7));
                        if (session != null) {
                            User user = session.user();
                            SecurityContextHolder.getContext().setAuthentication(
                                new UsernamePasswordAuthenticationToken(user, null, List.of(new SimpleGrantedAuthority("ROLE_" + user.role()))));
                            if ("/api/auth/me".equals(q.getServletPath())) {
                                r.setHeader(AuthService.SESSION_REMAINING_HEADER, Long.toString(auth.remainingMillis(session.expiresAt())));
                            }
                        }
                    }
                    f.doFilter(q,r);
                }
            },UsernamePasswordAuthenticationFilter.class).build();
    }
}
