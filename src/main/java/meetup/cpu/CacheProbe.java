package meetup.cpu;

import org.jetbrains.annotations.VisibleForTesting;

import java.util.SplittableRandom;

/**
 * Measures the caches of the processor and what switches on the fast mode of the step of 128 bytes.
 *
 * <p>For the latency of dependent reads the probe walks a random cycle on arrays of several sizes
 * and then a random cycle with a second read in the same 128-byte block.
 * It also walks a chain with a step of 128 bytes and reads one more element at one of several distances,
 * in every hop or in every 64th hop.
 * For comparison, the probe writes a random order of the 128-byte blocks to a table and then reads them in this order.
 * The next index comes from the table and does not depend on the data read.
 *
 * <p>The probe also times a stream with a step of 128 bytes and varies the extra reads:
 * their period, their distance from the stream, a burst of them at the start of a pass and reads of random blocks.
 * Other groups add a second read or other work to every iteration, shift the stream,
 * read another array and change the content of the array.
 *
 * <p>The last two groups sum all elements of an array of 64 KB and of an array of 100 million longs
 * and walk from 1 to 48 chains of dependent reads at once.
 * The loops of the sums differ in the number of independent sums and in the operations between two values of a sum.
 * One more loop sums every eighth long of the large array, as the step 8 of {@link StrideBench} does.
 *
 * <p>The groups of the burst and of the reads of other lines compare the times of whole passes.
 * They show whether the gain in the time of a pass stays, not in which iterations the mode was on.
 *
 * <p>The probe prints the time of the fastest of nine timed runs.
 * A timed run is one pass, but for the sums over the array of 64 KB it is 1024 passes.
 * The cost of a block is that time divided by the number of 128-byte blocks of the array.
 * The cost of a read is that time divided by the number of reads in a timed run.
 *
 * <p>Run with {@code make probe-cache}.
 * The target {@code asm} passes the argument {@code sums} to run only the sums and print the code of their methods.
 */
public final class CacheProbe {

    private static final int PASSES = 9;

    /**
     * How many times a method runs on a small array before its measured passes.
     * For a distance that does not fit the small array these warmup calls have no iterations.
     */
    private static final int WARMUP_CALLS = 30_000;

    /**
     * How many times a chase goes around its cycle before the measured passes.
     */
    private static final int WARMUP_CYCLES = 2;

    private static final int BLOCK_LONGS = 16;

    /**
     * The distance of 64 bytes in longs: the neighbour block of the 64-byte block that the stream reads.
     */
    private static final int NEIGHBOUR = 8;

    /**
     * A period so long that no pass reaches it: the extra read never happens.
     */
    @VisibleForTesting
    static final int NEVER = 1 << 30;

    private static final int EVERY_64 = 64;

    /**
     * A burst so long that it covers every iteration of a pass.
     */
    private static final int WHOLE_PASS = Integer.MAX_VALUE;

    /**
     * The number of longs of the large array, the same as the large array of {@link StrideBench}: 800 MB.
     */
    @VisibleForTesting
    static final int LARGE_LONGS = 100_000_000;

    private static final String LARGE_IN_TITLE = LARGE_LONGS / 1_000_000 + " million longs";

    private static final String LARGE_IN_ROW = LARGE_LONGS / 1_000_000 + "M longs";

    private static final int SMALL_LONGS = 8 * 1024;

    /**
     * The mask of {@link #sumXorOutside} and {@link #sumXorInside}.
     * It is not final, so the compiler reads it as a variable.
     */
    private static long mask = 0x5555_5555_5555_5555L;

    /**
     * Total reads per timed pass of the group of parallel chains, shared across all chains.
     */
    private static final int PARALLEL_READS = 6_000_000;

    static volatile long sink;

    interface Pass {
        long run(long[] a);
    }

