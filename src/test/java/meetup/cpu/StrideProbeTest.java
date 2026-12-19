package meetup.cpu;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * Checks the numbers of reads and of blocks that {@link StrideProbe} divides the time of a pass by.
 */
// A chain with a loop keeps chase running forever, so JUnit stops waiting for a test after a minute and fails it
@Timeout(value = 1, unit = TimeUnit.MINUTES, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class StrideProbeTest {

    /**
     * The longs of a 128-byte block.
     */
    private static final int BLOCK_LONGS = 16;

    /**
     * Steps in longs below, at and above a block, with and without a remainder for the lengths of the test.
     * The probe uses 15, 16, 17 and 24 among others.
     */
    private static final int[] STEPS = {8, 9, 15, 16, 17, 24, 48, 64};

    @Test
    void chainReadsCountReadsOfChain() {
        for (int longs = 64; longs <= 1_024; longs += BLOCK_LONGS) {
            for (int step : STEPS) {
                assertEquals(
                        StrideProbe.chase(
                                StrideProbe.chain(
                                        longs,
                                        step)),
                        StrideProbe.chainReads(
                                longs,
                                step),
                        "step " + step + ", length " + longs);
            }
        }
    }

    @Test
    void touchedBlocksCountBlocksOfReads() {
        // The arrays of the probe hold whole blocks
        for (int longs = 64; longs <= 1_024; longs += BLOCK_LONGS) {
            for (int step : STEPS) {
                Set<Integer> blocks = new HashSet<>();
                for (int i = 0; i < longs; i += step) {
                    blocks.add(i / BLOCK_LONGS);
                }
                assertEquals(
                        blocks.size(),
                        StrideProbe.touchedBlocks(
                                longs,
                                step),
                        "step " + step + ", length " + longs);
            }
        }
    }
}
