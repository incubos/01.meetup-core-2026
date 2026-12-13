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
import java.util.concurrent.TimeUnit;

/**
 * Compiler, "what C2 treats as a constant": five variants with the weight 0.
 *
 * <p>The loop has the same shape in every method. Four variants read the weight from four different places.
 * staticFinalDouble reads a static final like staticFinalLong and changes the type of the arithmetic.
 *
 * <p>Expectation: staticFinalLong and recordInStaticFinal take under a nanosecond because the loop disappears.
 * The other three variants walk the whole array.
 *
 * <p>Run with {@code java -jar build/libs/benchmarks.jar TrustBench}.
 */
@BenchmarkMode(Mode.AverageTime)
@OutputTimeUnit(TimeUnit.NANOSECONDS)
@Warmup(iterations = 5, time = 1)
@Measurement(iterations = 5, time = 1)
@Fork(value = 2, jvmArgsAppend = {"-Xms1g", "-Xmx1g", "-Dfeature.weight=0"})
@State(Scope.Benchmark)
public class TrustBench {

    /**
     * Settings stored in a record.
     */
    record RecordConfig(long weight) {
    }

    /**
     * The same settings stored in a plain class with a final field.
     */
    static final class ClassConfig {

        final long weight;

        ClassConfig(long weight) {
            this.weight = weight;
        }
    }

    static final RecordConfig RECORD = new RecordConfig(StaticFlags.WEIGHT);
    static final ClassConfig OBJECT = new ClassConfig(StaticFlags.WEIGHT);
    static final double DOUBLE_WEIGHT = StaticFlags.WEIGHT;

    @Param({"1000000"})
    public int size;

    private long[] data;

    /**
     * A plain field, like in a Spring bean.
     */
    private long fieldWeight;

    @Setup
    public void setup() {
        if (StaticFlags.WEIGHT != 0) {
            throw new IllegalStateException(
                    "The weight is " + StaticFlags.WEIGHT + ", expected 0: run with -Dfeature.weight=0");
        }
        data = new SplittableRandom(42).longs(size).toArray();
        fieldWeight = StaticFlags.WEIGHT;
    }

    @Benchmark
    public long staticFinalLong() {
        long s = 0;
        for (long v : data) {
            s += Scoring.mix(v) * StaticFlags.WEIGHT;
        }
        return s;
    }

    @Benchmark
    public long recordInStaticFinal() {
        long s = 0;
        for (long v : data) {
            s += Scoring.mix(v) * RECORD.weight();
        }
        return s;
    }

    @Benchmark
    public long finalFieldOfObject() {
        long s = 0;
        for (long v : data) {
            s += Scoring.mix(v) * OBJECT.weight;
        }
        return s;
    }

    @Benchmark
    public long plainField() {
        long s = 0;
        for (long v : data) {
            s += Scoring.mix(v) * fieldWeight;
        }
        return s;
    }

    @Benchmark
    public double staticFinalDouble() {
        double s = 0;
        for (long v : data) {
            s += Scoring.mix(v) * DOUBLE_WEIGHT;
        }
        return s;
    }
}
