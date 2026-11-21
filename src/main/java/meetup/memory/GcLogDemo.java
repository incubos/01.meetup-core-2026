package meetup.memory;

import java.util.ArrayList;
import java.util.List;

/**
 * Allocates boxed numbers and keeps every tenth of them, so that young collections happen and the GC log has lines
 * to show. {@code make howto} runs it with {@code -Xlog:gc}.
 */
public final class GcLogDemo {

    private static final int NUMBERS = 6_000_000;

    private static final int KEEP_EVERY = 10;

    private GcLogDemo() {
    }

    public static void main(String[] args) {
        List<Long> kept = new ArrayList<>();
        long sum = 0;
        for (int i = 0; i < NUMBERS; i++) {
            Long boxed = (long) (i + Data.MIN);
            if (i % KEEP_EVERY == 0) {
                kept.add(boxed);
            }
            sum += boxed;
        }
        System.out.println(sum + " " + kept.size());
    }
}
