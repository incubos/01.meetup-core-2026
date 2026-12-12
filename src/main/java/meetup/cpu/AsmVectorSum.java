package meetup.cpu;

/**
 * Calls the loop with one vector sum of {@link VectorSumBench} many times,
 * so that {@code make asm} can capture its machine code.
 */
public final class AsmVectorSum {

    private static final int CALLS = 300_000;

    private AsmVectorSum() {
    }

    public static void main(String[] args) {
        VectorSumBench bench = new VectorSumBench();
        bench.size = 4000;
        bench.setup();
        long total = 0;
        for (int i = 0; i < CALLS; i++) {
            total += bench.oneVectorSum();
        }
        System.out.println(total);
    }
}
