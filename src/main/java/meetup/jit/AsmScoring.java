package meetup.jit;

import java.util.SplittableRandom;

/**
 * Calls both scoring methods to trigger JIT compilation for {@code make asm}.
 * {@link Scoring#scoreStatic} uses the weight from {@code -Dfeature.weight}, but {@link Scoring#score} receives 0.
 */
public final class AsmScoring {

    private static final int CALLS = 300_000;

    private AsmScoring() {
    }

    static void main() {
        long[] data = new SplittableRandom(42).longs(1000).toArray();
        long total = 0;
        for (int i = 0; i < CALLS; i++) {
            total += Scoring.scoreStatic(data);
            total += Scoring.score(
                    data,
                    // The weight
                    0);
        }
        System.out.println(total);
    }
}
