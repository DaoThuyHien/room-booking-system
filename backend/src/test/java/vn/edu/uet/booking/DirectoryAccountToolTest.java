package vn.edu.uet.booking;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class DirectoryAccountToolTest {
    @Test void controlledModeIsRestrictedToKnownDatabaseNames() {
        assertThat(DirectoryAccountTool.controlledLoginDatabase("studenthub")).isTrue();
        assertThat(DirectoryAccountTool.controlledLoginDatabase("studenthub_quick_demo")).isTrue();
        assertThat(DirectoryAccountTool.controlledLoginDatabase("unrelated")).isFalse();
    }
}
