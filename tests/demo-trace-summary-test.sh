#!/bin/bash
# Runs tools/demo-trace-summary.sh on the small logs of tests/fixtures/demo-trace and compares the whole summary
# with expected-summary.txt.
# For each condition of the choice of the log lines at the end of the summary the logs have a line that fails only
# that condition. After the last binding the log of the inline cache has a line about scoreDynamic and a line about
# another method, so a count that skips the first one or takes the second one differs from the expected count.
# The log resets the OSR version of scoreDynamic from compilation 308 at 12.195 s and has no reset of the one from
# compilation 251, so a count of resets that does not tell the two versions apart is wrong for one of them.
# The task of compilation 251 has no dependency on the target of a call site, the task of 252 has one such line twice,
# and the task of 280 has two different targets and a dependency of another type, so a count that takes the lines
# of another task, counts repeated lines or counts other types differs from the expected one.
set -u -o pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
# The script writes a file next to the logs, so it gets a copy of them
logs=$(mktemp -d "${TMPDIR:-/tmp}/demo-trace-summary-test.XXXXXX") || exit 1
trap 'rm -rf "$logs"' EXIT
cp "$root"/tests/fixtures/demo-trace/*.log "$logs/" || exit 1

summary=$("$root/tools/demo-trace-summary.sh" "$logs")
code=$?
if [ "$code" -ne 0 ]; then
    echo "FAIL  the summary script exits with the code $code, expected 0"
    exit 1
fi
if ! diff "$root/tests/fixtures/demo-trace/expected-summary.txt" <(printf '%s\n' "$summary"); then
    echo "FAIL  the summary differs from expected-summary.txt: < expected, > printed"
    exit 1
fi
echo "OK    the summary of the small logs matches expected-summary.txt"

# make demo-trace runs the stub of the JVM from the fixtures with the reports of the demo in REPORTS
touch "$logs/benchmarks.jar"
# Runs make demo-trace with the stub. The outer make of make test must not pass its variables in MAKEFLAGS.
trace() {
  REPORTS=$1 env -u MAKEFLAGS make -s -C "$root" demo-trace JAVA="$root/tests/fixtures/demo-trace/java" \
    JAR="$logs/benchmarks.jar" \
    TRACE="$logs/trace" > "$logs/make.log" 2>&1
}
window='t=  9.5 с  weight=0        83,429.5 нс/вызов
t= 10.0 с  weight=0           131.7 нс/вызов'
switch='>>> feature.weight -> 0'
# The demo starts with the weight 3 and switches it at 3 s and 6 s before the switch at 9 s
earlier="$switch
>>> feature.weight -> 3"
trace "$earlier
t=  9.0 с  weight=3        56,659.6 нс/вызов
$switch
$window" || { echo "FAIL  make demo-trace with a report on time: $(cat "$logs/make.log")"; exit 1; }
if ! head -2 "$logs/trace/summary.txt" | diff - <(printf '%s\n' "$window"); then
    echo "FAIL  the summary of make demo-trace starts with other lines: < printed, > expected"
    exit 1
fi
# A pause delays the report of 9.0 s, so the window that ends at 9.5 s is shorter.
# In the second case the report of 8.5 s comes so late that it shows 9.0 s, and the report before the switch is late.
for late in "t=  9.2 с  weight=3        56,659.6 нс/вызов" "t=  9.0 с  weight=3        56,524.8 нс/вызов
t=  9.2 с  weight=3        56,659.6 нс/вызов"; do
  if trace "$earlier
$late
$switch
$window"; then
      echo "FAIL  make demo-trace passes with a late report before the switch: $late"
      exit 1
  fi
  grep -q 'перед переключением веса на 0 нет отчёта на отметке 9,0 с' "$logs/make.log" \
    || { echo "FAIL  make demo-trace with a late report: $(cat "$logs/make.log")"; exit 1; }
done
echo "OK    make demo-trace keeps the window that ends at 9.5 s only after the report of 9.0 s"
# A late report after the switch leaves no report of 9.5 s or of 10.0 s, and the message names the missing one
for mark in 9,5 10,0; do
  case $mark in
    9,5) late=${window/t=  9.5 с/t=  9.6 с} ;;
    *) late=${window/t= 10.0 с/t= 10.1 с} ;;
  esac
  if trace "$earlier
t=  9.0 с  weight=3        56,659.6 нс/вызов
$switch
$late"; then
      echo "FAIL  make demo-trace passes without the report of $mark s"
      exit 1
  fi
  grep -qF "нет отчёта на отметке $mark с" "$logs/make.log" \
    || { echo "FAIL  make demo-trace without the report of $mark s: $(cat "$logs/make.log")"; exit 1; }
done
echo "OK    make demo-trace names a missing report of the window"
# After a pause the demo makes one switch for all the missed ones: here the first switch came only at 9 s
if trace "t=  9.0 с  weight=3        56,659.6 нс/вызов
$switch
$window"; then
    echo "FAIL  make demo-trace passes with one switch of the weight"
    exit 1
fi
grep -qF 'demo.txt: 0, а нужны 0, 3 и 0. Если демо приостанавливалось, повторите make demo-trace' "$logs/make.log" \
  || { echo "FAIL  make demo-trace with one switch of the weight: $(cat "$logs/make.log")"; exit 1; }
echo "OK    make demo-trace stops when the weight does not switch to 0, 3 and 0"
# A failed run of the demo shows the end of its log and names the files
if DEMO_FAILS=1 trace ''; then
    echo "FAIL  make demo-trace passes with a failing JVM"
    exit 1
fi
grep -qF 'Error: the stub of the JVM refuses to start' "$logs/make.log" \
  && grep -qF "выше конец $logs/trace/tiered.log, вывод демо в $logs/trace/demo.txt" "$logs/make.log" \
  || { echo "FAIL  make demo-trace hides the failure of the JVM: $(cat "$logs/make.log")"; exit 1; }
echo "OK    make demo-trace shows the end of the log of a failed demo"
