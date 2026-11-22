package meetup.memory;

import org.openjdk.jol.vm.VM;
import org.openjdk.jol.vm.VirtualMachine;

import java.lang.management.GarbageCollectorMXBean;
import java.lang.management.ManagementFactory;
import java.nio.ByteBuffer;
import java.nio.LongBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;

/**
 * Shows where the objects of the sorted list of {@link LocalityBench} lie before and after the forced young
 * collection, under the collector and the heap that the JVM was started with.
 *
 * <p>The probe builds the list as the benchmark does and reads the address of every {@link Long} with JOL.
 * It prints three rows: after the fill, after the sort and after the forced young collection.
 * A row has the number of collections so far and the time of a pass over the list.
 * It also has two counts of elements: those whose object lies right after the object of the previous element and
 * those whose object lies right before it.
 * The last row also has the number of objects that the forced collection moved.
 *
 * <p>JOL computes an address from a compressed reference.
 * Without the Serviceability Agent it takes the shift of the reference from the alignment of objects.
 * The probe prints the line of JOL with this shift.
 * {@code make probe-gc} also makes the JVM log the shift that it uses, so that the two can be compared.
 *
 * <p>Run with {@code make probe-gc}.
 */
public final class GcLayout {

    private static final int SIZE = 10_000_000;

    private static final int PASSES = 15;

    private static long sink;

    private GcLayout() {
    }

    public static void main(String[] args) {
        VirtualMachine vm = VM.current();
        // The addresses of the previous row lie outside the Java heap, so they take no space in it
        LongBuffer before = ByteBuffer.allocateDirect(SIZE * Long.BYTES).asLongBuffer();
        System.out.println("JVM arguments: " + String.join(
                // Between two arguments
                " ",
                ManagementFactory.getRuntimeMXBean().getInputArguments()));
        vm.details().lines().filter(line -> line.contains("Compressed references")).forEach(System.out::println);

        long[] values = Data.randomValues(SIZE);
        long beforeFill = collections();
        ArrayList<Long> list = new ArrayList<>(SIZE);
        for (long v : values) {
            list.add(v);
        }
        long afterFill = collections();
        System.out.printf(
                // The size of the list and the collections that ran while the loop above filled it
                "objects %d, collections before the fill of the list %d, after it %d%n",
                SIZE,
                beforeFill,
                afterFill);
        long[] primitives = values.clone();
        report(
                // The name of the row
                "after the fill",
                vm,
                list,
                before,
                // No row before this one
                false);

        Collections.sort(list);
        Arrays.sort(primitives);
        report(
                // The name of the row
                "after the sort",
                vm,
                list,
                before,
                // The sort changed which object every index holds, so the addresses by index say nothing
                false);

        GcUtil.forceYoungGc();
        report(
                // The name of the row
                "after the forced young collection",
                vm,
                list,
                before,
                // The order of the list is the one of the row before, so a changed address is a moved object
                true);
        sink += primitives[0];
    }

    /**
     * Prints one row and saves the addresses of the objects for the next row.
     * A collection during the scan of the addresses would move objects under it, so the probe fails if one ran.
     */
    private static void report(
            String name,
            VirtualMachine vm,
            ArrayList<Long> list,
            LongBuffer before,
            boolean compare) {
        long size = vm.sizeOf(list.get(0));
        long collections = collections();
        long previous = 0;
        int after = 0;
        int ahead = 0;
        int moved = 0;
        for (int i = 0; i < SIZE; i++) {
            long address = vm.addressOf(list.get(i));
            if (i > 0 && address - previous == size) {
                after++;
            }
            if (i > 0 && previous - address == size) {
                ahead++;
            }
            if (compare && before.get(i) != address) {
                moved++;
            }
            before.put(
                    i,
                    address);
            previous = address;
        }
        if (collections() != collections) {
            throw new IllegalStateException("A collection ran during the scan of the addresses");
        }

        double best = Double.MAX_VALUE;
        // The collection count after the passes shows whether a collection moved the objects under them
        for (int pass = 0; pass < PASSES; pass++) {
            long start = System.nanoTime();
            sink += sum(list);
            best = Math.min(
                    best,
                    (System.nanoTime() - start) / 1e6);
        }
        if (collections() != collections) {
            throw new IllegalStateException("A collection ran during the passes over the list");
        }
        System.out.printf(
                // The collections so far, the moved objects, the two counts of neighbours and the time of a pass
                "  %-34s collections %2d   moved %8s   next after %8d   next before %8d   pass %6.2f ms%n",
                name,
                collections,
                compare ? Integer.toString(moved) : "-",
                after,
                ahead,
                best);
    }

    /**
     * The traversal that {@link LocalityBench#sum()} measures.
     */
    private static long sum(ArrayList<Long> l) {
        long s = 0;
        for (int i = 0, n = l.size(); i < n; i++) {
            s += l.get(i);
        }
        return s;
    }

    private static long collections() {
        long count = 0;
        for (GarbageCollectorMXBean bean : ManagementFactory.getGarbageCollectorMXBeans()) {
            // The count is -1 when the collector does not report it
            long reported = bean.getCollectionCount();
            count += reported < 0 ? 0 : reported;
        }
        return count;
    }
}
