package meetup.cpu;

import java.util.function.LongSupplier;

/**
 * Calls a loop of {@link VectorSumBench} many times, so that {@code make asm} can capture its machine code.
 * The argument is the name of the method with the loop.
 */
public final class AsmVectorSum {

    private static final int CALLS = 300_000;

    private AsmVectorSum() {
    }

    static void main(String[] args) {
        VectorSumBench bench = new VectorSumBench();
        bench.size = 4000;
        bench.setup();

        LongSupplier loop = switch (args[0]) {
            case "oneSum" -> bench::oneSum;
            case "twoSums" -> bench::twoSums;
            case "oneVectorSum" -> bench::oneVectorSum;
            case "twoVectorSums" -> bench::twoVectorSums;
            case "fourVectorSums" -> bench::fourVectorSums;
            default -> throw new IllegalArgumentException("VectorSumBench has no loop " + args[0]);
        };

        long total = 0;
        for (int i = 0; i < CALLS; i++) {
            total += loop.getAsLong();
        }
        System.out.println(total);
    }
}
