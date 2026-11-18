package meetup.memory;

import java.lang.management.GarbageCollectorMXBean;
import java.lang.management.ManagementFactory;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;

final class GcUtil {

    /**
     * A volatile sink so the JIT cannot drop the garbage allocations.
     */
    static volatile Object sink;

    /**
     * Names of the HotSpot collectors that collect only the young generation.
     */
    private static final Set<String> YOUNG = Set.of("Copy", "PS Scavenge", "G1 Young Generation");

    /**
     * Names of the HotSpot collectors that collect the old generation.
     */
    private static final Set<String> OLD = Set.of("MarkSweepCompact", "PS MarkSweep", "G1 Old Generation");

    private GcUtil() {
    }

    /**
     * Triggers one young collection by allocating garbage until the eden space overflows.
     *
     * <p>The old generation must not be collected during the call: that is a different collection from the one
     * that the caller asks for. The method throws IllegalStateException if it was.
     * It throws the same exception when none of the collectors of the JVM is in the list of young collectors.
     */
    static void forceYoungGc() {
        Map<String, Long> before = collectionCounts();
        if (before.keySet().stream().noneMatch(YOUNG::contains)) {
            throw new IllegalStateException("No known young collector among " + before.keySet());
        }
        while (count(YOUNG, collectionCounts()) == count(YOUNG, before)) {
            sink = new byte[64 * 1024];
        }
        sink = null;
        Map<String, Long> after = collectionCounts();
        if (count(OLD, after) != count(OLD, before)) {
            throw new IllegalStateException("The old generation was collected too: " + before + " -> " + after);
        }
    }

    /**
     * Number of collections of every collector by its name.
     */
    private static Map<String, Long> collectionCounts() {
        Map<String, Long> counts = new HashMap<>();
        for (GarbageCollectorMXBean bean : ManagementFactory.getGarbageCollectorMXBeans()) {
            counts.put(bean.getName(), Math.max(0, bean.getCollectionCount()));
        }
        return counts;
    }

    private static long count(
            Set<String> names,
            Map<String, Long> counts) {
        long total = 0;
        for (String name : names) {
            total += counts.getOrDefault(name, 0L);
        }
        return total;
    }
}
