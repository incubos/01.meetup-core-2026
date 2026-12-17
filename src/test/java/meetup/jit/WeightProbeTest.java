package meetup.jit;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.SplittableRandom;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

/**
 * Checks the file that {@link WeightProbe} writes in both modes.
 * In static mode it also checks an iteration count above {@link Integer#MAX_VALUE}.
 */
class WeightProbeTest {

    private static final int VALUES = 1_000;

    // Read StaticFlags.WEIGHT before changing the property so scoreStatic keeps the original weight
    private static final long STATIC_WEIGHT = StaticFlags.WEIGHT;

    // A different weight lets the test distinguish the two sources
    private static final long FIELD_WEIGHT = STATIC_WEIGHT + 3;

    @Test
    void writesTotalsInStaticMode(@TempDir Path directory) throws Exception {
        // With the weight 0 the sums of scoreStatic would be 0 for any number of passes
        assertNotEquals(
                0,
                STATIC_WEIGHT);
        setWeight(FIELD_WEIGHT);

        for (int passes = 1; passes <= 3; passes++) {
            Path file = directory.resolve("static-" + passes);

            runProbe(
                    "static",
                    passes,
                    file);

            assertEquals(
                    "iterations " + passes * VALUES + "\nsum " + passes * sumOfPass(STATIC_WEIGHT) + "\n",
                    Files.readString(file));
        }
    }

    @Test
    void writesTotalsInFieldMode(@TempDir Path directory) throws Exception {
        // The counter script tools/xctrace-counts.sh passes weight 3 to the probe for field-3
        for (long weight : new long[]{3, FIELD_WEIGHT}) {
            setWeight(weight);

            for (int passes = 2; passes <= 3; passes++) {
                Path file = directory.resolve("field-" + passes + "-" + weight);

                runProbe(
                        "field",
                        passes,
                        file);

                assertEquals(
                        "iterations " + passes * VALUES + "\nsum " + passes * sumOfPass(weight) + "\n",
                        Files.readString(file));
            }
        }
    }

    private static void setWeight(long weight) {
        System.setProperty(
                StaticFlags.PROPERTY,
                String.valueOf(weight));
    }

    @Test
    void writesIterationsBeyondInt(@TempDir Path directory) throws Exception {
        int passes = Integer.MAX_VALUE / VALUES + 1;
        Path file = directory.resolve("static");

        runProbe(
                "static",
                passes,
                file);

        assertEquals(
                "iterations " + (long) passes * VALUES + "\nsum " + passes * sumOfPass(STATIC_WEIGHT) + "\n",
                Files.readString(file));
    }

    private static void runProbe(
            String mode,
            int passes,
            Path file) throws IOException {
        WeightProbe.main(new String[]{mode, String.valueOf(passes), file.toString()});
    }

    private static long sumOfPass(long weight) {
        return Scoring.score(
                new SplittableRandom(42).longs(VALUES).toArray(),
                weight);
    }
}
