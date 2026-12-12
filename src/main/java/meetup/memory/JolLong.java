package meetup.memory;

import org.openjdk.jol.info.ClassLayout;

/**
 * Prints the layout of a {@link Long} object with JOL for {@code make howto}.
 */
public final class JolLong {

    private JolLong() {
    }

    static void main() {
        System.out.println(ClassLayout.parseClass(Long.class).toPrintable());
    }
}
