#!/bin/bash
# Runs tools/xctrace-counts.sh with a stub of xcrun that records nothing and exports a table of given values.
# Needs jq, as the script does. Xcode is not needed.
set -u -o pipefail
# The settings of the script and of the stub come from the cases alone
unset VARIANTS LIMIT JAVA NO_TOOL OPTIONS RECORD_FAILS ITERATIONS MISSES CYCLES NAME_REF REF ROW HANG OUTLIVE before
script=$(cd "$(dirname "$0")/.." && pwd)/tools/xctrace-counts.sh
here=$(mktemp -d "${TMPDIR:-/tmp}/xctrace-counts-test.XXXXXX") || exit 1
# The stubs of probes that outlive the recorder are found by this directory of the traces
trap 'pkill -9 -f "build/xctrace-[a-z1-9]+\.[A-Za-z0-9]+/.*$(basename "$here")" 2> /dev/null; rm -rf "$here"' EXIT
mkdir -p "$here/stub" "$here/nopkill" "$here/bigdu" && cd "$here" || exit 1

cat > stub/xcrun << 'STUB'
#!/bin/bash
# A recording appends its mode and its command line to a file of calls and writes ten iterations per pass.
# It notes in a file of overlaps a probe that still runs when it starts.
# The export of a trace gives 100 cycles plus the passes of its recording and 9 cycles more by a reference,
# so it tells the traces apart. It gives references, as xctrace does. The variables of the tests change the behaviour.
[ "$1" = "--find" ] && exit "${NO_TOOL:-0}"
if [ "$5" = "--show-recording-options" ]; then
  options='{"CPU Counters": {}}'
  echo "${OPTIONS:-$options}"
  exit 0