    static void main(String[] args) {
        System.out.println("Best of " + PASSES + " passes");
        if (args.length > 0 && args[0].equals("sums")) {
            sums(
                    fill(
                            SMALL_LONGS,
                            // The seed
                            1),
                    fill(
                            LARGE_LONGS,
                            // The seed
                            42));
            return;
        }
        latency();
        firstReadOfBlock();

        long[] small = fill(
                SMALL_LONGS,
                // The seed
                1);
        long[] large = fill(
                LARGE_LONGS,
                // The seed
                42);

        period(
                small,
                large);
        burst(
                small,
                large);
        foreignReads(
                small,
                large);
        distance(
                small,
                large);
        secondRead(
                small,
                large);
        sameParity(
                small,
                large);
        extraWork(
                small,
                large);
        shiftedStream(
                small,
                large);
        otherArray(
                small,
                large);
        content(
                small,
                large);
        dependentChain();
        independentReads(
                small,
                large);
        sums(
                small,
                fill(
                        LARGE_LONGS,
                        // The seed
                        42));
        parallelChains();
    }

    // ---- The groups ----

    private static void latency() {
        System.out.println("dependent reads over a random cycle of 128-byte blocks, by the size of the array");
        long[] kilobytes = {16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 12288, 16384, 24576, 32768, 65536,
                131072, 524288};
        for (long size : kilobytes) {
            int blocks = (int) (size * 1024 / (BLOCK_LONGS * 8));
            long[] a = new long[blocks * BLOCK_LONGS];
            int[] next = cycle(
                    blocks,
                    // The seed
                    7);
            for (int block = 0; block < blocks; block++) {
                a[block * BLOCK_LONGS] = (long) next[block] * BLOCK_LONGS;
            }
            reportReads(
                    size >= 1024 ? size / 1024 + " MB" : size + " KB",
                    a,
                    blocks);
        }
    }

    private static void firstReadOfBlock() {
        System.out.println("random cycle over 4 MB, what follows the first read of a block");
        int blocks = 4 * 1024 * 1024 / (BLOCK_LONGS * 8);
        int[] next = cycle(
                blocks,
                // The seed
                11);
        long[] alone = new long[blocks * BLOCK_LONGS];
        for (int block = 0; block < blocks; block++) {
            alone[block * BLOCK_LONGS] = (long) next[block] * BLOCK_LONGS;
        }
        reportReads(
                // The name in the report
                "one read per block",
                alone,
                blocks);
        reportReads(
                // The name in the report
                "then a read at +64 B",
                twoReads(
                        next,
                        NEIGHBOUR),
                2 * blocks);
        reportReads(
                // The name in the report
                "then a read at +32 B",
                twoReads(
                        next,
                        // 32 bytes further, which is 4 longs
                        4),
                2 * blocks);
    }

    private static void period(
            long[] small,
            long[] large) {
        System.out.println("step of 128 bytes and one read at +64 B every `period` iterations");
        report(
                // The name in the report
                "never",
                // The loop
                a -> extra(
                        a,
                        NEVER,
                        NEIGHBOUR),
                small,
                large);
        for (int power : new int[] {22, 20, 18, 16, 14, 12, 6}) {
            report(
                    "period " + (1 << power),
                    // The loop
                    a -> extra(
                            a,
                            1 << power,
                            NEIGHBOUR),
                    small,
                    large);
        }
    }

    private static void burst(
            long[] small,
            long[] large) {
        System.out.println("step of 128 bytes and a read at +64 B in the first `burst` iterations of a pass");
        warmUpOn(
                // The loop
                a -> burst(
                        a,
                        // The burst
                        1024),
                large);
        report(
                // The name in the report
                "no burst",
                // The loop
                a -> burst(
                        a,
                        // No extra reads
                        0),
                small,
                large);
        report(
                // The name in the report
                "burst of 1024 iterations",
                // The loop
                a -> burst(
                        a,
                        // The burst
                        1024),
                small,
                large);
        report(
                // The name in the report
                "read in every iteration",
                // The loop
                a -> burst(
                        a,
                        WHOLE_PASS),
                small,
                large);
    }

    private static void foreignReads(
            long[] small,
            long[] large) {
        System.out.println("step of 128 bytes and, every 1024 iterations, reads of random blocks of the same array");
        SplittableRandom random = new SplittableRandom(7);
        int[] spots = new int[1 << 16];
        for (int i = 0; i < spots.length; i++) {
            spots[i] = random.nextInt(large.length - 2 * BLOCK_LONGS) & -BLOCK_LONGS;
        }
        warmUpOn(
                // The loop
                a -> foreign(
                        a,
                        EVERY_64,
                        // The number of random reads
                        32,
                        spots),
                large);
        for (int count : new int[] {0, 32}) {
            report(
                    "slow stream, " + count + " random reads",
                    // The loop
                    a -> foreign(
                            a,
                            NEVER,
                            count,
                            spots),
                    small,
                    large);
            report(
                    "fast stream, " + count + " random reads",
                    // The loop
                    a -> foreign(
                            a,
                            EVERY_64,
                            count,
                            spots),
                    small,
                    large);
        }
    }

