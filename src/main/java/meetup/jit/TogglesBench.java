package meetup.jit;

import org.openjdk.jmh.annotations.Benchmark;
import org.openjdk.jmh.annotations.BenchmarkMode;
import org.openjdk.jmh.annotations.Fork;
import org.openjdk.jmh.annotations.Level;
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
 * Compiler: the same numeric feature stored in three ways.
 *
 * <p>Expectation: with weight=0 staticFinal and mutableCallSite take under a nanosecond at any size
 * because the loop is removed, while beanField grows linearly with size.
 * With weight=3 all three variants walk the whole array.
 *
 * <p>Run with {@code java -jar build/libs/benchmarks.jar TogglesBench}.
 *
 * <p>IMPORTANT: run it only with forks (not -f 0) because a static final is initialized once per JVM.
 */
@BenchmarkMode(Mode.AverageTime)
@OutputTimeUnit(TimeUnit.NANOSECONDS)
@Warmup(iterations = 5, time = 1)
@Measurement(iterations = 5, time = 1)
@Fork(value = 2, jvmArgsAppend = {"-Xms1g", "-Xmx1g"})
@State(Scope.Benchmark)
public class TogglesBench {

    /**
     * The value of the numeric feature: 0 means off, 3 means on.
     */
    @Param({"0", "3"})
    public long weight;

    @Param({"1000", "100000", "10000000"})
    public int size;

    private long[] data;

    /**
     * A plain field, like in a Spring bean. It is not a constant for the JIT.
     */
    private long beanWeight;

    @Setup(Level.Trial)
    public void setup() {
        // Every parameter combination runs in its own JVM fork.
        // So StaticFlags is initialized exactly once, after the property is set.
        System.setProperty(
                StaticFlags.PROPERTY,
                Long.toString(weight));
        if (StaticFlags.WEIGHT != weight) {
            throw new IllegalStateException(
                    "StaticFlags holds the weight " + StaticFlags.WEIGHT + ", expected " + weight
                            + ": do not run with -f 0");
        }
        DynamicFlags.setWeight(weight);
        beanWeight = weight;
        data = new SplittableRandom(42).longs(size).toArray();
    }

    @Benchmark
    public long beanField() {
        return Scoring.score(
                data,
                beanWeight);
    }

    @Benchmark
    public long staticFinal() {
        return Scoring.scoreStatic(data);
    }

    @Benchmark
    public long mutableCallSite() throws Throwable {
        return Scoring.scoreDynamic(data);
    }
}
