package meetup.jit;

/**
 * A numeric feature read once when the class is initialized.
 *
 * <p>C2 treats this static final field as a constant: the value is compiled into the machine code,
 * and C2 can simplify the expressions that use it.
 * For javac WEIGHT is not a compile-time constant because its initializer calls Long.getLong.
 * The value is known only at run time. A static compiler does not know it unless the class is initialized
 * while the image is built.
 */
public final class StaticFlags {

    /**
     * The property name is a compile-time constant, so javac inlines the string at the use site (JLS 13.1).
     * Reading StaticFlags.PROPERTY therefore does NOT initialize the class (JLS 12.4.1).
     */
    public static final String PROPERTY = "feature.weight";

    public static final long WEIGHT = Long.getLong(
            PROPERTY,
            // The weight when the property is not set: the feature is off
            0L);

    private StaticFlags() {
    }
}