    private static void distance(
            long[] small,
            long[] large) {
        System.out.println("step of 128 bytes and one read every 64 iterations at +distance");
        for (long bytes : new long[] {64, 192, 2112, 4160, 8256, 16448, 32832, 65600, 524352, 4194368, 33554496}) {
            int delta = (int) (bytes / 8);
            report(
                    "+" + bytes + " B",
                    // The loop
                    a -> extra(
                            a,
                            EVERY_64,
                            delta),
                    small,
                    large);
        }
    }

    private static void secondRead(
            long[] small,
            long[] large) {
        System.out.println("step of 128 bytes and a second read in every iteration at +offset");
        report(
                // The name in the report
                "single read",
                // The loop
                CacheProbe::single,
                small,
                large);
        for (int bytes : new int[] {8, 16, 24, 32, 40, 48, 56, 64, 72, 80, 96, 120, 128, 136, 192, 256}) {
            report(
                    "second read at +" + bytes + " B",
                    // The loop
                    a -> pair(
                            a,
                            bytes / 8),
                    small,
                    large);
        }
    }

    private static void sameParity(
            long[] small,
            long[] large) {
        // The distance is a number of 128-byte blocks, so both reads fall into 64-byte blocks of the same parity
        System.out.println("step of 128 bytes and a second read of a block of the same parity in every iteration");
        for (int blocks : new int[] {-32, -8, -4, -2, -1, 1, 2, 4, 8}) {
            report(
                    "second read at " + (blocks > 0 ? "+" : "") + blocks + " blocks",
                    // The loop
                    a -> shifted(
                            a,
                            // The start leaves room for the reads behind the stream
                            32 * BLOCK_LONGS,
                            blocks * BLOCK_LONGS),
                    small,
                    large);
        }
    }

    private static void extraWork(
            long[] small,
            long[] large) {
        System.out.println("step of 128 bytes and more work in every iteration");
        long[] other = new long[1024];
        for (int i = 0; i < other.length; i++) {
            other[i] = i;
        }
        report(
                // The name in the report
                "single read",
                // The loop
                CacheProbe::single,
                small,
                large);
        report(
                // The name in the report
                "plus a read of an unrelated small array",
                // The loop
                a -> unrelated(
                        a,
                        other),
                small,
                large);
        report(
                // The name in the report
                "plus two reads of the unrelated array",
                // The loop
                a -> unrelatedTwice(
                        a,
                        other),
                small,
                large);
        report(
                // The name in the report
                "plus arithmetic",
                // The loop
                CacheProbe::arithmetic,
                small,
                large);
    }

    private static void shiftedStream(
            long[] small,
            long[] large) {
        System.out.println("step of 128 bytes that starts at a shifted index, with a second read in every iteration");
        for (int shift : new int[] {0, 32, 64, 96}) {
            for (int bytes : new int[] {64, -64, 128}) {
                report(
                        "stream shifted by " + shift + " B, second read at " + (bytes > 0 ? "+" : "") + bytes + " B",
                        // The loop
                        a -> shifted(
                                a,
                                BLOCK_LONGS + shift / 8,
                                bytes / 8),
                        small,
                        large);
            }
        }
    }

    private static void otherArray(
            long[] small,
            long[] large) {
        System.out.println("step of 128 bytes and one read every 64 iterations from another array");
        long[] other = fill(
                LARGE_LONGS,
                // The seed
                43);
        report(
                // The name in the report
                "no extra read",
                // The loop
                a -> extra(
                        a,
                        NEVER,
                        NEIGHBOUR),
                small,
                large);
        report(
                // The name in the report
                "extra read at +64 B of the other array",
                // The loop
                a -> fromOther(
                        a,
                        other),
                small,
                large);
    }

