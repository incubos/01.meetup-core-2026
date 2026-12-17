package meetup.jit;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.SplittableRandom;

/**
 * Runs {@link Scoring#scoreStatic} or {@link Scoring#score} over a thousand values for the requested number of passes.
 * An external tool can sample processor events during the run.
 *
 * <p>The arguments are the source of the weight ({@code static} or {@code field}), the number of passes and a file.
 * The weight comes from the property {@code feature.weight} in both modes.
 * In {@code static} mode, {@code scoreStatic} uses {@link StaticFlags#WEIGHT}, which holds the value of the property.
 * In {@code field} mode, the probe reads the property and passes the weight to {@code score}.
 * The probe writes two totals: {@code iterations} counts the values processed across all passes,
 * and {@code sum} adds up the results of those passes.
 * {@code tools/xctrace-counts.sh} reads {@code iterations} after the recording ends.
 *
 * <p>Run with {@code make probe-weights}.
 */
public final class WeightProbe {

    private static final int SIZE = 1_000;

    private WeightProbe() {
    }

    static void main(String[] args) throws IOException {
        String source = args[0];
        if (!source.equals("static") && !source.equals("field")) {
            throw new IllegalArgumentException("The source of the weight must be static or field: " + source);
        }
        int passes = Integer.parseInt(args[1]);
        if (passes < 1) {
            throw new IllegalArgumentException("The number of passes must be positive: " + passes);
        }

        long[] data = new SplittableRandom(42).longs(SIZE).toArray();
        long sum =
                source.equals("static")
                        ? staticPasses(
                                data,
                                passes)
                        : fieldPasses(
                                data,
                                passes);

        Files.writeString(
                Path.of(args[2]),
                "iterations " + passes * (long) data.length + "\nsum " + sum + "\n");
    }

    private static long staticPasses(
            long[] data,
            int passes) {
        long sum = 0;
        for (int i = 0; i < passes; i++) {
            sum += Scoring.scoreStatic(data);
        }
        return sum;
    }

    private static long fieldPasses(
            long[] data,
            int passes) {
        // Like TogglesBench.beanField, the probe gives score a weight that is not a constant for the JIT
        long weight =
                Long.getLong(
                        StaticFlags.PROPERTY,
                        // The weight when the property is not set: the feature is off
                        0L);

        long sum = 0;
        for (int i = 0; i < passes; i++) {
            sum +=
                    Scoring.score(
                            data,
                            weight);
        }
        return sum;
    }
}
