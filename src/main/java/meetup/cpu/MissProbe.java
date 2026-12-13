package meetup.cpu;

import org.jetbrains.annotations.VisibleForTesting;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.SplittableRandom;

/**
 * Runs the given number of passes of one variant of the stride loop or of the dependent chain,
 * so that an external tool can count the load misses of the first level data cache across the whole process.
 * The probe has its own loops, written like the loops of {@link CacheProbe}.
 *
 * <p>The arguments are the name of the variant, the number of passes over the array and a file.
 * The program writes the number of iterations of the measured passes into the file,
 * and {@code tools/xctrace-counts.sh} reads it after the recording ends.
 *
 * <p>Run with {@code make probe-misses}.
 */
public final class MissProbe {

    private static final int BLOCK_LONGS = 16;

    private static final int NEIGHBOUR = 8;

    private static final int STREAM_START = BLOCK_LONGS;

    /**
     * The loops stop this many longs before the end of the array, so an extra read stays inside it.
     */
    private static final int TAIL_LONGS = 4 * BLOCK_LONGS;

    private static final int NEVER = 1 << 30;

    private static final int EVERY_64 = 64;

    private static final int EVERY_ITERATION = 1;

    private static final int NO_DELTA = 0;

    private static final int SAME_BLOCK = 1;

    /**
     * The number of longs of the large array: 256 MB.
     */
    private static final int LARGE_LONGS = 32 * 1024 * 1024;

    private static final int SMALL_LONGS = 8 * 1024;

    private static final int WARMUP_CALLS = 30_000;

    static volatile long sink;

    static void main(String[] args) throws IOException {
        String variant = args[0];
        int passes = Integer.parseInt(args[1]);
        if (passes < 1) {
            throw new IllegalArgumentException("The number of passes must be positive: " + passes);
        }

        boolean chain = variant.startsWith("chain");
        long[] small = prepare(
                SMALL_LONGS,
                chain);
        long[] large = prepare(
                LARGE_LONGS,
                chain);

        long total = 0;
        for (int i = 0; i < WARMUP_CALLS; i++) {
            total += run(
                    variant,
                    small);
        }

        for (int pass = 0; pass < passes; pass++) {
            total += run(
                    variant,
                    large);
        }

        sink = total;
        Files.writeString(
                Path.of(args[2]),
                "iterations " + passes * (long) iterations(
                        variant,
                        large.length) + "\n");
    }

    /**
     * The iterations of one pass: the steps of a stream or the hops of a chain.
     */
    @VisibleForTesting
    static int iterations(
            String variant,
            int length) {
        if (variant.startsWith("chain")) {
            // A chain starts at the first element, so its count does not subtract STREAM_START
            return (length - TAIL_LONGS + BLOCK_LONGS - 1) / BLOCK_LONGS;
        }

        int step = variant.equals("step64") ? NEIGHBOUR : BLOCK_LONGS;
        return (length - TAIL_LONGS - STREAM_START + step - 1) / step;
    }

    @VisibleForTesting
    static long[] prepare(
            int longs,
            boolean chain) {
        long[] a = new long[longs];
        if (chain) {
            for (int i = 0; i + BLOCK_LONGS <= longs; i += BLOCK_LONGS) {
                a[i] = (long) i + BLOCK_LONGS;
            }
            return a;
        }
        SplittableRandom random = new SplittableRandom(42);
        for (int i = 0; i < longs; i++) {
            a[i] = random.nextLong();
        }
        return a;
    }

    @VisibleForTesting
    static long run(
            String variant,
            long[] a) {
        return switch (variant) {
            case "single" -> stream(
                    a,
                    BLOCK_LONGS,
                    NO_DELTA,
                    NEVER);
            case "step64" -> stream(
                    a,
                    NEIGHBOUR,
                    NO_DELTA,
                    NEVER);
            case "same-block" -> stream(
                    a,
                    BLOCK_LONGS,
                    SAME_BLOCK,
                    EVERY_ITERATION);
            case "neighbour" -> stream(
                    a,
                    BLOCK_LONGS,
                    NEIGHBOUR,
                    EVERY_ITERATION);
            case "neighbour-every-64" -> stream(
                    a,
                    BLOCK_LONGS,
                    NEIGHBOUR,
                    EVERY_64);
            case "chain" -> chain(
                    a,
                    NEIGHBOUR,
                    NEVER);
            case "chain-neighbour" -> chain(
                    a,
                    NEIGHBOUR,
                    EVERY_ITERATION);
            case "chain-neighbour-every-64" -> chain(
                    a,
                    NEIGHBOUR,
                    EVERY_64);
            default -> throw new IllegalArgumentException("Unknown variant of the probe: " + variant);
        };
    }

    /**
     * Reads {@code a[i]} and moves {@code i} by {@code step} longs per iteration.
     * Every {@code period} iterations the loop also reads {@code a[i + delta]}. The period is a power of two.
     * When the period is greater than the number of iterations of a pass, the loop makes no extra read.
     */
    private static long stream(
            long[] a,
            int step,
            int delta,
            int period) {
        long s = 0;
        int mask = period - 1;
        for (int i = STREAM_START, k = 1; i < a.length - TAIL_LONGS; i += step, k++) {
            s += a[i];
            if ((k & mask) == 0) {
                s += a[i + delta];
            }
        }
        return s;
    }

    /**
     * Follows a chain that steps by 128 bytes and, every {@code period} hops, reads one more long {@code delta} longs
     * from the element that the hop reached. The extra read does not take part in the address of the next hop.
     */
    private static long chain(
            long[] a,
            int delta,
            int period) {
        int i = 0;
        long hops = 1;
        long s = 0;
        int mask = period - 1;
        while (i < a.length - TAIL_LONGS) {
            i = (int) a[i];
            if ((hops & mask) == 0) {
                s += a[i + delta];
            }
            hops++;
        }
        return hops + (s & 1);
    }
}
