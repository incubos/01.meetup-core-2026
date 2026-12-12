package meetup.cpu;

import jdk.incubator.vector.LongVector;
import jdk.incubator.vector.VectorOperators;
import jdk.incubator.vector.VectorSpecies;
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
 * Processor: a pass over an array that adds all its longs into one sum or into several independent sums.
 *
 * <p>A loop with a scalar sum adds one long of the array per addition.
 * A vector sum is a vector of two longs, so one addition adds two longs of the array to it.
 *
 * <p>The vector loops use the Vector API.
 * It is an incubator module, so the forks start with {@code --add-modules=jdk.incubator.vector}.
 *
 * <p>Run with {@code java -jar build/libs/benchmarks.jar VectorSumBench}.
 */
@BenchmarkMode(Mode.AverageTime)
@OutputTimeUnit(TimeUnit.MICROSECONDS)
@Warmup(iterations = 5, time = 1)
@Measurement(iterations = 5, time = 1)
@Fork(value = 2, jvmArgsAppend = {"--add-modules=jdk.incubator.vector", "-Xms2g", "-Xmx2g", "-XX:+AlwaysPreTouch"})
@State(Scope.Benchmark)
public class VectorSumBench {

    private static final VectorSpecies<Long> PAIR = LongVector.SPECIES_128;

    /**
     * The sizes of {@link StrideBench}: 4000 longs fit into L1, and 100 million longs take 800 MB.
     * A size must be a multiple of 8, the largest number of longs that a loop reads per iteration.
     */
    @Param({"4000", "100000000"})
    public int size;

    private long[] data;

    @Setup
    public void setup() {
        if (size % 8 != 0) {
            throw new IllegalArgumentException("The size must be a multiple of 8, got " + size);
        }

        data = new SplittableRandom(42).longs(size).toArray();
    }

    @Benchmark
    public long oneSum() {
        long[] a = data;
        long s = 0;
        for (int i = 0; i < a.length; i += 1) {
            s += a[i];
        }
        return s;
    }

    @Benchmark
    public long twoSums() {
        long[] a = data;
        long s0 = 0;
        long s1 = 0;
        for (int i = 0; i < a.length; i += 2) {
            s0 += a[i];
            s1 += a[i + 1];
        }
        return s0 + s1;
    }

    @Benchmark
    public long oneVectorSum() {
        long[] a = data;
        LongVector s = LongVector.zero(PAIR);
        for (int i = 0; i < a.length; i += 2) {
            s =
                    s.add(LongVector.fromArray(
                            PAIR,
                            a,
                            i));
        }
        return s.reduceLanes(VectorOperators.ADD);
    }

    @Benchmark
    public long twoVectorSums() {
        long[] a = data;
        LongVector s0 = LongVector.zero(PAIR);
        LongVector s1 = LongVector.zero(PAIR);
        for (int i = 0; i < a.length; i += 4) {
            s0 =
                    s0.add(LongVector.fromArray(
                            PAIR,
                            a,
                            i));
            s1 =
                    s1.add(LongVector.fromArray(
                            PAIR,
                            a,
                            i + 2));
        }
        return s0.add(s1).reduceLanes(VectorOperators.ADD);
    }

    @Benchmark
    public long fourVectorSums() {
        long[] a = data;
        LongVector s0 = LongVector.zero(PAIR);
        LongVector s1 = LongVector.zero(PAIR);
        LongVector s2 = LongVector.zero(PAIR);
        LongVector s3 = LongVector.zero(PAIR);
        for (int i = 0; i < a.length; i += 8) {
            s0 =
                    s0.add(LongVector.fromArray(
                            PAIR,
                            a,
                            i));
            s1 =
                    s1.add(LongVector.fromArray(
                            PAIR,
                            a,
                            i + 2));
            s2 =
                    s2.add(LongVector.fromArray(
                            PAIR,
                            a,
                            i + 4));
            s3 =
                    s3.add(LongVector.fromArray(
                            PAIR,
                            a,
                            i + 6));
        }
        return s0.add(s1).add(s2.add(s3)).reduceLanes(VectorOperators.ADD);
    }
}
