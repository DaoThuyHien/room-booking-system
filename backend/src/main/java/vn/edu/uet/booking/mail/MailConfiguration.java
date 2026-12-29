package vn.edu.uet.booking.mail;

import java.net.URI;
import java.util.Locale;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

@Configuration
@EnableConfigurationProperties(MailConfiguration.Settings.class)
public class MailConfiguration {
    @Bean
    ThreadPoolTaskScheduler smtpScheduler() {
        var scheduler = new ThreadPoolTaskScheduler();
        scheduler.setThreadNamePrefix("smtp-outbox-");
        return scheduler;
    }

    @Bean
    ThreadPoolTaskScheduler taskScheduler() {
        var scheduler = new ThreadPoolTaskScheduler();
        scheduler.setThreadNamePrefix("p1-workflow-");
        return scheduler;
    }

    @ConfigurationProperties("app.mail")
    public record Settings(String mode, String host, int port, boolean auth, boolean starttls,
                           String username, String password, String from, String allowedRecipients,
                           String testRecipient, boolean localTest) {
        public static final Settings OUTBOX = new Settings("OUTBOX", "", 0, true, true, "", "", "", "", "", false);

        public boolean enabled() { return "SMTP".equalsIgnoreCase(mode); }

        String destination() {
            String address=testRecipient==null || testRecipient.isBlank() ? allowedRecipients : testRecipient;
            if (address==null) return null;
            address=address.strip();
            String pattern=localTest ? "[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+[.]invalid" :
                "[A-Za-z0-9][A-Za-z0-9.+]*@gmail[.]com";
            return address.toLowerCase(Locale.ROOT).matches(pattern) ? address : null;
        }

        String sender() { return from==null || from.isBlank() ? username : from; }

        boolean configured() {
            if (destination()==null || sender()==null || sender().isBlank() || port<=0 || port>65535) return false;
            if (localTest) return "sink".equals(host) && !auth && !starttls;
            return host!=null && "smtp.gmail.com".equalsIgnoreCase(host.strip()) && port==587
                && auth && starttls && username!=null && !username.isBlank() && password!=null && !password.isBlank();
        }

        @Override public String toString() { return "MailSettings[mode=" + mode + "]"; }
    }

    public static String confirmationLink(String base, long requestId, String token) {
        URI uri;
        try {
            uri = URI.create(base.strip());
            String scheme = uri.getScheme();
            if (uri.getHost() == null || scheme == null
                || !java.util.Set.of("http","https").contains(scheme.toLowerCase(Locale.ROOT))
                || uri.getUserInfo() != null || uri.getQuery() != null || uri.getFragment() != null)
                throw new IllegalArgumentException();
        } catch (IllegalArgumentException e) {
            uri = URI.create("http://localhost:5173");
        }
        return uri.toASCIIString().replaceAll("/+$","") + "/confirm/" + requestId + "#token=" + token;
    }
}
