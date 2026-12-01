package meetup.memory;

import java.util.SplittableRandom;

/**
 * Shared data of the sorting benchmarks: the same values for long[] and for {@code ArrayList<Long>}.
 */
final class Data {

    /**
     * Outside the Long.valueOf cache of the measured JDK, -128 to 127, so every element gets its own Long.
     */
    static final long MIN = 1_000;
    static final int RANGE = 1 << 20;

    /**
     * The threshold is in the middle of the range, so v >= THRESHOLD is true for about half of the values.
     */
    static final long THRESHOLD = MIN + RANGE / 2;

    private Data() {
    }

    static long[] randomValues(int n) {
        SplittableRandom r = new SplittableRandom(42);
        long[] a = new long[n];
        for (int i = 0; i < n; i++) {
            a[i] = MIN + r.nextInt(RANGE);
        }
        return a;
    }
}
