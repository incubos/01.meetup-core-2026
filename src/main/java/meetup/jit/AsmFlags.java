package meetup.jit;

/**
 * Calls {@code FlagsBench.plainField} many times with the flag off,
 * so that {@code make asm} can capture its machine code.
 */
public final class AsmFlags {

    private static final int CALLS = 2_000;

    private AsmFlags() {
    }

    public static void main(String[] args) {
        FlagsBench bench = new FlagsBench();
        bench.size = 1_000_000;
        bench.setup();

        long total = 0;
        for (int i = 0; i < CALLS; i++) {
            total += bench.plainField();
        }
        System.out.println(total);
    }
}
