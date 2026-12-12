package meetup.cpu;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * The sums that the loops of {@link VectorSumBench} return for the same array.
 */
class VectorSumBenchTest {

    @Test
    void loopsReturnSumOfPlainLoop() {
        VectorSumBench bench = new VectorSumBench();
        bench.size = 4000;
        bench.setup();
        long sum = bench.oneSum();

        assertEquals(
                sum,
                bench.twoSums());
        assertEquals(
                sum,
                bench.oneVectorSum());
        assertEquals(
                sum,
                bench.twoVectorSums());
        assertEquals(
                sum,
                bench.fourVectorSums());
    }
}
