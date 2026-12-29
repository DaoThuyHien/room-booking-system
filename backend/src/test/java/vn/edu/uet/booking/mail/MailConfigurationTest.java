package vn.edu.uet.booking.mail;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class MailConfigurationTest {
    @Test void routesToOneGmailWithAuthenticatedStartTls() {
        assertTrue(gmail(587,true,"owner@gmail.com","").configured());
        assertFalse(gmail(465,true,"owner@gmail.com","").configured());
        assertFalse(gmail(587,false,"owner@gmail.com","").configured());
        assertFalse(gmail(587,true,"person@vnu.edu.vn","owner@gmail.com").configured());
        assertNull(gmail(587,true,"","owner@gmail.com,other@gmail.com").destination());
        assertEquals("owner@gmail.com",gmail(587,true,"","owner@gmail.com").destination());
        assertEquals("receiver@gmail.com",gmail(587,true,"receiver@gmail.com","owner@gmail.com").destination());
    }

    @Test void qaSinkRequiresExplicitModeAndSyntheticRecipient() {
        assertTrue(new MailConfiguration.Settings("SMTP","sink",1025,false,false,"","","sender@example.invalid",
            "","qa@example.invalid",true).configured());
        assertFalse(new MailConfiguration.Settings("SMTP","sink",1025,false,false,"","","sender@example.invalid",
            "","owner@gmail.com",true).configured());
    }

    @Test void confirmationUrlKeepsTokenOutOfTheHttpRequest() {
        assertEquals("https://my.demo/confirm/16#token=abc", MailConfiguration.confirmationLink("https://my.demo/",16,"abc"));
        assertEquals("http://localhost:5173/confirm/16#token=abc", MailConfiguration.confirmationLink("https://me@invalid.test/path",16,"abc"));
    }

    private MailConfiguration.Settings gmail(int port,boolean tls,String route,String existing) {
        return new MailConfiguration.Settings("SMTP","smtp.gmail.com",port,true,tls,"sender@gmail.com",
            "local-unit-test-value","",existing,route,false);
    }
}
