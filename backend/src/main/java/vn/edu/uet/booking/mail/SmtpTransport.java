package vn.edu.uet.booking.mail;

import jakarta.mail.MessagingException;
import jakarta.mail.Session;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeBodyPart;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import java.nio.charset.StandardCharsets;
import java.util.Properties;
import java.util.function.BooleanSupplier;
import org.eclipse.angus.mail.smtp.SMTPAddressFailedException;
import org.eclipse.angus.mail.smtp.SMTPSendFailedException;
import org.springframework.stereotype.Component;
import vn.edu.uet.booking.mail.MailConfiguration.Settings;

@Component
class SmtpTransport {
    enum Outcome { ACCEPTED, RETRYABLE, REJECTED, UNCERTAIN, SKIPPED }

    private final Settings settings;
    private final String messageNamespace = java.util.UUID.randomUUID().toString();
    SmtpTransport(Settings settings) { this.settings = settings; }

    Outcome send(long id, String to, String subject, String body, String link, BooleanSupplier stillEligible) {
        Properties props = new Properties();
        props.setProperty("mail.smtp.auth", Boolean.toString(settings.auth()));
        props.setProperty("mail.smtp.starttls.enable", Boolean.toString(settings.starttls()));
        props.setProperty("mail.smtp.starttls.required", Boolean.toString(settings.starttls()));
        props.setProperty("mail.smtp.ssl.checkserveridentity", "true");
        props.setProperty("mail.smtp.connectiontimeout", "5000");
        props.setProperty("mail.smtp.timeout", "10000");
        props.setProperty("mail.smtp.writetimeout", "10000");
        Session session = Session.getInstance(props);
        jakarta.mail.Transport transport = null;
        boolean attempted = false;
        try {
            MimeMessage message = new MimeMessage(session);
            message.setFrom(new InternetAddress(settings.sender(), true));
            var recipient=new InternetAddress(to,true);
            message.setRecipient(jakarta.mail.Message.RecipientType.TO,recipient);
            message.setSubject(subject, StandardCharsets.UTF_8.name());
            MimeBodyPart plain = new MimeBodyPart();
            plain.setText(body, StandardCharsets.UTF_8.name());
            MimeBodyPart html = new MimeBodyPart();
            html.setContent(BookingMailHtml.render(body,link), "text/html; charset=UTF-8");
            MimeMultipart alternatives = new MimeMultipart("alternative");
            alternatives.addBodyPart(plain);
            alternatives.addBodyPart(html);
            message.setContent(alternatives);
            message.saveChanges();
            message.setHeader("Message-ID", "<p1-outbox-" + id + "." + messageNamespace + "@studenthub.invalid>");
            transport = session.getTransport("smtp");
            transport.connect(settings.host(), settings.port(),
                settings.auth() ? settings.username() : null, settings.auth() ? settings.password() : null);
            if (!stillEligible.getAsBoolean()) return Outcome.SKIPPED;
            attempted = true;
            transport.sendMessage(message,new jakarta.mail.Address[]{recipient});
            return Outcome.ACCEPTED;
        } catch (jakarta.mail.AuthenticationFailedException e) {
            return Outcome.REJECTED;
        } catch (SMTPSendFailedException e) {
            return response(e.getReturnCode());
        } catch (SMTPAddressFailedException e) {
            return response(e.getReturnCode());
        } catch (MessagingException e) {
            if (e.getNextException() instanceof SMTPAddressFailedException addressFailure)
                return response(addressFailure.getReturnCode());
            return attempted ? Outcome.UNCERTAIN : Outcome.RETRYABLE;
        } finally {
            if (transport != null) {
                try { transport.close(); } catch (MessagingException ignored) { /* SMTP DATA outcome is already known. */ }
            }
        }
    }

    private Outcome response(int code) {
        if (code >= 400 && code < 500) return Outcome.RETRYABLE;
        if (code >= 500 && code < 600) return Outcome.REJECTED;
        return Outcome.UNCERTAIN;
    }
}
