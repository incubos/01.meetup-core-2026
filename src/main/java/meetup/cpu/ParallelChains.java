package meetup.cpu;

/**
 * Walks several chains of dependent reads at once. A chain reads a long that holds the index of its next read.
 *
 * <p>There is one method per number of chains and every cursor of a chain is a local variable of the method.
 */
final class ParallelChains {

    /**
     * The numbers of chains that have a method.
     */
    static final int[] COUNTS = {1, 4, 8, 16, 32, 48};

    private ParallelChains() {
    }

    /**
     * Walks {@code start.length} chains from the indexes in {@code start}, {@code steps} reads each.
     * Returns the sum of the indexes that the chains reached.
     */
    static long walk(
            long[] a,
            int[] start,
            int steps) {
        return switch (start.length) {
            case 1 -> walk1(
                    a,
                    start,
                    steps);
            case 4 -> walk4(
                    a,
                    start,
                    steps);
            case 8 -> walk8(
                    a,
                    start,
                    steps);
            case 16 -> walk16(
                    a,
                    start,
                    steps);
            case 32 -> walk32(
                    a,
                    start,
                    steps);
            case 48 -> walk48(
                    a,
                    start,
                    steps);
            default -> throw new IllegalArgumentException("No method for " + start.length + " chains");
        };
    }

    private static long walk1(
            long[] a,
            int[] start,
            int steps) {
        int c0 = start[0];
        for (int s = 0; s < steps; s++) {
            c0 = (int) a[c0];
        }
        return (long) c0;
    }

    private static long walk4(
            long[] a,
            int[] start,
            int steps) {
        int c0 = start[0];
        int c1 = start[1];
        int c2 = start[2];
        int c3 = start[3];
        for (int s = 0; s < steps; s++) {
            c0 = (int) a[c0];
            c1 = (int) a[c1];
            c2 = (int) a[c2];
            c3 = (int) a[c3];
        }
        return (long) c0 + c1 + c2 + c3;
    }

    private static long walk8(
            long[] a,
            int[] start,
            int steps) {
        int c0 = start[0];
        int c1 = start[1];
        int c2 = start[2];
        int c3 = start[3];
        int c4 = start[4];
        int c5 = start[5];
        int c6 = start[6];
        int c7 = start[7];
        for (int s = 0; s < steps; s++) {
            c0 = (int) a[c0];
            c1 = (int) a[c1];
            c2 = (int) a[c2];
            c3 = (int) a[c3];
            c4 = (int) a[c4];
            c5 = (int) a[c5];
            c6 = (int) a[c6];
            c7 = (int) a[c7];
        }
        return (long) c0 + c1 + c2 + c3 + c4 + c5 + c6 + c7;
    }

    private static long walk16(
            long[] a,
            int[] start,
            int steps) {
        int c0 = start[0];
        int c1 = start[1];
        int c2 = start[2];
        int c3 = start[3];
        int c4 = start[4];
        int c5 = start[5];
        int c6 = start[6];
        int c7 = start[7];
        int c8 = start[8];
        int c9 = start[9];
        int c10 = start[10];
        int c11 = start[11];
        int c12 = start[12];
        int c13 = start[13];
        int c14 = start[14];
        int c15 = start[15];
        for (int s = 0; s < steps; s++) {
            c0 = (int) a[c0];
            c1 = (int) a[c1];
            c2 = (int) a[c2];
            c3 = (int) a[c3];
            c4 = (int) a[c4];
            c5 = (int) a[c5];
            c6 = (int) a[c6];
            c7 = (int) a[c7];
            c8 = (int) a[c8];
            c9 = (int) a[c9];
            c10 = (int) a[c10];
            c11 = (int) a[c11];
            c12 = (int) a[c12];
            c13 = (int) a[c13];
            c14 = (int) a[c14];
            c15 = (int) a[c15];
        }
        return (long) c0 + c1 + c2 + c3 + c4 + c5 + c6 + c7 + c8 + c9 + c10 + c11 + c12 + c13 + c14 + c15;
    }

