package vn.edu.uet.booking.mail;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class MailPolicyTest {
    @Test
    void confirmationAndProgressHaveDifferentRecipients() {
        assertTrue(MailPolicy.allows("STUDENT", false));
        assertFalse(MailPolicy.allows("STUDENT", true));
        for (String role : new String[]{"ADVISOR", "CLUB_MANAGER"}) {
            assertTrue(MailPolicy.allows(role, true));
            assertFalse(MailPolicy.allows(role, false));
        }
        for (String role : new String[]{"PDT", "LECTURE_STAFF", "UNKNOWN"}) {
            assertFalse(MailPolicy.allows(role, true));
            assertFalse(MailPolicy.allows(role, false));
        }
    }
}