    private static void content(
            long[] small,
            long[] large) {
        System.out.println("content of the array");
        SplittableRandom random = new SplittableRandom(5);
        for (String kind : new String[] {"random", "zeros", "small numbers", "address-like", "random again"}) {
            for (int i = 0; i < large.length; i++) {
                large[i] = value(
                        kind,
                        random);
            }
            report(
                    kind + ", 64 B",
                    // The loop
                    CacheProbe::strided8,
                    small,
                    large);
            report(
                    kind + ", 128 B",
                    // The loop
                    CacheProbe::strided16,
                    small,
                    large);
            report(
                    kind + ", 128 B and neighbour",
                    // The loop
                    a -> extra(
                            a,
                            EVERY_64,
                            NEIGHBOUR),
                    small,
                    large);
        }
    }

    /**
     * An address-like value is 8-byte aligned and lies in a range of 1 GB that starts at 0x600000000.
     */
    private static long value(
            String kind,
            SplittableRandom random) {
        return switch (kind) {
            case "zeros" -> 0L;
            case "small numbers" -> random.nextInt(1000);
            case "address-like" -> 0x0000_0006_0000_0000L + ((long) random.nextInt(1 << 27) << 3);
            default -> random.nextLong();
        };
    }

    private static void dependentChain() {
        System.out.println("dependent chain with a step of 128 bytes and an extra read in the hops");
        long[] small = chain(SMALL_LONGS);
        long[] large = chain(LARGE_LONGS);
        report(
                // The name in the report
                "plain chain",
                // The loop
                a -> follow(
                        a,
                        NEVER,
                        NEIGHBOUR),
                small,
                large);
        // Each row is the offset of the extra read in bytes and the period of it in hops
        for (int[] variant : new int[][] {{64, 1}, {-64, 1}, {64, 64}, {32, 1}, {128, 1}, {192, 1}}) {
            int bytes = variant[0];
            int period = variant[1];
            report(
                    chainName(
                            bytes,
                            period),
                    // The loop
                    a -> follow(
                            a,
                            period,
                            bytes / 8),
                    small,
                    large);
        }
    }

    private static String chainName(
            int bytes,
            int period) {
        String offset = (bytes > 0 ? "+" : "") + bytes;
        return "extra read at " + offset + " B every " + (period == 1 ? "hop" : period + " hops");
    }

    private static void independentReads(
            long[] small,
            long[] large) {
        String title = "one read of every 128-byte block in random order, no address depends on a value of the array";
        System.out.println(title);
        int[] smallIndex = randomBlocks(small);
        int[] largeIndex = randomBlocks(large);
        report(
                // The name in the report
                "independent reads",
                // The loop
                a -> independent(
                        a,
                        a == large ? largeIndex : smallIndex),
                small,
                large);
    }

    /**
     * The index of the first long of every 128-byte block of the array, in the order of a random cycle over the blocks.
     */
    private static int[] randomBlocks(long[] a) {
        int blocks = a.length / BLOCK_LONGS;
        int[] next = cycle(
                blocks,
                // The seed
                11);
        int[] index = new int[blocks];
        int block = 0;
        for (int i = 0; i < blocks; i++) {
            index[i] = block * BLOCK_LONGS;
            block = next[block];
        }
        return index;
    }

    private static void sums(
            long[] small,
            long[] large) {
        System.out.println("sums of all longs of an array of 64 KB and of an array of " + LARGE_IN_TITLE);
        Pass[] loops = {
                CacheProbe::sum1, CacheProbe::sumPair, CacheProbe::sumXorOutside, CacheProbe::sumXorInside,
                CacheProbe::sum2, CacheProbe::sum4, CacheProbe::sum8};
        // The loops from the second to the fifth read two longs per iteration:
        // sumPair, sumXorOutside, sumXorInside and sum2
        String[] names = {
                "1 sum", "1 sum, two longs per iteration", "1 sum, xor outside the sum", "1 sum, xor inside the sum",
                "2 sums", "4 sums", "8 sums"};
        for (int i = 0; i < loops.length; i++) {
            reportEachRead(
                    "64 KB, " + names[i],
                    loops[i],
                    small,
                    // A pass over the small array is repeated to be long enough for the clock
                    1024,
                    // Every long
                    1);
        }
        for (int i = 0; i < loops.length; i++) {
            reportEachRead(
                    LARGE_IN_ROW + ", " + names[i],
                    loops[i],
                    large,
                    // One pass over the large array is long enough
                    1,
                    // Every long
                    1);
        }
        // The same pass over the large array as the step 8 of StrideBench
        reportEachRead(
                LARGE_IN_ROW + ", 1 sum, every eighth long",
                CacheProbe::strided8,
                large,
                // One pass
                1,
                // Every eighth long
                8);
    }

