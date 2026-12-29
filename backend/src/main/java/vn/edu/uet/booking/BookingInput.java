package vn.edu.uet.booking;

import java.time.OffsetDateTime;
import jakarta.validation.constraints.*;

public record BookingInput(Long organizationId,Long approverId,@NotNull Long roomId,
    @NotBlank @Size(min=10,max=2000) String purpose,@NotNull OffsetDateTime startAt,@NotNull OffsetDateTime endAt,
    @Min(1) @Max(5000) int attendees,@NotBlank @Size(max=100) String idempotencyKey, BookingMode bookingMode, @jakarta.validation.Valid Representative representative, Boolean acceptReviewRisk) {
    public record Representative(@NotBlank String type, Integer clubId, @Size(max=150) String groupName,
        @Size(max=250) String signerName, @Size(max=254) @Email String signerEmail, @Size(max=150) String signerRole) {}
    public BookingInput {
        if (bookingMode == null) bookingMode = BookingMode.SINGLE_DAY;
    }
}
