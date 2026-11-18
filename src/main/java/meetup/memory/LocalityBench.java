package meetup.memory;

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

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.concurrent.TimeUnit;

/**
 * Act 2, part 2: the same trick (sorting) applied to ArrayList<Long> has the opposite effect.
 *
 * <p>The order parameter:
 * <ul>
 *   <li>ALLOCATION is the list in insertion order. The Long objects lie in memory one after another.
 *   <li>SORTED has the references permuted by value while the objects stay in place.
 *       The traversal jumps around the heap.
 *   <li>SORTED_THEN_YOUNG_GC is the sorted list after one young collection. The copying collector lays
 *       the objects out in array order, and locality comes back.
 * </ul>
 *
 * <p>The benchmarks:
 * <ul>
 *   <li>sum is a plain traversal, so only locality matters.
 *   <li>sumIfLarge is a traversal with a condition under the default C2 flags.
 *   <li>sumIfLargeBranchy is the same with cmov forbidden. Sorting helps the branch predictor and hurts
 *       locality at the same time. The question for the audience is which one wins.
 *   <li>primitiveSum is the same amount of data in a long[]: the baseline without boxing.
 * </ul>
 *
 * <p>JVM flags:
 * <ul>
 *   <li>Serial GC: a young collection copies objects in the order it traverses the references.
 *       With a 2 GB young generation a G1 young collection restores locality as well.
 *       Parallel GC with several collector threads restores it only partly, with one thread completely.
 *   <li>A large young generation: no collection happens during setup and measurement (check with -Xlog:gc).
 * </ul>
 *
 * <p>Run: java -jar build/libs/benchmarks.jar LocalityBench
 *
 * <p>Cache miss counters (Linux): ... LocalityBench.sum -p size=10000000 -prof perfnorm
 */
@BenchmarkMode(Mode.AverageTime)
@OutputTimeUnit(TimeUnit.MICROSECONDS)
@Warmup(iterations = 5, time = 2)
@Measurement(iterations = 5, time = 2)
@Fork(value = 2, jvmArgsAppend = {
        "-XX:+UseSerialGC", "-Xms3g", "-Xmx3g", "-Xmn2g", "-XX:SurvivorRatio=2", "-XX:+AlwaysPreTouch"})
@State(Scope.Benchmark)
public class LocalityBench {

    public enum Order { ALLOCATION, SORTED, SORTED_THEN_YOUNG_GC }

    /**
     * 10 thousand elements fit into the cache, where the effect is much smaller.
     * 10 million elements are far larger than the last-level cache.
     */
    @Param({"10000", "10000000"})
    public int size;

    /**
     * No values are listed, so JMH runs every enum constant.
     */
    @Param
    public Order order;

    private ArrayList<Long> list;
    private long[] primitives;

    @Setup(Level.Trial)
    public void setup() {
        long[] values = Data.randomValues(size);
        list = new ArrayList<>(size);
        for (long v : values) {
            list.add(v); // Long.valueOf places the objects in the TLAB one after another in insertion order
        }
        primitives = values.clone();
        if (order != Order.ALLOCATION) {
            Collections.sort(list); // Only the references are permuted. The objects do not move.
            Arrays.sort(primitives);
        }
        if (order == Order.SORTED_THEN_YOUNG_GC) {
            GcUtil.forceYoungGc();
        }
    }

    @Benchmark
    public long sum() {
        ArrayList<Long> l = list;
        long s = 0;
        for (int i = 0, n = l.size(); i < n; i++) {
            s += l.get(i);
        }
        return s;
    }

    @Benchmark
    public long sumIfLarge() {
        ArrayList<Long> l = list;
        long s = 0;
        for (int i = 0, n = l.size(); i < n; i++) {
            long v = l.get(i);
            if (v >= Data.THRESHOLD) {
                s += v;
            }
        }
        return s;
    }

    /**
     * The same with cmov forbidden. The branch stays a branch, and sorting helps the predictor.
     * This is where it shows which is stronger: branch prediction or locality.
     */
    @Benchmark
    @Fork(value = 2, jvmArgsAppend = {
            "-XX:+UseSerialGC", "-Xms3g", "-Xmx3g", "-Xmn2g", "-XX:SurvivorRatio=2", "-XX:+AlwaysPreTouch",
            "-XX:ConditionalMoveLimit=0"})
    public long sumIfLargeBranchy() {
        return sumIfLarge();
    }

    @Benchmark
    public long primitiveSum() {
        long s = 0;
        for (long v : primitives) {
            s += v;
        }
        return s;
    }
}