fi
if [ "$2" = "export" ]; then
  [[ "$*" == *'table[@schema="MetricTable"]'* ]] || exit 1
  input=""
  for ((i = 1; i < $#; i++)); do
    next=$((i + 1))
    [ "${!i}" = "--input" ] && input=${!next}
  done
  passes=$(cat "$input.passes") || exit 1
  printf '<row><string id="1" fmt="x">x</string><string id="2" fmt="Cycles">x</string>'
  printf '<fixed-decimal id="3" fmt="100">%s</fixed-decimal></row>' "${CYCLES:-$((100 + passes))}"
  printf '<row><string ref="1"/><string id="4" fmt="%s">x</string>' "${MISSES:-L1D Cache Load Misses}"
  printf '<fixed-decimal id="5" fmt="7">7</fixed-decimal></row>'
  printf '<row><string ref="1"/><string id="6" fmt="Incorrectly-predicted Conditional Branches">x</string>'
  printf '<fixed-decimal id="7" fmt="9">9</fixed-decimal></row>'
  printf '<row><string ref="1"/><string ref="%s"/><fixed-decimal ref="%s"/></row>' "${NAME_REF:-2}" "${REF:-7}"
  printf '%s\n' "${ROW:-}"
  exit 0
fi
# A probe that the recording before this one left behind
pgrep -f "$(basename "$PWD") 120\$" > /dev/null && echo "$*" >> "$CALLS.overlap"
[[ "$*" == *"--template CPU Counters "* ]] || exit 1
for ((i = 1; i <= $#; i++)); do
  if [ "${!i}" = "--recording-options" ]; then
    next=$((i + 1))
    jq -r '."CPU Counters".selectedCountingMode | "\(.analysisMode) \(.countingMode)"' "${!next}" >> "$CALLS"
  fi
done
for ((i = 1; i <= $#; i++)); do
  [ "${!i}" = "--" ] && break
done
# The recorder launches the program only when --launch stands in front of the two dashes
launch=$((i - 1))
[ "${!launch}" = "--launch" ] || exit 1
# The path of java after the two dashes goes to a file of its own
java=$((i + 1))
echo "${!java}" >> "$CALLS.java"
echo "${*:i + 2}" | sed -e 's#build/xctrace-[a-z1-9]*\.[A-Za-z0-9]*/##' >> "$CALLS"
file=${!#}
passes_at=$(($# - 1))
echo "iterations ${ITERATIONS:-$((10 * ${!passes_at}))}" > "$file"
for ((i = 1; i < $#; i++)); do
  next=$((i + 1))
  if [ "${!i}" = "--output" ]; then
    echo "${!passes_at}" > "${!next}.passes"
    echo "${!next}" > "$CALLS.trace"
  fi
done
if [ -n "${HANG:-}" ]; then
  echo $$ > "$CALLS.pid"
  exec sleep 120
fi
if [ -n "${OUTLIVE:-}" ]; then
  launched=()
  after=0
  for argument in "$@"; do
    [ "$after" = 1 ] && launched+=("$argument")
    [ "$argument" = "--" ] && after=1
  done
  # A process with the command line of the probe, which names a file in the directory of the traces
  ( exec -a "${launched[*]} $(basename "$PWD")" sleep 120 ) > /dev/null 2>&1 &
  # The recording ends when the process has its command line
  for _ in {1..50}; do
    pgrep -f "$(basename "$PWD") 120\$" > /dev/null && exit "$(( ${#RECORD_FAILS} > 0 ))"
    sleep 0.1
  done
  echo "the process of the probe did not appear" > "$CALLS.broken"
  exit 1
fi
[ -z "${RECORD_FAILS:-}" ] || exit 1
STUB
printf '#!/bin/sh\nexit 0\n' > nopkill/pkill
cat > bigdu/du << 'DU'
#!/bin/sh
# The recorded trace is larger than 4 GB once the recorder has written its process ID
if [ -s "$CALLS.pid" ] && [ "$2" = "$(cat "$CALLS.trace")" ]; then
  printf '4000001\t%s\n' "$2"
else
  printf '0\t%s\n' "$2"
fi
DU
chmod +x stub/xcrun nopkill/pkill bigdu/du

fail() {
  echo "FAIL $1" >&2
  exit 1
}

# Runs the script with the stub. The first argument is the prefix of the names of the output files.
# The script gets the other arguments.
run() {
  local name=$1
  shift
  # A script that waits forever is ended after a minute, so the check of its exit code fails
  CALLS=$here/$name.calls PATH="${before:-}$here/stub:$PATH" \
    perl -e 'alarm 60; exec @ARGV' bash "$script" "$@" > "$name.out" 2> "$name.err"
  status=$?
  # The checks of a run whose stub could not prepare it would only report its consequences
  if [ -e "$name.calls.broken" ]; then
    fail "$name: $(cat "$name.calls.broken")"
  fi
}

# Checks that the last run succeeds with the whole standard output
prints() {
  local name=$1 expected=$2
  [ "$status" -eq 0 ] || fail "$name: exit code $status: $(cat "$name.err")"
  printf '%s\n' "$expected" | cmp -s - "$name.out" || fail "$name: out is $(cat "$name.out")"
}

# Checks the exit code of the last run and that its standard error names the reason
fails() {
  local name=$1 code=$2 reason=$3
  [ "$status" -eq "$code" ] || fail "$name: exit code $status, expected $code: $(cat "$name.err")"
  grep -qF -- "$reason" "$name.err" || fail "$name: no «${reason}» in $(cat "$name.err")"
}

# Checks that the last run refuses its arguments or its environment before a recording
refuses() {
  local name=$1 reason=$2
  fails "$name" 2 "$reason"
  [ ! -e "$name.calls" ] || fail "$name: a recording started"
}

# Whether the file names a process and that process ends within five seconds
gone() {
  local pid deadline=$((SECONDS + 5))
  pid=$(cat "$1") || return 1
  while kill -0 "$pid" 2> /dev/null; do
    if [ "$SECONDS" -ge "$deadline" ]; then
      kill -9 "$pid"
      return 1
    fi
    sleep 1
  done
}

row() {
  printf '  %-28s %12d iterations %14.0f cycles %14.0f %s' "$@"
}

run l1d l1d probe.jar 5
expected_rows=""
expected_calls=""
for variant in single neighbour-every-64 same-block neighbour step64; do
  expected_rows+="$(row "$variant" 50 114 7 'load misses')
"
  expected_calls+="bottleneck l1d_miss_sampling
-Xms2g -Xmx2g -cp probe.jar meetup.cpu.MissProbe $variant 5 $variant.iterations
"
done
prints l1d "${expected_rows%?}"
[ "$(cat l1d.calls)" = "${expected_calls%?}" ] || fail "l1d: calls $(cat l1d.calls)"

run branches branches probe.jar 5
expected_rows=""
expected_calls=""
for variant in branch-random branch-sorted cmov-random cmov-sorted; do
  flag=""
  [ "${variant%-*}" = branch ] && flag="-XX:ConditionalMoveLimit=0 "
  for passes in 5 10; do
    expected_rows+="$(row "$variant" $((10 * passes)) $((109 + passes)) 9 'branch misses')
"
    expected_calls+="bottleneck discarded_sampling
-Xms1g -Xmx1g ${flag}-cp probe.jar meetup.memory.BranchProbe ${variant#*-} $passes $variant-$passes.iterations
"
  done
done
prints branches "${expected_rows%?}"
[ "$(cat branches.calls)" = "${expected_calls%?}" ] || fail "branches: calls $(cat branches.calls)"

# The recorder launches the JVM that JAVA names
mkdir "jdk 25"
printf '#!/bin/sh\nexit 0\n' > "jdk 25/java"
chmod +x "jdk 25/java"
JAVA="$here/jdk 25/java" VARIANTS=single run own-java l1d probe.jar 5
[ "$status" -eq 0 ] || fail "own-java: exit code $status: $(cat own-java.err)"
[ "$(cat own-java.calls.java)" = "$here/jdk 25/java" ] || fail "own-java: the recorder got $(cat own-java.calls.java)"

# Without a number of passes the script asks for 400 passes of l1d and for 2000 and 4000 passes of branches
run l1d-passes l1d probe.jar
[ "$status" -eq 0 ] || fail "l1d-passes: exit code $status"
[ "$(grep -c ' 400 ' l1d-passes.calls)" -eq 5 ] || fail "l1d-passes: calls $(cat l1d-passes.calls)"
VARIANTS=branch-sorted run branches-passes branches probe.jar
[ "$status" -eq 0 ] || fail "branches-passes: exit code $status"
[ "$(grep -o 'sorted [0-9]*' branches-passes.calls | tr '\n' ' ')" = "sorted 2000 sorted 4000 " ] \
  || fail "branches-passes: calls $(cat branches-passes.calls)"
VARIANTS=branch-reversed run unknown-variant branches probe.jar 5
refuses unknown-variant "branch-reversed"
VARIANTS="single step64 single" run repeated-variant l1d probe.jar 5
refuses repeated-variant "дважды: single"
VARIANTS=single/x run unknown-miss-variant l1d probe.jar 5
refuses unknown-miss-variant "single/x"
for variant in step64 chain chain-neighbour chain-neighbour-every-64; do
  VARIANTS=$variant run "$variant" l1d probe.jar 5
  [ "$status" -eq 0 ] || fail "$variant: exit code $status"
  [ "$(cat "$variant.calls")" = "bottleneck l1d_miss_sampling
-Xms2g -Xmx2g -cp probe.jar meetup.cpu.MissProbe $variant 5 $variant.iterations" ] \
    || fail "$variant: calls $(cat "$variant.calls")"
done
VARIANTS="   " run blank-variants branches probe.jar 5
refuses blank-variants "VARIANTS"
run unknown-mode caches probe.jar 5
refuses unknown-mode "Использование"
run no-jar branches
refuses no-jar "Использование"
run extra-argument branches probe.jar 5 10
refuses extra-argument "Использование"
# The second run of a variant of branches makes twice as many passes, so the limit is half of the largest int
run too-many-passes branches probe.jar 1073741824
refuses too-many-passes "1073741823"
run no-passes l1d probe.jar 0
refuses no-passes "проходов"
VARIANTS=branch-sorted run most-passes branches probe.jar 1073741823
[ "$status" -eq 0 ] || fail "most-passes: exit code $status"
[ "$(grep -o 'sorted [0-9]*' most-passes.calls | tr '\n' ' ')" = "sorted 1073741823 sorted 2147483646 " ] \
  || fail "most-passes: calls $(cat most-passes.calls)"
VARIANTS=single run most-l1d l1d probe.jar 2147483647
[ "$status" -eq 0 ] || fail "most-l1d: exit code $status"
[ "$(grep -c ' 2147483647 ' most-l1d.calls)" -eq 1 ] || fail "most-l1d: calls $(cat most-l1d.calls)"
LIMIT=0 run no-limit l1d probe.jar 5
refuses no-limit "LIMIT"

NO_TOOL=1 run no-tool l1d probe.jar 5
refuses no-tool "xctrace"
OPTIONS=broken run broken-options l1d probe.jar 5
[ "$status" -eq 1 ] || fail "broken-options: exit code $status"
[ ! -e broken-options.calls ] || fail "broken-options: a recording started"
RECORD_FAILS=1 VARIANTS=single run record-fails l1d probe.jar 5
fails record-fails 1 "single.log"
RECORD_FAILS=1 OUTLIVE=1 VARIANTS=single run record-fails-outlived l1d probe.jar 5
fails record-fails-outlived 1 "single.log"
pgrep -f "$(basename "$here")" > /dev/null && fail "record-fails-outlived: the probe still runs"
ITERATIONS=0 VARIANTS=single run no-iterations l1d probe.jar 5
fails no-iterations 1 "итераций запуска single"
MISSES="L2 Cache Misses" VARIANTS=single run no-metric l1d probe.jar 5
fails no-metric 1 "L1D Cache Load Misses для single"
CYCLES=0 REF=3 VARIANTS=single run no-cycles l1d probe.jar 5
fails no-cycles 1 "Cycles равна нулю"

NAME_REF=99 VARIANTS=single run lost-name l1d probe.jar 5
fails lost-name 1 "неизвестную строку 99"
REF=99 VARIANTS=single run lost-reference l1d probe.jar 5
fails lost-reference 1 "неизвестное значение 99"
ROW='<row><string ref="1"/><string ref="2"/><sentinel/></row>' VARIANTS=single run no-value l1d probe.jar 5
fails no-value 1 "без значения"
ROW='<row><string ref="1"/><fixed-decimal ref="3"/></row>' VARIANTS=single run no-name l1d probe.jar 5
fails no-name 1 "без имени метрики"

HANG=1 LIMIT=1 VARIANTS=single run watchdog l1d probe.jar 5
# The recorder is checked first: gone stops one that still runs, and a failed check ends the test
gone watchdog.calls.pid || fail "watchdog: the recorder did not start or still runs: $(cat watchdog.err)"
fails watchdog 1 "дольше 1 с"
before="$here/bigdu:" HANG=1 VARIANTS=single run large-trace l1d probe.jar 5
gone large-trace.calls.pid || fail "large-trace: the recorder did not start or still runs: $(cat large-trace.err)"
fails large-trace 1 "больше 4 ГБ"

OUTLIVE=1 VARIANTS=single run outlived l1d probe.jar 5
[ "$status" -eq 0 ] || fail "outlived: the script does not stop the probe, exit code $status: $(cat outlived.err)"
pgrep -f "$(basename "$here")" > /dev/null && fail "outlived: the probe still runs"
OUTLIVE=1 VARIANTS="single step64" run outlived-twice l1d probe.jar 5
[ "$status" -eq 0 ] || fail "outlived-twice: exit code $status: $(cat outlived-twice.err)"
[ ! -e outlived-twice.calls.overlap ] || fail "outlived-twice: a recording started next to the probe of the one before"

before="$here/nopkill:" OUTLIVE=1 VARIANTS=single run unstoppable l1d probe.jar 5
fails unstoppable 1 "pkill -9 -f 'meetup\\.cpu\\.MissProbe"

echo "xctrace-counts.sh проходит все проверки"
