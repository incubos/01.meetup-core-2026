package meetup.jit;

import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MutableCallSite;

/**
 * A numeric feature that can change at run time while the JIT still treats it as a constant.
 *
 * <p>C2 compiles the current target of a MutableCallSite, reached through a static final handle,
 * into the code as a constant. setTarget() invalidates the dependent code. The code is made not entrant
 * ("made not entrant" in -XX:+PrintCompilation) and recompiled with the new value.
 *
 * <p>A SwitchPoint behaves as if it were implemented on top of a MutableCallSite.
 */
public final class DynamicFlags {

    private static final MutableCallSite SITE = new MutableCallSite(MethodHandles.constant(
            long.class,
            // The weight before the first switch: the feature is off
            0L));

    /**
     * A static final MethodHandle is a constant for the JIT. C2 sees the call site target through it.
     */
    private static final MethodHandle WEIGHT = SITE.dynamicInvoker();

    private DynamicFlags() {
    }

    public static long weight() {
        try {
            return (long) WEIGHT.invokeExact();
        } catch (Throwable t) {
            throw new AssertionError(t);
        }
    }

    public static void setWeight(long weight) {
        SITE.setTarget(MethodHandles.constant(
                long.class,
                weight));
        // Forces other threads to see the new target
        MutableCallSite.syncAll(new MutableCallSite[]{SITE});
    }
}