    private static long walk32(
            long[] a,
            int[] start,
            int steps) {
        int c0 = start[0];
        int c1 = start[1];
        int c2 = start[2];
        int c3 = start[3];
        int c4 = start[4];
        int c5 = start[5];
        int c6 = start[6];
        int c7 = start[7];
        int c8 = start[8];
        int c9 = start[9];
        int c10 = start[10];
        int c11 = start[11];
        int c12 = start[12];
        int c13 = start[13];
        int c14 = start[14];
        int c15 = start[15];
        int c16 = start[16];
        int c17 = start[17];
        int c18 = start[18];
        int c19 = start[19];
        int c20 = start[20];
        int c21 = start[21];
        int c22 = start[22];
        int c23 = start[23];
        int c24 = start[24];
        int c25 = start[25];
        int c26 = start[26];
        int c27 = start[27];
        int c28 = start[28];
        int c29 = start[29];
        int c30 = start[30];
        int c31 = start[31];
        for (int s = 0; s < steps; s++) {
            c0 = (int) a[c0];
            c1 = (int) a[c1];
            c2 = (int) a[c2];
            c3 = (int) a[c3];
            c4 = (int) a[c4];
            c5 = (int) a[c5];
            c6 = (int) a[c6];
            c7 = (int) a[c7];
            c8 = (int) a[c8];
            c9 = (int) a[c9];
            c10 = (int) a[c10];
            c11 = (int) a[c11];
            c12 = (int) a[c12];
            c13 = (int) a[c13];
            c14 = (int) a[c14];
            c15 = (int) a[c15];
            c16 = (int) a[c16];
            c17 = (int) a[c17];
            c18 = (int) a[c18];
            c19 = (int) a[c19];
            c20 = (int) a[c20];
            c21 = (int) a[c21];
            c22 = (int) a[c22];
            c23 = (int) a[c23];
            c24 = (int) a[c24];
            c25 = (int) a[c25];
            c26 = (int) a[c26];
            c27 = (int) a[c27];
            c28 = (int) a[c28];
            c29 = (int) a[c29];
            c30 = (int) a[c30];
            c31 = (int) a[c31];
        }
        return (long) c0 + c1 + c2 + c3 + c4 + c5 + c6 + c7 + c8 + c9 + c10 + c11
                + c12 + c13 + c14 + c15 + c16 + c17 + c18 + c19 + c20 + c21 + c22 + c23
                + c24 + c25 + c26 + c27 + c28 + c29 + c30 + c31;
    }

    private static long walk48(
            long[] a,
            int[] start,
            int steps) {
        int c0 = start[0];
        int c1 = start[1];
        int c2 = start[2];
        int c3 = start[3];
        int c4 = start[4];
        int c5 = start[5];
        int c6 = start[6];
        int c7 = start[7];
        int c8 = start[8];
        int c9 = start[9];
        int c10 = start[10];
        int c11 = start[11];
        int c12 = start[12];
        int c13 = start[13];
        int c14 = start[14];
        int c15 = start[15];
        int c16 = start[16];
        int c17 = start[17];
        int c18 = start[18];
        int c19 = start[19];
        int c20 = start[20];
        int c21 = start[21];
        int c22 = start[22];
        int c23 = start[23];
        int c24 = start[24];
        int c25 = start[25];
        int c26 = start[26];
        int c27 = start[27];
        int c28 = start[28];
        int c29 = start[29];
        int c30 = start[30];
        int c31 = start[31];
        int c32 = start[32];
        int c33 = start[33];
        int c34 = start[34];
        int c35 = start[35];
        int c36 = start[36];
        int c37 = start[37];
        int c38 = start[38];
        int c39 = start[39];
        int c40 = start[40];
        int c41 = start[41];
        int c42 = start[42];
        int c43 = start[43];
        int c44 = start[44];
        int c45 = start[45];
        int c46 = start[46];
        int c47 = start[47];
        for (int s = 0; s < steps; s++) {
            c0 = (int) a[c0];
            c1 = (int) a[c1];
            c2 = (int) a[c2];
            c3 = (int) a[c3];
            c4 = (int) a[c4];
            c5 = (int) a[c5];
            c6 = (int) a[c6];
            c7 = (int) a[c7];
            c8 = (int) a[c8];
            c9 = (int) a[c9];
            c10 = (int) a[c10];
            c11 = (int) a[c11];
            c12 = (int) a[c12];
            c13 = (int) a[c13];
            c14 = (int) a[c14];
            c15 = (int) a[c15];
            c16 = (int) a[c16];
            c17 = (int) a[c17];
            c18 = (int) a[c18];
            c19 = (int) a[c19];
            c20 = (int) a[c20];
            c21 = (int) a[c21];
            c22 = (int) a[c22];
            c23 = (int) a[c23];
            c24 = (int) a[c24];
            c25 = (int) a[c25];
            c26 = (int) a[c26];
            c27 = (int) a[c27];
            c28 = (int) a[c28];
            c29 = (int) a[c29];
            c30 = (int) a[c30];
            c31 = (int) a[c31];
            c32 = (int) a[c32];
            c33 = (int) a[c33];
            c34 = (int) a[c34];
            c35 = (int) a[c35];
            c36 = (int) a[c36];
            c37 = (int) a[c37];
            c38 = (int) a[c38];
            c39 = (int) a[c39];
            c40 = (int) a[c40];
            c41 = (int) a[c41];
            c42 = (int) a[c42];
            c43 = (int) a[c43];
            c44 = (int) a[c44];
            c45 = (int) a[c45];
            c46 = (int) a[c46];
            c47 = (int) a[c47];
        }
        return (long) c0 + c1 + c2 + c3 + c4 + c5 + c6 + c7 + c8 + c9 + c10 + c11
                + c12 + c13 + c14 + c15 + c16 + c17 + c18 + c19 + c20 + c21 + c22 + c23
                + c24 + c25 + c26 + c27 + c28 + c29 + c30 + c31 + c32 + c33 + c34 + c35
                + c36 + c37 + c38 + c39 + c40 + c41 + c42 + c43 + c44 + c45 + c46 + c47;
    }
}