    private static void parallelChains() {
        System.out.println(
                "chains of dependent reads at once over a random cycle of 128-byte blocks of " + LARGE_IN_TITLE);
        int blocks = LARGE_LONGS / BLOCK_LONGS;
        int[] next = cycle(
                blocks,
                // The seed
                13);
        long[] a = new long[LARGE_LONGS];
        int[] order = new int[blocks];
        int block = 0;
        for (int i = 0; i < blocks; i++) {
            a[block * BLOCK_LONGS] = (long) next[block] * BLOCK_LONGS;
            order[i] = block;
            block = next[block];
        }
        for (int count : ParallelChains.COUNTS) {
            // The starts are spaced as evenly as possible around the cycle
            int[] start = new int[count];
            for (int chain = 0; chain < count; chain++) {
                start[chain] = order[(int) ((long) chain * blocks / count)] * BLOCK_LONGS;
            }
            int steps = PARALLEL_READS / count;

            long total = ParallelChains.walk(
                    a,
                    start,
                    // A quarter of a pass before the timer
                    steps / 4);

            double best = Double.MAX_VALUE;
            for (int i = 0; i < PASSES; i++) {
                long begin = System.nanoTime();
                total += ParallelChains.walk(
                        a,
                        start,
                        steps);
                best = Math.min(
                        best,
                        (System.nanoTime() - begin) / 1e6);
            }

            sink = total;
            System.out.printf(
                    // The time of a pass and the time per read of any chain
                    "  %-38s %8.3f ms   %6.2f ns per read%n",
                    count + " chains",
                    best,
                    best * 1e6 / ((double) steps * count));
        }
    }

    // ---- The loops ----

    private static long strided8(long[] a) {
        long s = 0;
        for (int i = 0; i < a.length; i += 8) {
            s += a[i];
        }
        return s;
    }

    private static long strided16(long[] a) {
        long s = 0;
        for (int i = 0; i < a.length; i += 16) {
            s += a[i];
        }
        return s;
    }

    /**
     * Reads one long per 128-byte block.
     */
    private static long single(long[] a) {
        long s = 0;
        for (int i = 0; i < a.length - 2 * BLOCK_LONGS; i += BLOCK_LONGS) {
            s += a[i];
        }
        return s;
    }

    /**
     * Reads one long per 128-byte block and one long of another small array.
     */
    private static long unrelated(
            long[] a,
            long[] other) {
        long s = 0;
        for (int i = 0, k = 0; i < a.length - 2 * BLOCK_LONGS; i += BLOCK_LONGS, k++) {
            s += a[i] + other[k & (other.length - 1)];
        }
        return s;
    }

    /**
     * Reads one long per 128-byte block and two longs of another small array.
     */
    private static long unrelatedTwice(
            long[] a,
            long[] other) {
        long s = 0;
        int half = other.length / 2;
        for (int i = 0, k = 0; i < a.length - 2 * BLOCK_LONGS; i += BLOCK_LONGS, k++) {
            s += a[i] + other[k & (other.length - 1)] + other[(k + half) & (other.length - 1)];
        }
        return s;
    }

    /**
     * Reads one long per 128-byte block and does some arithmetic with the sum and the index.
     */
    private static long arithmetic(long[] a) {
        long s = 0;
        for (int i = 0; i < a.length - 2 * BLOCK_LONGS; i += BLOCK_LONGS) {
            s += a[i] + ((s ^ i) * 31);
        }
        return s;
    }

    /**
     * Reads one long per 128-byte block and, in every iteration, one more long {@code delta} longs further.
     */
    private static long pair(
            long[] a,
            int delta) {
        long s = 0;
        for (int i = 0; i < a.length - 2 * BLOCK_LONGS; i += BLOCK_LONGS) {
            s += a[i] + a[i + delta];
        }
        return s;
    }

