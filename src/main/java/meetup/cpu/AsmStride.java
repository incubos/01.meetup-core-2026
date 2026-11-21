package meetup.cpu;

/**
 * Calls the loop of step 1 of {@link StrideBench} on a small array many times, so that {@code make asm} can capture its
 * machine code.
 */
public final class AsmStride {

    private static final int CALLS = 300_000;

    private AsmStride() {
    }

    public static void main(String[] args) {
        StrideBench bench = new StrideBench();
        bench.size = 4096;
        bench.setup();
        long total = 0;
        for (int i = 0; i < CALLS; i++) {
            total += bench.stride1();
        }
        System.out.println(total);
    }
}
