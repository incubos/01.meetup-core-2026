package meetup.jit;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

/**
 * Checks that {@link TogglesBench#setup()} gives the same weight to all three versions of the score,
 * so the benchmarks compare where the weight comes from and not different weights.
 */
class TogglesBenchTest {

    @Test
    void allVersionsScoreWithWeightOfTrial() throws Throwable {
        String property = System.getProperty(StaticFlags.PROPERTY);
        TogglesBench bench = new TogglesBench();
        // The weight of a static final is fixed for the whole JVM, so the trial takes it
        bench.weight = StaticFlags.WEIGHT;
        bench.size = 1_000;
        try {
            bench.setup();

            long expected = bench.staticFinal();
            // With the weight 0 every version scores 0, and a version without its weight would pass
            assertNotEquals(
                    0,
                    expected);
            assertEquals(
                    expected,
                    bench.beanField(),
                    "beanField");
            assertEquals(
                    expected,
                    bench.mutableCallSite(),
                    "mutableCallSite");
        } finally {
            System.setProperty(
                    StaticFlags.PROPERTY,
                    property);
        }
    }
}