    /**
     * Reads one long per 128-byte block from the index {@code start} and, in every iteration, one more long
     * {@code delta} longs further. The distance may be negative if the start leaves room for it.
     */
    private static long shifted(
            long[] a,
            int start,
            int delta) {
        long s = 0;
        int limit = a.length - BLOCK_LONGS - Math.max(
                // A read behind the index needs no room at the end
                0,
                delta);
        for (int i = start; i < limit; i += BLOCK_LONGS) {
            s += a[i] + a[i + delta];
        }
        return s;
    }

    /**
     * Reads one long per 128-byte block and, every {@code period} blocks, one more long {@code delta} longs further.
     * The period is a power of two.
     */
    @VisibleForTesting
    static long extra(
            long[] a,
            int period,
            int delta) {
        long s = 0;
        int mask = period - 1;
        int limit = a.length - delta - BLOCK_LONGS;
        for (int i = BLOCK_LONGS, k = 1; i < limit; i += BLOCK_LONGS, k++) {
            s += a[i];
            if ((k & mask) == 0) {
                s += a[i + delta];
            }
        }
        return s;
    }

    /**
     * Reads one long at each index from {@code index}, one per 128-byte block of the array.
     */
    private static long independent(
            long[] a,
            int[] index) {
        long s = 0;
        int blocks = a.length / BLOCK_LONGS;
        for (int i = 0; i < blocks; i++) {
            s += a[index[i]];
        }
        return s;
    }

    /**
     * Reads one long per 128-byte block and, in the first {@code burst} blocks, one more long 64 bytes further.
     */
    private static long burst(
            long[] a,
            int burst) {
        long s = 0;
        int limit = a.length - NEIGHBOUR - BLOCK_LONGS;
        for (int i = BLOCK_LONGS, k = 0; i < limit; i += BLOCK_LONGS, k++) {
            s += a[i];
            if (k < burst) {
                s += a[i + NEIGHBOUR];
            }
        }
        return s;
    }

    /**
     * Reads one long per 128-byte block and, every {@code period} blocks, the long 64 bytes further, as {@link #extra}
     * does. Besides that, every 1024 blocks it reads {@code count} longs at the indexes from {@code spots}, which
     * continue from where the previous read stopped. The period is a power of two.
     */
    private static long foreign(
            long[] a,
            int period,
            int count,
            int[] spots) {
        long s = 0;
        int mask = period - 1;
        int next = 0;
        int limit = a.length - NEIGHBOUR - BLOCK_LONGS;
        for (int i = BLOCK_LONGS, k = 1; i < limit; i += BLOCK_LONGS, k++) {
            s += a[i];
            if ((k & mask) == 0) {
                s += a[i + NEIGHBOUR];
            }
            if ((k & 1023) == 0) {
                for (int f = 0; f < count; f++) {
                    s += a[spots[next++ & (spots.length - 1)]];
                }
            }
        }
        return s;
    }

    /**
     * Reads one long per 128-byte block and, every 64 blocks, the long that is 64 bytes further in another array.
     */
    private static long fromOther(
            long[] a,
            long[] other) {
        long s = 0;
        int limit = a.length - BLOCK_LONGS - NEIGHBOUR;
        for (int i = BLOCK_LONGS, k = 1; i < limit; i += BLOCK_LONGS, k++) {
            s += a[i];
            if ((k & (EVERY_64 - 1)) == 0) {
                s += other[i + NEIGHBOUR];
            }
        }
        return s;
    }

    /**
     * Follows a chain that steps by 128 bytes and, every {@code period} hops, reads one more long {@code delta} longs
     * from the element that the hop reached. The extra read does not take part in the address of the next hop.
     */
    private static long follow(
            long[] chain,
            int period,
            int delta) {
        int i = 0;
        long hops = 1;
        long s = 0;
        int mask = period - 1;
        while (i < chain.length - 4 * BLOCK_LONGS) {
            i = (int) chain[i];
            if ((hops & mask) == 0) {
                s += chain[i + delta];
            }
            hops++;
        }
        return hops + (s & 1);
    }

