package meetup.cpu;

/**
 * Calls a loop of {@link StrideBench} on a small array many times,
 * so that {@code make asm} can capture its machine code.
 * With the argument {@code 8} it is the loop of step 8, otherwise the loop of step 1.
 */
public final class AsmStride {

    private static final int CALLS = 300_000;

    private AsmStride() {
    }

    static void main(String[] args) {
        StrideBench bench = new StrideBench();
        bench.size = 4000;
        bench.setup();

        boolean eighth = args.length > 0 && args[0].equals("8");
        long total = 0;
        for (int i = 0; i < CALLS; i++) {
            total += eighth ? bench.stride8() : bench.stride1();
        }
        System.out.println(total);
    }
}
