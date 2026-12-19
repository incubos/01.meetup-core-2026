package meetup.cpu;

import org.jetbrains.annotations.VisibleForTesting;

import java.util.SplittableRandom;

/**
 * Looks for the reason why the step of 16 longs (128 bytes) is slower than the step of 8 on a large array.
 *
 * <p>The groups compare variants of the plain loop {@code s += a[i]}: the step in bytes,
 * a literal step instead of a variable one, the reads inside a 128-byte block, the number of streams,
 * the direction, one extra read at another offset and the size of the array.
 * One more group makes each read depend on the previous one. The time is the best of several passes.
 *
 * <p>The nominal number of blocks of a pass is the number of blocks that a pass over the whole array from its start
 * touches: {@code array.length / 16} for a step of up to 16 longs and one block per read for a longer step.
 * The cost of a block is the time of a pass divided by that number, whatever the extra reads and the loop bounds are.
 *
 * <p>Run with {@code make probe}.
 */
public final class StrideProbe {

    private static final int PASSES = 9;

    /**
     * How many times a loop runs on a small array before its measured passes over the large one.
     */
    private static final int WARMUP_CALLS = 30_000;

    private static final int BLOCK_LONGS = 16;

    /**
     * The number of longs of the main array, the same as the large array of {@link StrideBench}: 800 MB.
     */
    private static final int LARGE_LONGS = 100_000_000;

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

    static void main() {
        long[] small = fill(8 * 1024);
        StrideProbe probe = new StrideProbe(
                small,
                fill(LARGE_LONGS));

        System.out.printf(
                "Array of %d million longs, best of %d passes%n",
                LARGE_LONGS / 1_000_000,
                PASSES);
        probe.stepInBytes();
        probe.literalOrVariable();
        probe.readsInBlock();
        probe.streams();
        probe.direction();
        probe.extraRead();
        probe.dependentReads();

        for (int megabytes : new int[] {8, 16, 32, 64, 128, 256}) {
            System.out.printf(
                    "array of %d MB%n",
                    megabytes);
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
        report(literal16());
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

    private void extraRead() {
        System.out.println("step of 128 bytes and one extra read every 64 iterations");
        report(extra(0));
        report(extra(8));
        report(extra(-8));
        report(extra(16));
        report(extra(32));
        report(extra(4));
        report(extra(1024));
        report(extra(24));
        report(extra(40));
        report(extra(1032));
    }

    private void dependentReads() {
        System.out.println("dependent reads, every read waits for the previous one");
        for (int bytes : new int[] {64, 120, 128, 136, 192}) {
            reportChase(bytes / 8);
        }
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

    private static Variant extra(int delta) {
        return new Variant(
                delta == 0 ? "128 B, no periodic read" : "128 B, extra read at " + delta * 8 + " B",
                // The loop
                a -> extraRead(
                        a,
                        delta),
                // The step in longs
                16);
    }

    /**
     * Reads one long per 128-byte block and, every 64 blocks, one more long at the given offset in longs.
     * An offset of zero stands for the control run.
     * Its period is so long that a pass reads the same long twice only in the first iteration.
     */
    private static long extraRead(
            long[] a,
            int delta) {
        long s = 0;
        int mask = delta == 0 ? (1 << 30) - 1 : 63;
        // The loop stops early enough for the largest offset of the group
        for (int i = 16, k = 0; i + 1100 < a.length; i += 16, k++) {
            s += a[i];
            if ((k & mask) == 0) {
                s += a[i + delta];
            }
        }
        return s;
    }

    /**
     * Follows a chain in which every element holds the index of the next one, so a read waits for the previous one.
     */
    @VisibleForTesting
    static long chase(long[] chain) {
        int i = 0;
        long reads = 0;
        while (i < chain.length) {
            i = (int) chain[i];
            reads++;
        }
        return reads;
    }

    @VisibleForTesting
    static long[] chain(
            int longs,
            int step) {
        long[] chain = new long[longs];
        for (int i = 0; i < longs; i += step) {
            chain[i] = (long) i + step;
        }
        return chain;
    }

    /**
     * The number of reads of a chain over {@code longs} longs with a step of {@code step} longs.
     * The chain also reads the last, shorter step of the array.
     */
    @VisibleForTesting
    static long chainReads(
            int longs,
            int step) {
        return Math.ceilDiv(longs, step);
    }

    /**
     * The number of 128-byte blocks that one read every {@code step} longs touches in an array of whole blocks.
     * A step of up to one block touches every block. A longer step touches one block per read,
     * the last, shorter step of the array included.
     */
    @VisibleForTesting
    static long touchedBlocks(
            int longs,
            int step) {
        return step <= BLOCK_LONGS ? longs / BLOCK_LONGS : Math.ceilDiv(longs, step);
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

    private void reportChase(int step) {
        long[] chain = chain(
                array.length,
                step);
        long[] smallChain = chain(
                small.length,
                step);

        long total = 0;
        for (int i = 0; i < WARMUP_CALLS; i++) {
            total += chase(smallChain);
        }

        double best = Double.MAX_VALUE;
        for (int i = 0; i < PASSES; i++) {
            long start = System.nanoTime();
            total += chase(chain);
            best = Math.min(
                    best,
                    (System.nanoTime() - start) / 1e6);
        }

        sink = total;
        long reads = chainReads(
                array.length,
                step);
        System.out.printf(
                "  %-26s %8.3f ms   %5.2f ns per read%n",
                "step " + step * 8 + " B",
                best,
                best * 1e6 / reads);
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
        long touched = touchedBlocks(
                array.length,
                variant.step());
        System.out.printf(
                "  %-26s %8.3f ms   %5.2f ns per block%n",
                variant.name(),
                best,
                best * 1e6 / touched);
    }
}