    /**
     * Follows a chain in which every element holds the index of the next one, so a read waits for the previous one.
     * The chain is a cycle that starts at index zero. The loop goes around it {@code cycles} times.
     */
    private static long chase(
            long[] chain,
            int cycles) {
        long reads = 0;
        for (int cycle = 0; cycle < cycles; cycle++) {
            int i = 0;
            do {
                i = (int) chain[i];
                reads++;
            } while (i != 0);
        }
        return reads;
    }

    // ---- The measurement ----

    private static long[] fill(
            int longs,
            long seed) {
        long[] a = new long[longs];
        SplittableRandom random = new SplittableRandom(seed);
        for (int i = 0; i < longs; i++) {
            a[i] = random.nextLong();
        }
        return a;
    }

    /**
     * One sum of all longs, one long per iteration.
     */
    private static long sum1(long[] a) {
        long s = 0;
        for (int i = 0; i < a.length; i++) {
            s += a[i];
        }
        return s;
    }

    /**
     * One sum of all longs, two longs per iteration. The length of the array is a multiple of 2.
     */
    private static long sumPair(long[] a) {
        long s = 0;
        for (int i = 0; i < a.length; i += 2) {
            s += a[i];
            s += a[i + 1];
        }
        return s;
    }

    /**
     * One sum of all longs, two longs per iteration.
     * Every long is XORed with the mask before the addition, so one addition stands between two values of the sum.
     * The length of the array is a multiple of 2.
     */
    private static long sumXorOutside(long[] a) {
        long m = mask;
        long s = 0;
        for (int i = 0; i < a.length; i += 2) {
            s += a[i] ^ m;
            s += a[i + 1] ^ m;
        }
        return s;
    }

    /**
     * One sum of all longs, two longs per iteration.
     * The sum is XORed with the mask after every addition,
     * so an addition and an XOR stand between two values of the sum. The length of the array is a multiple of 2.
     */
    private static long sumXorInside(long[] a) {
        long m = mask;
        long s = 0;
        for (int i = 0; i < a.length; i += 2) {
            s = (s + a[i]) ^ m;
            s = (s + a[i + 1]) ^ m;
        }
        return s;
    }

    /**
     * Two independent sums, two longs per iteration. The length of the array is a multiple of 2.
     */
    private static long sum2(long[] a) {
        long s0 = 0;
        long s1 = 0;
        for (int i = 0; i < a.length; i += 2) {
            s0 += a[i];
            s1 += a[i + 1];
        }
        return s0 + s1;
    }

    /**
     * Four independent sums, four longs per iteration. The length of the array is a multiple of 4.
     */
    private static long sum4(long[] a) {
        long s0 = 0;
        long s1 = 0;
        long s2 = 0;
        long s3 = 0;
        for (int i = 0; i < a.length; i += 4) {
            s0 += a[i];
            s1 += a[i + 1];
            s2 += a[i + 2];
            s3 += a[i + 3];
        }
        return s0 + s1 + s2 + s3;
    }

    /**
     * Eight independent sums, eight longs per iteration. The length of the array is a multiple of 8.
     */
    private static long sum8(long[] a) {
        long s0 = 0;
        long s1 = 0;
        long s2 = 0;
        long s3 = 0;
        long s4 = 0;
        long s5 = 0;
        long s6 = 0;
        long s7 = 0;
        for (int i = 0; i < a.length; i += 8) {
            s0 += a[i];
            s1 += a[i + 1];
            s2 += a[i + 2];
            s3 += a[i + 3];
            s4 += a[i + 4];
            s5 += a[i + 5];
            s6 += a[i + 6];
            s7 += a[i + 7];
        }
        return s0 + s1 + s2 + s3 + s4 + s5 + s6 + s7;
    }

    /**
     * A chain that steps by one 128-byte block:
     * the first long of every whole block, at an index {@code i}, holds {@code i + BLOCK_LONGS}.
     */
    private static long[] chain(int longs) {
        long[] chain = new long[longs];
        for (int i = 0; i + BLOCK_LONGS <= longs; i += BLOCK_LONGS) {
            chain[i] = (long) i + BLOCK_LONGS;
        }
        return chain;
    }

