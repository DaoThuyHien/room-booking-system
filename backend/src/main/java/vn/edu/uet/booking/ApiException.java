package vn.edu.uet.booking;

import java.time.Instant;

public class ApiException extends RuntimeException {
    private final int status;
    private final String code;
    private final Instant safeConfirmationAt;
    public ApiException(int status, String code, String message) { this(status, code, message, null); }
    public ApiException(int status, String code, String message, Instant safeConfirmationAt) {
        super(message); this.status=status; this.code=code; this.safeConfirmationAt=safeConfirmationAt;
    }
    public Instant safeConfirmationAt() { return safeConfirmationAt; }
    public int status() { return status; }
    public String code() { return code; }
    public static ApiException bad(String code, String message) { return new ApiException(400,code,message); }
    public static ApiException conflict(String message) { return new ApiException(409,"STATE_CONFLICT",message); }
    public static ApiException forbidden() { return new ApiException(403,"FORBIDDEN","Bạn không có quyền thực hiện thao tác này."); }
}
