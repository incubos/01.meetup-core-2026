package meetup.jit;

import java.util.SplittableRandom;

/**
 * Calls the two versions of the scoring loop many times, so that {@code make asm} can capture their machine code.
 * {@code make asm} passes {@code -Dfeature.weight=0} for the static field, and this class passes 0 to the other loop.
 */
public final class AsmScoring {

    private static final int CALLS = 300_000;

    private AsmScoring() {
    }

    public static void main(String[] args) {
        long[] data = new SplittableRandom(42).longs(1000).toArray();
        long total = 0;
        for (int i = 0; i < CALLS; i++) {
            total += Scoring.scoreStatic(data);
            total += Scoring.score(
                    data,
                    // The weight is 0, as the value of StaticFlags
                    0);
        }
        System.out.println(total);
    }
}
