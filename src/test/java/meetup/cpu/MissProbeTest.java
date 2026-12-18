package meetup.cpu;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * Checks that a pass of every loop of {@link MissProbe} makes as many iterations as {@code MissProbe.iterations} says.
 *
 * <p>Also checks the sum of a stream at each of its two steps and the extra reads of the loops.
 * The probe must run the given number of measured passes and write their iterations.
 */
// A broken chain keeps a pass running forever, so JUnit stops waiting for a test after a minute and fails it
@Timeout(value = 1, unit = TimeUnit.MINUTES, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class MissProbeTest {

    /**
     * Lengths around a multiple of the 16 longs of a block, so the last iteration falls at different places.
     */
    private static final int[] LENGTHS = {1024, 1025, 1031, 1032, 1033, 1039, 1040, 4096};

    @Test
    void iterationsAccountForReadsOfStreams() {
        for (int length : LENGTHS) {
            // With ones in the array the sum of a pass is the number of its reads
            long[] ones = new long[length];
            Arrays.fill(
                    ones,
                    1);

            assertEquals(
                    MissProbe.iterations(
                            "single",
                            length),
                    MissProbe.run(
                            "single",
                            ones),
                    "single " + length);
            assertEquals(
                    MissProbe.iterations(
                            "step64",
                            length),
                    MissProbe.run(
                            "step64",
                            ones),
                    "step64 " + length);
            assertEquals(
                    2 * MissProbe.iterations(
                            "same-block",
                            length),
                    MissProbe.run(
                            "same-block",
                            ones),
                    "same-block " + length);
            assertEquals(
                    2 * MissProbe.iterations(
                            "neighbour",
                            length),
                    MissProbe.run(
                            "neighbour",
                            ones),
                    "neighbour " + length);
            long every64 =
                    MissProbe.iterations(
                            "neighbour-every-64",
                            length);
            assertEquals(
                    every64 + every64 / 64,
                    MissProbe.run(
                            "neighbour-every-64",
                            ones),
                    "neighbour-every-64 " + length);
        }
    }

    @Test
    void iterationsMatchHopsOfChains() {
        for (int length : LENGTHS) {
            long[] chain = chainOf(length);

            // A chain returns one more than its count of hops, as its counter starts at one.
            // The extra reads give zeros here.
            for (String variant : new String[]{"chain", "chain-neighbour", "chain-neighbour-every-64"}) {
                long hops =
                        MissProbe.iterations(
                                variant,
                                length);
                assertEquals(
                        hops + 1,
                        MissProbe.run(
                                variant,
                                chain),
                        variant + " " + length);
            }
        }
    }

    @Test
    void chainsReadNeighbourAtTheirPeriod() {
        // A chain hops by 16 longs. The mark of a hop stands eight longs after the element that the hop reaches.
        long[] atFirstHop = chainOf(4096);
        atFirstHop[16 + 8] = 1;
        long[] at32ndHop = chainOf(4096);
        at32ndHop[32 * 16 + 8] = 1;
        long[] at64thHop = chainOf(4096);
        at64thHop[64 * 16 + 8] = 1;
        long[] at128thHop = chainOf(4096);
        at128thHop[128 * 16 + 8] = 1;
        // The result of a chain whose extra reads give an even sum
        long plain =
                MissProbe.iterations(
                        "chain",
                        4096) + 1;

        assertEquals(
                plain,
                MissProbe.run(
                        "chain",
                        atFirstHop));
        assertEquals(
                plain,
                MissProbe.run(
                        "chain",
                        at64thHop));
        assertEquals(
                plain + 1,
                MissProbe.run(
                        "chain-neighbour",
                        atFirstHop));
        assertEquals(
                plain + 1,
                MissProbe.run(
                        "chain-neighbour",
                        at128thHop));
        assertEquals(
                plain,
                MissProbe.run(
                        "chain-neighbour-every-64",
                        atFirstHop));
        assertEquals(
                plain,
                MissProbe.run(
                        "chain-neighbour-every-64",
                        at32ndHop));
        assertEquals(
                plain + 1,
                MissProbe.run(
                        "chain-neighbour-every-64",
                        at64thHop));
        assertEquals(
                plain + 1,
                MissProbe.run(
                        "chain-neighbour-every-64",
                        at128thHop));
    }

    private static long[] chainOf(int length) {
        long[] chain =
                MissProbe.prepare(
                        length,
                        // A chain, not random numbers
                        true);

        // Up to the last 64 longs, where the probe stops following links, every link leads 16 longs further
        for (int i = 0; i < length - 64; i += 16) {
            assertEquals(
                    i + 16,
                    chain[i]);
        }
        return chain;
    }

    @Test
    void streamsReadExtraLongsAtTheirOffsets() {
        // In the block k the long after the first one is 1_000_000 * k, and the neighbour 8 longs further is k
        long[] marked = new long[4096];
        for (int k = 0; k * 16 < marked.length; k++) {
            marked[k * 16 + 1] = 1_000_000L * k;
            marked[k * 16 + 8] = k;
        }
        long steps =
                MissProbe.iterations(
                        "single",
                        marked.length);

        // A stream reads the blocks from 1 to steps, one per step
        long sumOfBlockIndices = steps * (steps + 1) / 2;
        long every64th = steps / 64;
        assertEquals(
                1_000_000 * sumOfBlockIndices,
                MissProbe.run(
                        "same-block",
                        marked));
        assertEquals(
                sumOfBlockIndices,
                MissProbe.run(
                        "neighbour",
                        marked));
        assertEquals(
                64 * every64th * (every64th + 1) / 2,
                MissProbe.run(
                        "neighbour-every-64",
                        marked));
    }

    @Test
    void streamsSumLongsAtTheirSteps() {
        // Every element holds its own index, so a stream gives the sum of the indices that it read
        long[] indexed = new long[4096];
        for (int i = 0; i < indexed.length; i++) {
            indexed[i] = i;
        }
        // A stream starts at the index 16 and stops 64 elements before the end of the array
        int end = indexed.length - 64;
        long wide = (end - 16) / 16;
        long narrow = (end - 16) / 8;

        // With a step of 16 the stream reads the indices 16, 32 and so on
        assertEquals(
                16 * wide * (wide + 1) / 2,
                MissProbe.run(
                        "single",
                        indexed));
        // With a step of 8 it reads the indices 16, 24 and so on
        assertEquals(
                16 * narrow + 8 * narrow * (narrow - 1) / 2,
                MissProbe.run(
                        "step64",
                        indexed));
    }

    @Test
    void writesIterationsOfMeasuredPasses(@TempDir Path directory) throws Exception {
        // The iterations of one pass over the 32 Mi longs of the probe: its steps of 8 longs or the hops of a chain
        Map<String, Long> expectedIterationsPerPass =
                Map.of(
                        "step64",
                        4_194_294L,
                        "chain",
                        2_097_148L);
        int passes = 2;
        for (Map.Entry<String, Long> variant : expectedIterationsPerPass.entrySet()) {
            Path result = directory.resolve(variant.getKey());

            MissProbe.main(new String[]{variant.getKey(), String.valueOf(passes), result.toString()});

            assertEquals(
                    "iterations " + passes * variant.getValue() + "\n",
                    Files.readString(result),
                    variant.getKey());
        }
    }

    @Test
    void runsWarmUpAndMeasuredPasses(@TempDir Path directory) throws Exception {
        int passes = 2;

        MissProbe.main(new String[]{"chain", String.valueOf(passes), directory.resolve("chain").toString()});

        // A chain returns one more than its count of hops: 508 hops over the 8 Ki longs in each of the 30 000 calls
        // of the warm-up and 2 097 148 hops over the 32 Mi longs in each measured pass
        assertEquals(
                30_000 * 509L + passes * 2_097_149L,
                MissProbe.sink);
    }
}
