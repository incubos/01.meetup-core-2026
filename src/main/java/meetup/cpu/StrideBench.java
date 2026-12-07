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
 * Memory: step 8 reads 8 times fewer elements than step 1, and the gain in time depends on the size of the array.
 *
 * <p>A cache line on common x86-64 is 64 bytes, which is 8 longs,
 * so steps 1 to 8 read almost the same cache lines there.
 * Step 8 can miss the last line when the elements do not start at a line boundary.
 *
 * <p>The benchmark measures full passes at several steps and array sizes. The measured Mac has 128-byte L2 lines.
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
     * 4000 longs take 32 000 bytes and fit into L1.
     * 100 million longs take 800 MB, far more than the L2 caches of the measured machine.
     */
    @Param({"4000", "100000000"})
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
