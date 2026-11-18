package meetup.jit;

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
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

/**
 * Act 1, "where this is in your code": the same disabled flag stored in five places.
 *
 * <p>Expectation with the flag disabled:
 * <ul>
 *   <li>staticFinalFlag and plainField take under a nanosecond per call at any size because the loop
 *       disappears. The JIT reads a plain boolean field once before the loop because nothing in the loop
 *       changes it.
 *   <li>volatileField keeps the loop and re-reads the field on every step.
 *   <li>mapLookup keeps the loop and looks the flag up in a ConcurrentHashMap on every step.
 *   <li>numericField keeps the weight 0 in a plain field and does all the work.
 * </ul>
 *
 * <p>Run with {@code java -jar build/libs/benchmarks.jar FlagsBench}.
 */
@BenchmarkMode(Mode.AverageTime)
@OutputTimeUnit(TimeUnit.NANOSECONDS)
@Warmup(iterations = 5, time = 1)
@Measurement(iterations = 5, time = 1)
@Fork(value = 2, jvmArgsAppend = {"-Xms1g", "-Xmx1g"})
@State(Scope.Benchmark)
public class FlagsBench {

    /**
     * The flag is read once when the class is initialized. It is off by default.
     */
    static final boolean FEATURE_ON = Boolean.getBoolean("feature.on");

    static final ConcurrentHashMap<String, Boolean> FLAGS = new ConcurrentHashMap<>();

    @Param({"1000", "1000000"})
    public int size;

    private long[] data;
    private boolean plainFlag;            // Like a Spring bean field
    private volatile boolean volatileFlag; // Like a flag updated by another thread
    private long weight;                  // A numeric setting stored in a field

    @Setup
    public void setup() {
        data = new SplittableRandom(42).longs(size).toArray();
        FLAGS.put(
                // The key that mapLookup reads
                "feature.on",
                // The flag is off
                false);
    }

    @Benchmark
    public long staticFinalFlag() {
        long s = 0;
        for (long v : data) {
            if (FEATURE_ON) s += Scoring.mix(v);
        }
        return s;
    }

    @Benchmark
    public long plainField() {
        long s = 0;
        for (long v : data) {
            if (plainFlag) s += Scoring.mix(v);
        }
        return s;
    }

    @Benchmark
    public long volatileField() {
        long s = 0;
        for (long v : data) {
            if (volatileFlag) s += Scoring.mix(v);
        }
        return s;
    }

    @Benchmark
    public long mapLookup() {
        long s = 0;
        for (long v : data) {
            if (FLAGS.get("feature.on")) s += Scoring.mix(v);
        }
        return s;
    }

    @Benchmark
    public long numericField() {
        long s = 0;
        for (long v : data) {
            s += Scoring.mix(v) * weight;
        }
        return s;
    }
}
