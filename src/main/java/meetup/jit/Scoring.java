package meetup.jit;

/**
 * Hot code that depends on a numeric feature. The three versions differ only in where the weight comes
 * from, and that decides whether the JIT can remove the loop entirely.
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

    /**
     * The weight comes as a parameter, for example from a Spring bean field. For the JIT it is just a number.
     */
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
     * The weight is a static final. With WEIGHT == 0 the call time does not depend on the array size
     * because C2 removes the loop (see TogglesBench).
     */
    public static long scoreStatic(long[] data) {
        long s = 0;
        for (long v : data) {
            s += mix(v) * StaticFlags.WEIGHT;
        }
        return s;
    }

    /**
     * The weight comes from a MutableCallSite. It is a constant for the JIT but can change at run time.
     */
    public static long scoreDynamic(long[] data) {
        long w = DynamicFlags.weight();
        long s = 0;
        for (long v : data) {
            s += mix(v) * w;
        }
        return s;
    }
}
