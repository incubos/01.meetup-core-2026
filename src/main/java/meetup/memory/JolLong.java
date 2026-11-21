package meetup.memory;

import org.openjdk.jol.info.ClassLayout;

/**
 * Prints the layout of a {@link Long} object in memory with JOL, as {@code make howto} shows for a slide of act 2.
 */
public final class JolLong {

    private JolLong() {
    }

    public static void main(String[] args) {
        System.out.println(ClassLayout.parseClass(Long.class).toPrintable());
    }
}
