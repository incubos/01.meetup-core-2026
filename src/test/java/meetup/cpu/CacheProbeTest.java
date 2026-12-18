package meetup.cpu;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * Checks the number of extra reads of the periodic loop of {@link CacheProbe}, which the slide counts without a run.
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
     * The periods of the test, and the period of the control without extra reads, as in the probe.
     */
    private static final int[] PERIODS = {1, 2, 4, 8, 1 << 30};

    @Test
    void extraReadsCountWholePeriodsOfMainReads() {
        // The lengths cross the end of several main reads, so the last main read falls before and after a whole period
        for (int length = 80; length <= 160; length++) {
            // Only the longs of the extra reads hold ones, so the sum of a pass is the number of its extra reads
            long[] marked = new long[length];
            for (int i = NEIGHBOUR; i < length; i += BLOCK_LONGS) {
                marked[i] = 1;
            }
            // The count of charts/build.mjs: the main reads start at the second block, and each one leaves room for its
            // extra read and one more block
            int mainReads = (length - NEIGHBOUR - BLOCK_LONGS - 1) / BLOCK_LONGS;
            for (int period : PERIODS) {
                assertEquals(
                        mainReads / period,
                        CacheProbe.extra(
                                marked,
                                period,
                                NEIGHBOUR),
                        "period " + period + ", length " + length);
            }
        }
    }
}
