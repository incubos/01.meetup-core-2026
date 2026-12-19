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
# The log of the entry barrier has a line of the OSR version of scoreDynamic before the window and a line of an OSR
# version of main inside the window. A count of the window that takes the first line or a count that takes the second
# one differs from the expected count. The window takes the barrier lines from a millisecond before its first event
# to a millisecond after its last one: at each end the log has a line within that millisecond and a line less than a
# millisecond outside it.
# The tiered log has events of the interpreter in scoreDynamic 1.4 ms and 2.5 ms before the binding: only the first one
# belongs to the window. The timeline takes the notifications of main from the C1 code from a second before the
# binding to two seconds after it: at each end the log has a notification within 15 ms inside and one within 10 ms
# outside. The notification inside the start stands before the binding, so the count of the notifications after the
# binding skips it.
# Each case with a changed log changes one log of the fixtures. The first one takes from the tiered log the
# notification of main at 11.180 s, so two notifications stay in the two seconds after the binding and the summary
# counts the five events between them. Two events of the window stand before them and one after them, so a count over
# another span differs.
# The second case takes the notifications at 10.157 s and 11.180 s, so one notification stays and the summary says that
# it did not count the events. Each of the others breaks the compilation log in one way: it takes away the task of a
# compilation, the end of the last task or the end of a task that another task follows, or it puts a copy of a task
# without its end before the task. The script must stop and name the compilation.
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

# Copies the logs into a directory of their own and passes one of them through a command
changed() {
  local dir="$logs/$1" log=$2
  shift 2
  mkdir "$dir" && cp "$root"/tests/fixtures/demo-trace/*.log "$dir/" \
    && "$@" < "$root/tests/fixtures/demo-trace/$log" > "$dir/$log"
}
changed two-notices tiered.log \
  grep -vE '^11\.180000: \[loop level=3 \[meetup\.jit\.ToggleLiveDemo\.main\(' || exit 1
summary=$("$root/tools/demo-trace-summary.sh" "$logs/two-notices") \
  || { echo "FAIL  the summary script fails with two notifications of main after the binding"; exit 1; }
grep -qxF 'событий интерпретатора между первыми двумя уведомлениями main после привязки: 5' <<< "$summary" \
  || { echo "FAIL  the summary with two notifications of main after the binding: $summary"; exit 1; }
echo "OK    the summary counts the events between the only two notifications"
changed one-notice tiered.log \
  grep -vE '^(10\.157000|11\.180000): \[loop level=3 \[meetup\.jit\.ToggleLiveDemo\.main\(' || exit 1
summary=$("$root/tools/demo-trace-summary.sh" "$logs/one-notice") \
  || { echo "FAIL  the summary script fails with one notification of main after the binding"; exit 1; }
fewer='за две секунды после привязки в журнале меньше двух уведомлений main из кода C1:'
grep -qxF "$fewer события между ними не посчитаны" <<< "$summary" \
  || { echo "FAIL  the summary with one notification of main after the binding: $summary"; exit 1; }
echo "OK    the summary does not count the events between the notifications when the second one is missing"
for broken in "missing 251 0 0" "unfinished 310 1 0" "cut 309 1 0" "repeated 308 2 1"; do
  read -r name id opened closed <<< "$broken"
  case $name in
    missing) changed "$name" compilation.log sed "/<task compile_id='$id'/,/<\/task>/d" ;;
    unfinished | cut) changed "$name" compilation.log sed "/<task compile_id='$id'/,/<\/task>/{/<\/task>/d;}" ;;
    *) changed "$name" compilation.log sed "/<task compile_id='$id'/{N;p;}" ;;
  esac || exit 1
  if "$root/tools/demo-trace-summary.sh" "$logs/$name" > /dev/null 2> "$logs/$name.err"; then
      echo "FAIL  the summary script passes when the task of the compilation $id is $name"
      exit 1
  fi
  grep -qxF "В compilation.log элементов task с compile_id $id: открыто $opened, закрыто $closed. Нужен ровно один\
 полностью записанный элемент task" "$logs/$name.err" \
    || { echo "FAIL  the summary when the task of the compilation $id is $name: $(cat "$logs/$name.err")"; exit 1; }
done
echo "OK    the summary script stops when a compilation task is missing, has no end or follows its unfinished copy"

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
