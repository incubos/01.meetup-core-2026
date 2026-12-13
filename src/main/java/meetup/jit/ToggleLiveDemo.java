package meetup.jit;

import java.util.SplittableRandom;

/**
 * Live demo: the feature switches every 3 seconds and the demo prints the time of one call.
 * {@link DynamicFlags} describes what HotSpot does with the compiled code of scoreDynamic at a switch.
 *
 * <p>The JIT output goes to a separate file. Otherwise it mixes with the demo output:
 * <pre>
 *   java -XX:+UnlockDiagnosticVMOptions -XX:-DisplayVMOutput -XX:+LogVMOutput -XX:LogFile=jit.log \
 *        -XX:+PrintCompilation -cp build/libs/benchmarks.jar meetup.jit.ToggleLiveDemo 100000 30
 * </pre>
 *
 * <p>In a second terminal window:
 * <pre>
 *   tail -F jit.log | grep --line-buffered scoreDynamic
 * </pre>
 *
 * <p>For every half second the demo prints the time of the window divided by the number of calls in it.
 * That time includes the call of System.nanoTime() after every call of scoreDynamic.
 * So once the code for weight=0 runs and has no loop, the printed time is about the cost of System.nanoTime().
 * Right after a switch to weight=0 a call may still run the loop.
 *
 * <p>Arguments: the array size (100 000 by default) and the duration in seconds (30).
 */
public final class ToggleLiveDemo {

    /**
     * Keeps the nanoTime calls of the baseline measurement alive so the JIT cannot drop them.
     */
    private static volatile long consumed;

    static void main(String[] args) throws Throwable {
        int size = args.length > 0 ? Integer.parseInt(args[0]) : 100_000;
        long runNs = (args.length > 1 ? Long.parseLong(args[1]) : 30) * 1_000_000_000L;
        long switchEveryNs = 3_000_000_000L;
        long reportEveryNs = 500_000_000L;

        long[] data = new SplittableRandom(42).longs(size).toArray();
        long weight = 3;
        DynamicFlags.setWeight(weight);
        System.out.printf(
                "size=%,d, feature.weight переключается каждые 3 с%n",
                size);
        System.out.printf(
                "JDK: %s%n",
                Runtime.version());
        System.out.printf(
                "System.nanoTime(): %,.1f нс/вызов%n",
                nanoTimeCost());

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
            // The report is printed before the switch: every call in its window ran with the old weight.
            // The next window starts here, so it includes the switch itself.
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
                System.out.printf(
                        ">>> feature.weight -> %d%n",
                        weight);
                do {
                    nextSwitch += switchEveryNs;
                } while (nextSwitch <= now);
            }
        }
        System.out.println("sink=" + sink);
    }

    /**
     * The cost of one System.nanoTime() call in nanoseconds.
     *
     * <p>The first rounds warm the loop up and only the last one is reported.
     */
    private static double nanoTimeCost() {
        int calls = 5_000_000;
        double cost = 0;
        for (int round = 0; round < 3; round++) {
            long total = 0;
            long begin = System.nanoTime();
            for (int i = 0; i < calls; i++) {
                total += System.nanoTime();
            }
            cost = (System.nanoTime() - begin) / (double) calls;
            consumed = total;
        }
        return cost;
    }

    /**
     * A logarithmic bar: two '#' for every order of magnitude.
     */
    private static String bar(double ns) {
        int len = (int) Math.max(
                // At least one character
                1,
                Math.round(Math.log10(ns) * 2));
        return "#".repeat(len);
    }
}
