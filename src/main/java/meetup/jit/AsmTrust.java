package meetup.jit;

/**
 * Calls {@code TrustBench.staticFinalDouble} many times, so that {@code make asm} can capture its machine code.
 * {@code make asm} passes {@code -Dfeature.weight=0}.
 */
public final class AsmTrust {

    private static final int CALLS = 2_000;

    private AsmTrust() {
    }

    public static void main(String[] args) {
        TrustBench bench = new TrustBench();
        bench.size = 1_000_000;
        bench.setup();

        double total = 0;
        for (int i = 0; i < CALLS; i++) {
            total += bench.staticFinalDouble();
        }
        System.out.println(total);
    }
}