    /**
     * A random cycle through all the blocks: {@code next[b]} is the block after {@code b}.
     */
    private static int[] cycle(
            int blocks,
            long seed) {
        int[] order = new int[blocks];
        for (int i = 0; i < blocks; i++) {
            order[i] = i;
        }
        SplittableRandom random = new SplittableRandom(seed);
        for (int i = blocks - 1; i > 0; i--) {
            int j = random.nextInt(i);
            int swap = order[i];
            order[i] = order[j];
            order[j] = swap;
        }
        int[] next = new int[blocks];
        for (int k = 0; k < blocks; k++) {
            next[order[k]] = order[(k + 1) % blocks];
        }
        return next;
    }

    /**
     * A chain that makes two hops per block: from the start of the block to the long at {@code offset} inside it
     * and from there to the start of the block {@code next[block]}.
     */
    private static long[] twoReads(
            int[] next,
            int offset) {
        long[] chain = new long[next.length * BLOCK_LONGS];
        for (int block = 0; block < next.length; block++) {
            chain[block * BLOCK_LONGS] = (long) block * BLOCK_LONGS + offset;
            chain[block * BLOCK_LONGS + offset] = (long) next[block] * BLOCK_LONGS;
        }
        return chain;
    }

    private static void reportReads(
            String name,
            long[] chain,
            int reads) {
        // A pass goes around the cycle enough times to make about 30 million reads
        int cycles = Math.max(
                // At least one cycle
                1,
                30_000_000 / reads);

        long total = chase(
                chain,
                WARMUP_CYCLES);

        double best = Double.MAX_VALUE;
        for (int i = 0; i < PASSES; i++) {
            long start = System.nanoTime();
            total += chase(
                    chain,
                    cycles);
            best = Math.min(
                    best,
                    (System.nanoTime() - start) / 1e6);
        }

        sink = total;
        System.out.printf(
                "  %-38s %8.3f ms   %6.2f ns per read%n",
                name,
                best,
                best * 1e6 / ((double) reads * cycles));
    }

    /**
     * Runs a loop twice on the large array outside of the timer.
     * A pass over the small array has 510 iterations.
     * In the loop {@code burst} such a pass ends inside the burst of 1024 iterations.
     * In the loop {@code foreign} it ends before the first reads at the indexes from {@code spots},
     * which the loop makes every 1024 iterations.
     * So only a pass over the large array runs the iterations after the burst and those reads.
     */
    private static void warmUpOn(
            Pass pass,
            long[] large) {
        sink = pass.run(large) + pass.run(large);
    }

    /**
     * Runs series of {@code repeats} passes of a loop that reads every {@code step}-th long of one array.
     * Prints the time of the fastest series and the average time of one read in that series.
     */
    private static void reportEachRead(
            String name,
            Pass pass,
            long[] a,
            int repeats,
            int step) {
        long total = 0;
        // About 100 million reads before the timer on the small array
        int warmUp = Math.max(
                // At least three passes
                3,
                (int) (100_000_000L / a.length));
        for (int i = 0; i < warmUp; i++) {
            total += pass.run(a);
        }

        double best = Double.MAX_VALUE;
        for (int i = 0; i < PASSES; i++) {
            long start = System.nanoTime();
            for (int r = 0; r < repeats; r++) {
                total += pass.run(a);
            }
            best = Math.min(
                    best,
                    (System.nanoTime() - start) / 1e6);
        }

        sink = total;
        System.out.printf(
                "  %-42s %8.3f ms   %6.3f ns per read%n",
                name,
                best,
                best * 1e6 / ((double) a.length / step * repeats));
    }

    private static void report(
            String name,
            Pass pass,
            long[] small,
            long[] large) {
        long total = 0;
        for (int i = 0; i < WARMUP_CALLS; i++) {
            total += pass.run(small);
        }

        double best = Double.MAX_VALUE;
        for (int i = 0; i < PASSES; i++) {
            long start = System.nanoTime();
            total += pass.run(large);
            best = Math.min(
                    best,
                    (System.nanoTime() - start) / 1e6);
        }

        sink = total;
        System.out.printf(
                "  %-38s %8.3f ms   %6.2f ns per block%n",
                name,
                best,
                best * 1e6 / (large.length / (double) BLOCK_LONGS));
    }
}
