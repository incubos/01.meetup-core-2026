package meetup.memory;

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

import java.util.Arrays;
import java.util.concurrent.TimeUnit;

/**
 * Processor: sorting speeds up a loop whose branch tests {@code v >= Data.THRESHOLD},
 * because after the sort the outcome of this condition changes only once in a pass.
 *
 * <p>sumIfLarge is left to C2. C2 may compile the condition to a branch or to cmov.
 * With cmov sorting does not speed the loop up.
 *
 * <p>sumIfLargeBranchy is the same code with ConditionalMoveLimit=0, so C2 does not replace the if with cmov.
 *
 * <p>sumIfLargeMixed adds halfMix(v) instead of v when the value reaches the threshold. It runs with the default flags.
 *
 * <p>Run with {@code java -jar build/libs/benchmarks.jar BranchBench}.
 */
@BenchmarkMode(Mode.AverageTime)
@OutputTimeUnit(TimeUnit.MICROSECONDS)
@Warmup(iterations = 5, time = 1)
@Measurement(iterations = 5, time = 1)
@Fork(value = 2, jvmArgsAppend = {"-Xms1g", "-Xmx1g"})
@State(Scope.Benchmark)
public class BranchBench {

    @Param({"1000000"})
    public int size;

    @Param({"false", "true"})
    public boolean sorted;

    private long[] data;

    @Setup
    public void setup() {
        data = Data.randomValues(size);
        if (sorted) {
            Arrays.sort(data);
        }
    }

    @Benchmark
    public long sumIfLarge() {
        return sumIfLarge(data);
    }

    @Benchmark
    @Fork(value = 2, jvmArgsAppend = {"-Xms1g", "-Xmx1g", "-XX:ConditionalMoveLimit=0"})
    public long sumIfLargeBranchy() {
        return sumIfLarge(data);
    }

    @Benchmark
    public long sumIfLargeMixed() {
        return sumIfLargeMixed(data);
    }

    static long sumIfLarge(long[] a) {
        long s = 0;
        for (long v : a) {
            if (v >= Data.THRESHOLD) {
                s += v;
            }
        }
        return s;
    }

    static long sumIfLargeMixed(long[] a) {
        long s = 0;
        for (long v : a) {
            if (v >= Data.THRESHOLD) {
                s += halfMix(v);
            }
        }
        return s;
    }

    /**
     * A shortened MurmurHash3 64-bit finalizer: one multiplication and two shifts.
     */
    private static long halfMix(long v) {
        v ^= v >>> 33;
        v *= 0xff51afd7ed558ccdL;
        return v ^ (v >>> 33);
    }
}
