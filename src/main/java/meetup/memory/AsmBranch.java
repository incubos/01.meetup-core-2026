package meetup.memory;

import java.util.Arrays;

/**
 * Calls a loop of {@link BranchBench} so that {@code make asm} can capture its machine code.
 * The loop is {@code sumIfLargeMixed} when the first argument names it and {@code sumIfLarge} otherwise.
 * {@code main} sorts the random data when the second argument is {@code sorted}.
 */
public final class AsmBranch {

    private static final int SIZE = 100_000;

    private static final int CALLS = 20_000;

    private AsmBranch() {
    }

    static void main(String[] args) {
        long[] data = Data.randomValues(SIZE);
        if (args.length > 1 && args[1].equals("sorted")) {
            Arrays.sort(data);
        }
        boolean mixed = args.length > 0 && args[0].equals("sumIfLargeMixed");
        long total = 0;
        for (int i = 0; i < CALLS; i++) {
            total += mixed ? BranchBench.sumIfLargeMixed(data) : BranchBench.sumIfLarge(data);
        }
        System.out.println(total);
    }
}
