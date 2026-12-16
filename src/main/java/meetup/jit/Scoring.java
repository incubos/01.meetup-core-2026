package meetup.jit;

/**
 * Hot code that depends on a numeric feature.
 * The three versions differ only in where the weight comes from,
 * and that decides whether the JIT can remove the loop entirely.
 */
public final class Scoring {

    private Scoring() {
    }

    /**
     * A pure function with real work in it: the MurmurHash3 64-bit finalizer.
     */
    static long mix(long v) {
        v ^= v >>> 33;
        v *= 0xff51afd7ed558ccdL;
        v ^= v >>> 33;
        v *= 0xc4ceb9fe1a85ec53L;
        return v ^ (v >>> 33);
    }

    public static long score(
            long[] data,
            long weight) {
        long s = 0;
        for (long v : data) {
            s += mix(v) * weight;
        }
        return s;
    }

    /**
     * The weight is a static final.
     * With {@code StaticFlags.WEIGHT == 0}, the C2 listing from {@code make record-asm} has no loop.
     * In the record of TogglesBench.staticFinal a call with this weight takes less than 10 ns at all three array sizes.
     */
    public static long scoreStatic(long[] data) {
        long s = 0;
        for (long v : data) {
            s += mix(v) * StaticFlags.WEIGHT;
        }
        return s;
    }

    /**
     * The weight comes from a MutableCallSite.
     */
    public static long scoreDynamic(long[] data) throws Throwable {
        long w = DynamicFlags.weight();
        long s = 0;
        for (long v : data) {
            s += mix(v) * w;
        }
        return s;
    }
}
