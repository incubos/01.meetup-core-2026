package meetup.memory;

import org.jetbrains.annotations.VisibleForTesting;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;

/**
 * Runs the given number of passes of {@code BranchBench.sumIfLarge} over a million values,
 * so that an external tool can count the mispredicted conditional branches of the whole process.
 * The counts include the start of the JVM and the preparation of the data.
 *
 * <p>The arguments are the order of the data ({@code random} or {@code sorted}), the number of passes and a file.
 * The field {@code iterations} of the file is the size of the data times the number of passes.
 * The field {@code sum} is the sum of the results of the passes, and {@code first} is the first element of the data.
 * {@code tools/xctrace-counts.sh} reads {@code iterations} after the recording ends.
 *
 * <p>Run with {@code make probe-branches}.
 */
public final class BranchProbe {

    private static final int SIZE = 1_000_000;

    private BranchProbe() {
    }

    public static void main(String[] args) throws IOException {
        String order = args[0];
        if (!order.equals("random") && !order.equals("sorted")) {
            throw new IllegalArgumentException("The order must be random or sorted: " + order);
        }
        int passes = Integer.parseInt(args[1]);
        if (passes < 1) {
            throw new IllegalArgumentException("The number of passes must be positive: " + passes);
        }

        long[] data = data(order);
        long sum = 0;
        for (int i = 0; i < passes; i++) {
            sum += BranchBench.sumIfLarge(data);
        }

        Files.writeString(
                Path.of(args[2]),
                "iterations " + passes * (long) data.length + "\nsum " + sum + "\nfirst " + data[0] + "\n");
    }

    @VisibleForTesting
    static long[] data(String order) {
        long[] data = Data.randomValues(SIZE);
        if (order.equals("sorted")) {
            Arrays.sort(data);
        }
        return data;
    }
}
