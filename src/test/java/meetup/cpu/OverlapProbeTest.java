package meetup.cpu;

import org.junit.jupiter.api.Test;

import java.util.SplittableRandom;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;

/**
 * Checks the sums that both kinds of passes of {@link OverlapProbe} return and the round that it chooses.
 */
class OverlapProbeTest {

    private static final int PASSES = 3;

    @Test
    void independentAndChainedReturnSumTimesPasses() {
        long[] a = new SplittableRandom(7).longs(4001).toArray();
        for (int step : new int[]{1, 2, 4, 8}) {
            long sum = 0;
            for (int i = 0; i < a.length; i += step) {
                sum += a[i];
            }

            assertEquals(
                    PASSES * sum,
                    OverlapProbe.independent(
                            a,
                            step,
                            PASSES),
                    "independent passes with step " + step);
            assertEquals(
                    PASSES * sum,
                    OverlapProbe.chained(
                            a,
                            step,
                            PASSES),
                    "chained passes with step " + step);
        }
    }

    // The warm-up round has the smallest times of all.
    // A probe that counted only one step or only one kind of passes would choose the first or the last measured round.
    @Test
    void fastestRoundHasSmallestTotalAfterWarmup() {
        long[][] warmup = {{1, 1}, {1, 1}};
        long[][] first = {{5, 15}, {30, 60}};
        long[][] middle = {{20, 30}, {20, 20}};
        long[][] last = {{45, 30}, {15, 5}};
        int warmupRounds = 1;

        long[][] fastest =
                OverlapProbe.fastest(
                        new long[][][]{warmup, first, middle, last},
                        warmupRounds);

        assertSame(
                middle,
                fastest);
    }
}
