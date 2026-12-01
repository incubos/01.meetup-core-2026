package meetup.memory;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * The data that {@link BranchProbe} prepares and the file that it writes for a run of two passes.
 */
class BranchProbeTest {

    private static final int VALUES = 1_000_000;

    @Test
    void preparesValuesInRequestedOrder() {
        long[] random = Data.randomValues(VALUES);
        long[] sorted = random.clone();
        Arrays.sort(sorted);

        assertArrayEquals(
                random,
                BranchProbe.data("random"));
        assertArrayEquals(
                sorted,
                BranchProbe.data("sorted"));
    }

    @Test
    void writesTotalsAfterTwoPasses(@TempDir Path directory) throws Exception {
        long[] values = Data.randomValues(VALUES);
        long sumOfPass = BranchBench.sumIfLarge(values);
        long smallest = Arrays.stream(values).min().orElseThrow();
        Path random = directory.resolve("random");
        Path sorted = directory.resolve("sorted");
        int passes = 2;

        BranchProbe.main(new String[]{"random", String.valueOf(passes), random.toString()});
        BranchProbe.main(new String[]{"sorted", String.valueOf(passes), sorted.toString()});

        // The order of the data changes only the field named first
        String fields = "iterations " + passes * VALUES + "\nsum " + passes * sumOfPass + "\nfirst ";
        assertEquals(
                fields + values[0] + "\n",
                Files.readString(random));
        assertEquals(
                fields + smallest + "\n",
                Files.readString(sorted));
    }
}
