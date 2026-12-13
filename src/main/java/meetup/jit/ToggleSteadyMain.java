package meetup.jit;

import java.util.SplittableRandom;

/**
 * A measurement without JMH, to compare HotSpot and GraalVM Native Image on the same code.
 *
 * <pre>
 *   java -Dfeature.weight=0 -cp build/libs/benchmarks.jar meetup.jit.ToggleSteadyMain
 *   native-image -cp build/classes/java/main -o build/toggles-native meetup.jit.ToggleSteadyMain
 *   build/toggles-native -Dfeature.weight=0
 * </pre>
 *
 * <p>Native Image initializes application classes at run time by default,
 * so the compiler does not know StaticFlags.WEIGHT.
 * With the weight 0 set at start, a call of scoreStatic on 10 million longs takes more than a millisecond
 * (results/extra/native.txt).
 * With the weight 0 set while the image is built, as {@code make native-baked} does,
 * a call takes less than 10 ns at all three array sizes (results/extra/native-baked.txt).
 */
public final class ToggleSteadyMain {

    interface Work {
        long run();
    }

    static long sink;

    static void main() {
        // Like TogglesBench.beanField, main passes beanWeight to score as an argument
        long beanWeight = Long.getLong(
                StaticFlags.PROPERTY,
                // The weight when the property is not set: the feature is off
                0L);
        System.out.printf(
                "feature.weight: static final=%d, параметр=%d%n",
                StaticFlags.WEIGHT,
                beanWeight);
        for (int size : new int[]{1_000, 100_000, 10_000_000}) {
            long[] data = new SplittableRandom(42).longs(size).toArray();
            double st = measure(() -> Scoring.scoreStatic(data));
            double bn = measure(() -> Scoring.score(
                    data,
                    beanWeight));
            System.out.printf(
                    "size=%,11d   static final: %,14.1f нс/вызов   параметр: %,14.1f нс/вызов%n",
                    size,
                    st,
                    bn);
        }
        System.out.println("sink=" + sink);
    }

    static double measure(Work w) {
        // Warmup
        runFor(
                w,
                // Two seconds
                2_000_000_000L);
        // Measurement
        return runFor(
                w,
                // Two seconds
                2_000_000_000L);
    }

    /**
     * Calls w in batches so the cost of System.nanoTime() does not dominate cheap calls.
     */
    static double runFor(
            Work w,
            long durationNs) {
        long calls = 0;
        long batch = 1;
        long t0 = System.nanoTime();
        long now;
        do {
            for (long i = 0; i < batch; i++) {
                sink += w.run();
            }
            calls += batch;
            now = System.nanoTime();
            if (batch < (1 << 20) && now - t0 < durationNs / 100) {
                batch *= 2;
            }
        } while (now - t0 < durationNs);
        return (double) (now - t0) / calls;
    }
}
