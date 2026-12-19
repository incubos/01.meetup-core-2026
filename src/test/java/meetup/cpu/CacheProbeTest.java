package meetup.cpu;

import org.junit.jupiter.api.Test;

import java.util.SplittableRandom;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Checks which longs the periodic loop of {@link CacheProbe} reads. The slide counts its extra reads without a run.
 */
class CacheProbeTest {

    /**
     * The longs of a 128-byte block.
     */
    private static final int BLOCK_LONGS = 16;

    /**
     * The distance of the extra read in longs: 64 bytes, as in the probe.
     */
    private static final int NEIGHBOUR = 8;

    /**
     * The periods of the test, and the period of the control without extra reads of the probe.
     */
    private static final int[] PERIODS = {1, 2, 4, 8, CacheProbe.NEVER};

    /**
     * The count of charts/build.mjs: the main reads start at the second block, and each one leaves room for its extra
     * read and one more block.
     */
    private static int mainReadsOf(int length) {
        return (length - NEIGHBOUR - BLOCK_LONGS - 1) / BLOCK_LONGS;
    }

    @Test
    void controlPeriodExceedsMainReadsOfLargestArray() {
        // The control of the probe makes no extra read only if no pass over its largest array reaches the period
        int reads = mainReadsOf(CacheProbe.LARGE_LONGS);
        assertTrue(
                CacheProbe.NEVER > reads,
                "control period " + CacheProbe.NEVER + ", main reads " + reads);
    }

    @Test
    void controlPeriodIsPowerOfTwo() {
        // The control pass must make no extra reads. The mask k & (period - 1) picks the multiples of the period only
        // when the period is a power of two.
        assertEquals(
                1,
                Integer.bitCount(CacheProbe.NEVER),
                "control period " + CacheProbe.NEVER);
    }

    @Test
    void extraReadsTakeNeighboursOfWholePeriodsOfMainReads() {
        SplittableRandom random = new SplittableRandom(7);
        // The lengths cross the end of several main reads, so the last main read falls before and after a whole period
        for (int length = 80; length <= 160; length++) {
            // Random values of 40 bits tell the longs apart, so a read of another long changes the sum
            long[] a = random.longs(length, 1, 1L << 40).toArray();
            int mainReads = mainReadsOf(length);
            long main = 0;
            for (int k = 1; k <= mainReads; k++) {
                main += a[k * BLOCK_LONGS];
            }
            for (int period : PERIODS) {
                // Every main read with a number divisible by the period adds its neighbour
                long expected = main;
                for (int m = 1; m <= mainReads / period; m++) {
                    expected += a[m * period * BLOCK_LONGS + NEIGHBOUR];
                }
                assertEquals(
                        expected,
                        CacheProbe.extra(
                                a,
                                period,
                                NEIGHBOUR),
                        "period " + period + ", length " + length);
            }
        }
    }
}
