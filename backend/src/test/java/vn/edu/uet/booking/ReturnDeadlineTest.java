package vn.edu.uet.booking;

import java.time.Instant;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import static org.junit.jupiter.api.Assertions.*;

class ReturnDeadlineTest {
    private final Instant end = Instant.parse("2026-12-07T01:00:00Z");

    @ParameterizedTest
    @CsvSource({"-1,false,false","0,true,false","600,true,false","899,true,false","900,true,true","901,true,true"})
    void checksCurrentEndAndExclusiveEvidenceCutoff(long seconds, boolean overdue, boolean expired) {
        var deadline = new ReturnDeadline(end);
        assertEquals(overdue,deadline.overdue(end.plusSeconds(seconds)));
        assertEquals(expired,deadline.expired(end.plusSeconds(seconds)));
    }
}
