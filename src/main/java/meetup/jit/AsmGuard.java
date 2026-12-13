package meetup.jit;

/**
 * Calls {@code score} many times without the argument 42, then once with 42, then many times again.
 * {@code make asm} runs the class twice.
 * One run prints the machine code of {@code score} compiled before the call with 42,
 * and the other run prints the compilation events around that call.
 */
public final class AsmGuard {

    private static final int CALLS = 2_000_000;

    private static long penalty;

    private AsmGuard() {
    }

    static int score(int x) {
        if (x == 42) {
            penalty += 1_000_000;
            return -1;
        }
        return x * 3 + 1;
    }

    static void main() {
        long sum = 0;
        for (int i = 0; i < CALLS; i++) {
            // Values below 32, so the branch is never taken while the code is compiled
            sum += score(i & 31);
        }
        System.out.println("warm " + sum);
        System.out.println("call with 42: " + score(42));
        for (int i = 0; i < CALLS; i++) {
            sum += score(i & 63);
        }
        System.out.println(sum + " " + penalty);
    }
}
