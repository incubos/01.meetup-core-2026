package meetup.memory;

import java.lang.management.GarbageCollectorMXBean;
import java.lang.management.ManagementFactory;
import java.util.List;
import java.util.Set;

final class GcUtil {

    /**
     * A volatile sink so the JIT cannot drop the garbage allocations.
     */
    static volatile Object sink;

    /**
     * Names of the HotSpot collectors whose collections count as the young collection that the caller waits for.
     */
    private static final Set<String> YOUNG = Set.of(
            // Serial
            "Copy",
            // Parallel
            "PS Scavenge",
            // G1
            "G1 Young Generation");

    /**
     * Names of the HotSpot collectors that run full collections.
     */
    private static final Set<String> OLD = Set.of(
            // Serial
            "MarkSweepCompact",
            // Parallel
            "PS MarkSweep",
            // G1
            "G1 Old Generation");

    private GcUtil() {
    }

    /**
     * Allocates garbage until a young collection runs.
     *
     * <p>A full collection must not run during the call: that is a different collection from the one
     * that the caller asks for. The method throws IllegalStateException if one did.
     * It throws the same exception when none of the collectors of the JVM is in the list of young collectors.
     */
    static void forceYoungGc() {
        Counts before = counts();
        if (!before.youngKnown()) {
            throw new IllegalStateException("No known young collector among " + collectorNames());
        }
        while (counts().young() == before.young()) {
            sink = new byte[64 * 1024];
        }
        sink = null;
        Counts after = counts();
        if (after.old() != before.old()) {
            throw new IllegalStateException("A full collection ran too: " + before + " -> " + after);
        }
    }

    /**
     * {@code young} is the sum of the collection counts of the collectors named in YOUNG,
     * and {@code old} is the sum for the collectors named in OLD.
     * The method counts() leaves out a count that a collector does not report.
     * {@code youngKnown} tells whether the JVM has a collector named in YOUNG.
     */
    private record Counts(
            boolean youngKnown,
            long young,
            long old) {
    }

    private static Counts counts() {
        boolean youngKnown = false;
        long young = 0;
        long old = 0;
        for (GarbageCollectorMXBean bean : ManagementFactory.getGarbageCollectorMXBeans()) {
            // The count is -1 when the collector does not report it
            long reported = bean.getCollectionCount();
            long count = reported < 0 ? 0 : reported;
            if (YOUNG.contains(bean.getName())) {
                youngKnown = true;
                young += count;
            } else if (OLD.contains(bean.getName())) {
                old += count;
            }
        }
        return new Counts(
                youngKnown,
                young,
                old);
    }

    private static List<String> collectorNames() {
        return ManagementFactory.getGarbageCollectorMXBeans().stream().map(GarbageCollectorMXBean::getName).toList();
    }
}
