# Removes service lines from the JMH output so the screen keeps the benchmark, the iterations and the final table.
# Lines that are not in this list pass unchanged, so the filter never hides a benchmark error.

# JDK warning about sun.misc.Unsafe raised inside JMH itself
/^WARNING: .*(sun\.misc\.Unsafe|org\.openjdk\.jmh\.util\.Utils)/ { next }

# Header of every fork
/^# (JMH version|VM version|VM invoker|VM options|Blackhole mode|Warmup:|Measurement:|Timeout:|Threads:)/ { next }
/^# (Benchmark mode|Run progress|Fork:)/ { next }

# Reminder paragraphs before the final table and the path of the results file
/^(REMEMBER|NOTE): / { reminder = 1 }
reminder && /^$/ { reminder = 0 }
reminder { next }
/^Benchmark result is saved to / { next }

# Consecutive empty lines collapse into one
/^$/ { if (blank++) next }
!/^$/ { blank = 0 }

{ print; fflush() }
