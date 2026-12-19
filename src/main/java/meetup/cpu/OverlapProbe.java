package meetup.cpu;

import org.jetbrains.annotations.VisibleForTesting;

import java.util.SplittableRandom;

/**
 * Looks for the reason why a pass over 4000 longs with step 8 is more than 8 times faster than a pass with step 1.
 *
 * <p>The probe times many passes of the loop {@code s += a[i]} in a row, in two ways.
 * An independent pass starts its sum from zero, as the methods of {@link StrideBench} do,
 * so it does not use the result of the pass before it.
 * Every chained pass after the first one starts its sum from the result of the pass before it,
 * so the additions of all passes form one chain.
 *
 * <p>In each round the probe times both kinds of passes at every step.
 * The time of an addition drifts from round to round, so the probe prints one round: the one with the smallest total.
 *
 * <p>Run with {@code make probe-overlap}.
 * The command forbids inlining of the methods with the loops, so both kinds of passes call the same method at a step.
 */
public final class OverlapProbe {

    /**
     * As many longs as the small array of {@link StrideBench} has: such an array fits into L1.
     */
    private static final int SIZE = 4000;

    private static final int[] STEPS = {1, 2, 4, 8};

    /**
     * The number of additions {@code s += a[i]} in one timed run.
     * It is the same at every step, so a run with a larger step makes more passes.
     */
    private static final int ADDITIONS = 1_000_000_000;

    private static final int WARMUP_ROUNDS = 3;

    private static final int ROUNDS = 9;

    private static final int INDEPENDENT = 0;

    private static final int CHAINED = 1;

    static volatile long sink;

    private OverlapProbe() {
    }

    static void main() {
        long[] a = new SplittableRandom(42).longs(SIZE).toArray();

        long[][][] rounds = new long[WARMUP_ROUNDS + ROUNDS][][];
        for (int round = 0; round < rounds.length; round++) {
            rounds[round] = round(a);
        }

        long[][] fastest =
                fastest(
                        rounds,
                        WARMUP_ROUNDS);

        System.out.printf(
                "Array of %d longs, the fastest of %d rounds, the time of one pass%n",
                SIZE,
                ROUNDS);
        for (int at = 0; at < STEPS.length; at++) {
            int passes = passes(STEPS[at]);
            System.out.printf(
                    "  step %d    independent passes %8.1f ns    chained passes %8.1f ns%n",
                    STEPS[at],
                    (double) fastest[at][INDEPENDENT] / passes,
                    (double) fastest[at][CHAINED] / passes);
        }
    }

    /**
     * Times one run of the independent passes and one run of the chained passes at every step.
     * Returns the times in nanoseconds: the first index is the position of the step in {@link #STEPS},
     * and the second index is {@link #INDEPENDENT} or {@link #CHAINED}.
     */
    private static long[][] round(long[] a) {
        long[][] times = new long[STEPS.length][2];
        for (int at = 0; at < STEPS.length; at++) {
            int step = STEPS[at];
            int passes = passes(step);

            long start = System.nanoTime();
            sink =
                    independent(
                            a,
                            step,
                            passes);
            long middle = System.nanoTime();
            sink =
                    chained(
                            a,
                            step,
                            passes);
            long end = System.nanoTime();

            times[at][INDEPENDENT] = middle - start;
            times[at][CHAINED] = end - middle;
        }
        return times;
    }

    private static int passes(int step) {
        return ADDITIONS / (SIZE / step);
    }

    /**
     * Returns the round with the smallest total of its times. The first rounds warm the code up and do not count.
     */
    @VisibleForTesting
    static long[][] fastest(
            long[][][] rounds,
            int warmup) {
        long[][] fastest = null;
        long fastestTotal = Long.MAX_VALUE;
        for (int round = warmup; round < rounds.length; round++) {
            long total = 0;
            for (long[] ofStep : rounds[round]) {
                total += ofStep[INDEPENDENT] + ofStep[CHAINED];
            }
            if (total < fastestTotal) {
                fastest = rounds[round];
                fastestTotal = total;
            }
        }
        return fastest;
    }

    /**
     * Makes the passes one after another, each with a sum that starts from zero.
     * Returns the sum of the results of all passes.
     */
    @VisibleForTesting
    static long independent(
            long[] a,
            int step,
            int passes) {
        long total = 0;
        for (int pass = 0; pass < passes; pass++) {
            total +=
                    pass(
                            a,
                            step,
                            // The sum of the pass starts from zero
                            0);
        }
        return total;
    }

    /**
     * Makes the passes one after another.
     * The first pass starts its sum from zero, and every next pass starts from the result of the pass before it.
     * Returns the result of the last pass.
     */
    @VisibleForTesting
    static long chained(
            long[] a,
            int step,
            int passes) {
        long carry = 0;
        for (int pass = 0; pass < passes; pass++) {
            carry =
                    pass(
                            a,
                            step,
                            carry);
        }
        return carry;
    }

    // The step is a literal in every loop, as in StrideBench
    private static long pass(
            long[] a,
            int step,
            long start) {
        return switch (step) {
            case 1 -> sum1(
                    a,
                    start);
            case 2 -> sum2(
                    a,
                    start);
            case 4 -> sum4(
                    a,
                    start);
            case 8 -> sum8(
                    a,
                    start);
            default -> throw new IllegalArgumentException("The probe has no loop with the step " + step);
        };
    }

    private static long sum1(
            long[] a,
            long s) {
        for (int i = 0; i < a.length; i += 1) {
            s += a[i];
        }
        return s;
    }

    private static long sum2(
            long[] a,
            long s) {
        for (int i = 0; i < a.length; i += 2) {
            s += a[i];
        }
        return s;
    }

    private static long sum4(
            long[] a,
            long s) {
        for (int i = 0; i < a.length; i += 4) {
            s += a[i];
        }
        return s;
    }

    private static long sum8(
            long[] a,
            long s) {
        for (int i = 0; i < a.length; i += 8) {
            s += a[i];
        }
        return s;
    }
}
