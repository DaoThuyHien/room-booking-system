package vn.edu.uet.booking.mail;

import java.util.Map;

public final class MailPolicy {
    private MailPolicy() {}

    private static final Map<String,String> ROLE_LABELS = Map.of(
        "STUDENT", "Sinh viên", "ADVISOR", "CVHT", "CLUB_MANAGER", "Chủ nhiệm CLB");

    public static String recipientLabel(String role) {
        return ROLE_LABELS.get(role);
    }

    /** Confirmation requests and reminders always carry a one-use link. */
    public static boolean allows(String role, boolean confirmation) {
        return ROLE_LABELS.containsKey(role) && (confirmation != "STUDENT".equals(role));
    }

    static java.util.Set<String> eligibleRoles() {
        return ROLE_LABELS.keySet();
    }
}
