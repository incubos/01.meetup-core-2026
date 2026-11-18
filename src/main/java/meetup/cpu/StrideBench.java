package meetup.cpu;

import org.openjdk.jmh.annotations.Benchmark;
import org.openjdk.jmh.annotations.BenchmarkMode;
import org.openjdk.jmh.annotations.Fork;
import org.openjdk.jmh.annotations.Measurement;
import org.openjdk.jmh.annotations.Mode;
import org.openjdk.jmh.annotations.OutputTimeUnit;
import org.openjdk.jmh.annotations.Param;
import org.openjdk.jmh.annotations.Scope;
import org.openjdk.jmh.annotations.Setup;
import org.openjdk.jmh.annotations.State;
import org.openjdk.jmh.annotations.Warmup;

import java.util.SplittableRandom;
import java.util.concurrent.TimeUnit;

/**
 * Act 3: reading every 8th element is 8 times less work but not 8 times faster.
 *
 * <p>A cache line on x86 is 64 bytes, which is 8 longs. Steps 1 to 8 read the same cache lines,
 * so on a large array step 8 is far less than 8 times faster than step 1.
 * On a small array that fits into the cache the time follows the number of elements read.
 * On Apple Silicon sysctl hw.cachelinesize reports 128 bytes. The measurement shows where the plateau of
 * steps ends.
 *
 * <p>The step is a literal in every method and not a @Param, so every loop has a compile-time constant step.
 *
 * <p>Run with {@code java -jar build/libs/benchmarks.jar StrideBench}.
 *
 * <p>Total throughput of several threads: add {@code -t 4 -bm thrpt}.
 * In the average time mode of this class the score is the mean of the times of the threads.
 */
@BenchmarkMode(Mode.AverageTime)
@OutputTimeUnit(TimeUnit.MICROSECONDS)
@Warmup(iterations = 5, time = 1)
@Measurement(iterations = 5, time = 1)
@Fork(value = 2, jvmArgsAppend = {"-Xms2g", "-Xmx2g", "-XX:+AlwaysPreTouch"})
@State(Scope.Benchmark)
public class StrideBench {

    /**
     * 32 KB fits into L1, 2 MB into L2, and 512 MB is far larger than any last-level cache.
     */
    @Param({"4096", "262144", "67108864"})
    public int size;

    private long[] data;

    @Setup
    public void setup() {
        data = new SplittableRandom(42).longs(size).toArray();
    }

    @Benchmark
    public long stride1() {
        long[] a = data;
        long s = 0;
        for (int i = 0; i < a.length; i += 1) {
            s += a[i];
        }
        return s;
    }

    /**
     * Step 1 with automatic vectorization switched off.
     * The same time as in stride1 means that switching vectorization off changes nothing measurable.
     */
    @Benchmark
    @Fork(value = 2, jvmArgsAppend = {"-Xms2g", "-Xmx2g", "-XX:+AlwaysPreTouch", "-XX:-UseSuperWord"})
    public long stride1NoSimd() {
        long[] a = data;
        long s = 0;
        for (int i = 0; i < a.length; i += 1) {
            s += a[i];
        }
        return s;
    }

    @Benchmark
    public long stride2() {
        long[] a = data;
        long s = 0;
        for (int i = 0; i < a.length; i += 2) {
            s += a[i];
        }
        return s;
    }

    @Benchmark
    public long stride4() {
        long[] a = data;
        long s = 0;
        for (int i = 0; i < a.length; i += 4) {
            s += a[i];
        }
        return s;
    }

    @Benchmark
    public long stride8() {
        long[] a = data;
        long s = 0;
        for (int i = 0; i < a.length; i += 8) {
            s += a[i];
        }
        return s;
    }

    @Benchmark
    public long stride16() {
        long[] a = data;
        long s = 0;
        for (int i = 0; i < a.length; i += 16) {
            s += a[i];
        }
        return s;
    }

    @Benchmark
    public long stride32() {
        long[] a = data;
        long s = 0;
        for (int i = 0; i < a.length; i += 32) {
            s += a[i];
        }
        return s;
    }

    @Benchmark
    public long stride64() {
        long[] a = data;
        long s = 0;
        for (int i = 0; i < a.length; i += 64) {
            s += a[i];
        }
        return s;
    }
}
