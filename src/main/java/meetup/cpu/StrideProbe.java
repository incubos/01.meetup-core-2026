package meetup.cpu;

import java.util.SplittableRandom;

/**
 * Looks for the reason why the step of 16 longs (128 bytes) is slower than the step of 8 on a large array.
 *
 * <p>Every group changes one thing against the plain loop {@code s += a[i]}: the step in bytes,
 * a literal step instead of a variable one, the reads inside a 128-byte block, the number of streams,
 * the direction, or the size of the array. The time is the best of several passes.
 *
 * <p>The cost of a block is the time of a pass divided by the number of 128-byte blocks that the pass touches.
 *
 * <p>Run with {@code make probe}.
 */
public final class StrideProbe {

    private static final int PASSES = 9;

    /**
     * How many times a loop runs on a small array before its measured passes. A measured pass is a regular call of
     * a method that already ran this many times.
     */
    private static final int WARMUP_CALLS = 30_000;

    private static final int BLOCK_LONGS = 16;

    static volatile long sink;

    interface Pass {
        long run(long[] a);
    }

    /**
     * One loop over the array.
     *
     * @param name what the loop does
     * @param pass the loop
     * @param step the distance between two iterations in longs
     */
    record Variant(
            String name,
            Pass pass,
            int step) {
    }

    private final long[] small;

    private final long[] array;

    private StrideProbe(
            long[] small,
            long[] array) {
        this.small = small;
        this.array = array;
    }

    public static void main(String[] args) {
        long[] small = fill(8 * 1024);
        StrideProbe probe = new StrideProbe(
                small,
                fill(64 * 1024 * 1024));
        System.out.printf("Array of %d MB, best of %d passes%n", probe.array.length / (128 * 1024), PASSES);
        probe.stepInBytes();
        probe.literalOrVariable();
        probe.readsInBlock();
        probe.streams();
        probe.direction();
        for (int megabytes : new int[] {8, 16, 32, 64, 128, 256}) {
            System.out.printf("array of %d MB%n", megabytes);
            new StrideProbe(
                    small,
                    fill(megabytes * 128 * 1024)).threeSteps();
        }
    }

    private void stepInBytes() {
        System.out.println("step in bytes, one read per step");
        for (int bytes : new int[] {64, 72, 80, 96, 112, 120, 128, 136, 160, 192, 256, 384, 512}) {
            report(variable(bytes / 8));
        }
    }

    private void literalOrVariable() {
        System.out.println("the same step as a literal and as a variable");
        report(literal8());
        report(variable(8));
        report(literal16());
        report(variable(16));
        report(literal32());
        report(variable(32));
    }

    private void readsInBlock() {
        System.out.println("step of 128 bytes, which longs of the block are read");
        report(variable(16));
        report(secondHalf());
        report(bothHalves());
        report(sameHalf());
        report(fourReads());
    }

    private void streams() {
        System.out.println("one stream and two independent streams");
        report(variable(8));
        report(twoStreams(8));
        report(variable(16));
        report(twoStreams(16));
        report(variable(32));
        report(twoStreams(32));
    }

    private void direction() {
        System.out.println("forward and backward");
        report(variable(8));
        report(backward(8));
        report(variable(16));
        report(backward(16));
    }

    private void threeSteps() {
        report(variable(8));
        report(variable(16));
        report(variable(32));
    }

    // ---- The loops ----

    private static Variant variable(int step) {
        return new Variant(
                step * 8 + " B",
                // The loop
                a -> strided(
                        a,
                        step),
                step);
    }

    private static long strided(
            long[] a,
            int step) {
        long s = 0;
        for (int i = 0; i < a.length; i += step) {
            s += a[i];
        }
        return s;
    }

    private static Variant literal8() {
        return new Variant(
                // The name in the report
                "64 B literal",
                // The loop
                a -> {
                    long s = 0;
                    for (int i = 0; i < a.length; i += 8) {
                        s += a[i];
                    }
                    return s;
                },
                // The step in longs
                8);
    }

    private static Variant literal16() {
        return new Variant(
                // The name in the report
                "128 B literal",
                // The loop
                a -> {
                    long s = 0;
                    for (int i = 0; i < a.length; i += 16) {
                        s += a[i];
                    }
                    return s;
                },
                // The step in longs
                16);
    }

    private static Variant literal32() {
        return new Variant(
                // The name in the report
                "256 B literal",
                // The loop
                a -> {
                    long s = 0;
                    for (int i = 0; i < a.length; i += 32) {
                        s += a[i];
                    }
                    return s;
                },
                // The step in longs
                32);
    }

    private static Variant secondHalf() {
        return new Variant(
                // The name in the report
                "128 B, second half only",
                // The loop
                a -> {
                    long s = 0;
                    for (int i = 8; i < a.length; i += 16) {
                        s += a[i];
                    }
                    return s;
                },
                // The step in longs
                16);
    }

    private static Variant bothHalves() {
        return new Variant(
                // The name in the report
                "128 B, both halves",
                // The loop
                a -> {
                    long s = 0;
                    for (int i = 0; i + 8 < a.length; i += 16) {
                        s += a[i] + a[i + 8];
                    }
                    return s;
                },
                // The step in longs
                16);
    }

    private static Variant sameHalf() {
        return new Variant(
                // The name in the report
                "128 B, two neighbours",
                // The loop
                a -> {
                    long s = 0;
                    for (int i = 0; i + 1 < a.length; i += 16) {
                        s += a[i] + a[i + 1];
                    }
                    return s;
                },
                // The step in longs
                16);
    }

    private static Variant fourReads() {
        return new Variant(
                // The name in the report
                "128 B, four reads",
                // The loop
                a -> {
                    long s = 0;
                    for (int i = 0; i + 12 < a.length; i += 16) {
                        s += a[i] + a[i + 4] + a[i + 8] + a[i + 12];
                    }
                    return s;
                },
                // The step in longs
                16);
    }

    private static Variant twoStreams(int step) {
        return new Variant(
                step * 8 + " B, two streams",
                // The loop
                a -> {
                    int half = a.length / 2;
                    long s = 0;
                    for (int i = 0; i < half; i += step) {
                        s += a[i] + a[i + half];
                    }
                    return s;
                },
                step);
    }

    private static Variant backward(int step) {
        return new Variant(
                step * 8 + " B, backward",
                // The loop
                a -> {
                    long s = 0;
                    for (int i = a.length - step; i >= 0; i -= step) {
                        s += a[i];
                    }
                    return s;
                },
                step);
    }

    // ---- The measurement ----

    private static long[] fill(int longs) {
        long[] a = new long[longs];
        SplittableRandom random = new SplittableRandom(42);
        for (int i = 0; i < longs; i++) {
            a[i] = random.nextLong();
        }
        return a;
    }

    private void report(Variant variant) {
        long total = 0;
        for (int i = 0; i < WARMUP_CALLS; i++) {
            total += variant.pass().run(small);
        }
        double best = Double.MAX_VALUE;
        for (int i = 0; i < PASSES; i++) {
            long start = System.nanoTime();
            total += variant.pass().run(array);
            best = Math.min(
                    best,
                    (System.nanoTime() - start) / 1e6);
        }
        sink = total;
        // A step of up to one block touches every block. A longer step skips blocks.
        double allBlocks = array.length / (double) BLOCK_LONGS;
        double touched = variant.step() <= BLOCK_LONGS ? allBlocks : allBlocks * BLOCK_LONGS / variant.step();
        System.out.printf("  %-26s %8.3f ms   %5.2f ns per block%n", variant.name(), best, best * 1e6 / touched);
    }
}
