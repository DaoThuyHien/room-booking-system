package vn.edu.uet.booking;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class DirectoryActivationToolTest {
    @Test void localPasswordPreservesStudentCodeAndSourceEmailLocalPart() {
        assertThat(DirectoryActivationTool.localPassword("00012345",null)).isEqualTo("00012345");
        assertThat(DirectoryActivationTool.localPassword(null,"Teacher.Test@example.invalid")).isEqualTo("Teacher.Test");
        assertThat(DirectoryActivationTool.localPassword(null,"invalid")).isNull();
    }

    @Test void publicPasswordRejectsPredictableOrInvalidInput() {
        assertThat(DirectoryActivationTool.strongPassword("00012345","00012345")).isFalse();
        assertThat(DirectoryActivationTool.strongPassword("a".repeat(72),null)).isFalse();
        assertThat(DirectoryActivationTool.strongPassword("D7#example!A9$mQe2*Ws",null)).isTrue();
        assertThat(DirectoryActivationTool.strongPassword("D7#example!A9$mQe2*Ws".repeat(4),null)).isFalse();
    }
}
