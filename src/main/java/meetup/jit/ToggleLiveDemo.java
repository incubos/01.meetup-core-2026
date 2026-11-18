package meetup.jit;

import java.util.SplittableRandom;

/**
 * Live demo: the feature switches every 3 seconds and the demo prints the time of one call.
 * After a switch the code is deoptimized, may run slowly for a moment, and is recompiled for the new value.
 *
 * <p>The JIT output goes to a separate file. Otherwise it mixes with the demo output:
 * <pre>
 *   java -XX:+UnlockDiagnosticVMOptions -XX:-DisplayVMOutput -XX:+LogVMOutput -XX:LogFile=jit.log \
 *        -XX:+PrintCompilation -cp build/libs/benchmarks.jar meetup.jit.ToggleLiveDemo 100000 30
 * </pre>
 * In a second terminal window:
 * <pre>
 *   tail -F jit.log | grep --line-buffered scoreDynamic
 * </pre>
 *
 * <p>With weight=0 the call has no loop left, so the demo shows almost only the cost of System.nanoTime().
 *
 * <p>Arguments: the array size (100 000 by default) and the duration in seconds (30).
 */
public final class ToggleLiveDemo {

    public static void main(String[] args) {
        int size = args.length > 0 ? Integer.parseInt(args[0]) : 100_000;
        long runNs = (args.length > 1 ? Long.parseLong(args[1]) : 30) * 1_000_000_000L;
        long switchEveryNs = 3_000_000_000L;
        long reportEveryNs = 500_000_000L;

        long[] data = new SplittableRandom(42).longs(size).toArray();
        long weight = 3;
        DynamicFlags.setWeight(weight);
        System.out.printf("size=%,d, feature.weight переключается каждые 3 с%n", size);

        long sink = 0;
        long calls = 0;
        long start = System.nanoTime();
        long windowStart = start;
        long nextReport = start + reportEveryNs;
        long nextSwitch = start + switchEveryNs;
        while (true) {
            sink += Scoring.scoreDynamic(data);
            calls++;
            long now = System.nanoTime();
            // The report is printed before the switch: every call in its window ran with the old weight
            if (now >= nextReport) {
                double perCall = (double) (now - windowStart) / calls;
                System.out.printf(
                        "t=%5.1f с  weight=%d  %,14.1f нс/вызов  %s%n",
                        (now - start) / 1e9,
                        weight,
                        perCall,
                        bar(perCall));
                calls = 0;
                windowStart = now;
                do {
                    nextReport += reportEveryNs;
                } while (nextReport <= now);
            }
            // The end of the run is checked before the switch so the last window does not end with a useless switch
            if (now - start >= runNs) {
                break;
            }
            if (now >= nextSwitch) {
                weight = (weight == 0) ? 3 : 0;
                DynamicFlags.setWeight(weight);
                System.out.printf(">>> feature.weight -> %d%n", weight);
                do {
                    nextSwitch += switchEveryNs;
                } while (nextSwitch <= now);
            }
        }
        System.out.println("sink=" + sink);
    }

    /**
     * A logarithmic bar: two '#' for every order of magnitude.
     */
    private static String bar(double ns) {
        int len = (int) Math.max(1, Math.round(Math.log10(ns) * 2));
        return "#".repeat(len);
    }
}
