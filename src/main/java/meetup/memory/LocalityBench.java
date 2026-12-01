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
 * Memory: sorting an {@code ArrayList<Long>} makes the plain sum of its elements slower.
 *
 * <p>The order parameter:
 * <ul>
 *   <li>ALLOCATION is the list in insertion order. The Long objects lie in memory mostly one after another.
 *   <li>SORTED has the references permuted by value while the objects stay in place.
 *       The traversal jumps around the heap.
 *   <li>SORTED_THEN_YOUNG_GC is the sorted list after a young collection.
 *       In the recorded GcLayout run with the same flags, adjacent list elements then refer to adjacent objects.
 * </ul>
 *
 * <p>The benchmarks:
 * <ul>
 *   <li>sum is a plain traversal without a condition.
 *   <li>sumIfLarge is a traversal with a condition under the default C2 flags.
 *   <li>sumIfLargeBranchy is the same with ConditionalMoveLimit=0, so C2 does not replace the if with cmov.
 *       In the order SORTED the outcome of the condition changes once in a pass, but the objects are scattered.
 *       The question for the audience is which of the two matters more.
 *   <li>primitiveSum sums as many values as sum does and reads them from a long[]: the baseline without boxing.
 * </ul>
 *
 * <p>JVM flags:
 * <ul>
 *   <li>Serial GC: a young collection copies objects in the order it traverses the references.
 *   <li>A large young generation, chosen so that the collection forced by SORTED_THEN_YOUNG_GC is the only one
 *       (check with -Xlog:gc).
 * </ul>
 *
 * <p>Run with {@code java -jar build/libs/benchmarks.jar LocalityBench}.
 *
 * <p>Cache miss counters on Linux with perf installed: add {@code -prof perfnorm}.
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
     * 10 thousand elements fit into the cache, where the effect is smaller.
     * 10 million elements are far larger than the L2 caches of the measured machine.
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
            list.add(v); // The new Long objects go into the TLAB mostly one after another in insertion order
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
