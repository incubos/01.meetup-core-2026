package meetup.memory;

import java.lang.management.GarbageCollectorMXBean;
import java.lang.management.ManagementFactory;

final class GcUtil {

    /**
     * A volatile sink so the JIT cannot drop the garbage allocations.
     */
    static volatile Object sink;

    private GcUtil() {
    }

    static long totalGcCount() {
        long count = 0;
        for (GarbageCollectorMXBean bean : ManagementFactory.getGarbageCollectorMXBeans()) {
            count += Math.max(0, bean.getCollectionCount());
        }
        return count;
    }

    /**
     * Triggers one young collection by allocating garbage until the eden space overflows.
     *
     * <p>System.gc() does not work here. In Serial, G1 and Parallel it is a full collection, and the
     * traversal of the sorted list stays just as slow afterwards.
     *
     * <p>A young collection copies objects in the order it traverses the references,
     * which is the order of the array.
     */
    static void forceYoungGc() {
        long before = totalGcCount();
        while (totalGcCount() == before) {
            sink = new byte[64 * 1024];
        }
        sink = null;
    }
}
