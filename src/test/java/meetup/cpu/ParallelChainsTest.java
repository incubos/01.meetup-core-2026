package meetup.cpu;

import org.junit.jupiter.api.Test;

import java.util.SplittableRandom;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * Checks that every cursor of {@link ParallelChains} walks its own chain from its own start.
 */
class ParallelChainsTest {

    private static final int LENGTH = 4096;

    private static final int STEPS = 1000;

    @Test
    void everyCursorWalksItsOwnChain() {
        // A random permutation: every long holds the index of the next read, and no two indexes lead to one
        long[] next = new long[LENGTH];
        for (int i = 0; i < LENGTH; i++) {
            next[i] = i;
        }
        SplittableRandom random = new SplittableRandom(11);
        for (int i = LENGTH - 1; i > 0; i--) {
            int j = random.nextInt(i + 1);
            long swapped = next[i];
            next[i] = next[j];
            next[j] = swapped;
        }

        for (int count : ParallelChains.COUNTS) {
            // Distinct starts, so a cursor that walks the chain of another one ends at another index
            int[] start = new int[count];
            long expected = 0;
            for (int c = 0; c < count; c++) {
                start[c] = 61 * c + 5;
                int cursor = start[c];
                for (int s = 0; s < STEPS; s++) {
                    cursor = (int) next[cursor];
                }
                expected += cursor;
            }

            assertEquals(
                    expected,
                    ParallelChains.walk(
                            next,
                            start,
                            STEPS),
                    count + " chains");
        }
    }
}
