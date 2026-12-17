#!/bin/bash
# Runs tools/xctrace-counts.sh with a stub of xcrun that records nothing and exports a table of given values.
# Needs jq, as the script does. Xcode is not needed.
set -u -o pipefail
# The settings of the script and of the stub come from the cases alone
unset VARIANTS LIMIT JAVA NO_TOOL OPTIONS RECORD_FAILS ITERATIONS MISSES CYCLES NAME_REF REF ROW HANG OUTLIVE
unset END_AT_CHECK INTERRUPT TOC_PID TOC_FAIL TABLE_FAIL OPTIONS_FAIL before
script=$(cd "$(dirname "$0")/.." && pwd)/tools/xctrace-counts.sh
here=$(mktemp -d "${TMPDIR:-/tmp}/xctrace-counts-test.XXXXXX") || exit 1
# The stubs of probes that outlive the recorder are found by this directory of the traces
trap 'pkill -9 -f "build/xctrace-[a-z1-9]+\.[A-Za-z0-9]+/.*$(basename "$here")" 2> /dev/null; rm -rf "$here"' EXIT
mkdir -p "$here/stub" "$here/nopkill" "$here/bigdu" "$here/slowdu" && cd "$here" || exit 1

cat > stub/xcrun << 'STUB'
#!/bin/bash
# The stub logs the counting mode and the arguments passed to Java for each recording.
# It writes the same two fields as WeightProbe but counts ten iterations per pass by default.
# It notes in a file of overlaps a probe that still runs when it starts.
# The stub saves the pass count and the probe PID beside each trace for use during export.
# Like xctrace, it uses references for repeated XML elements.
[ "$1" = "--find" ] && exit "${NO_TOOL:-0}"
# Save the reason so the test can report it even when the script redirects stderr
reject() {
  echo "$1" > "$CALLS.broken"
  exit 1
}
if [ "$#" -eq 5 ] && [ "$1" = xctrace ] && [ "$2" = record ] && [ "$3" = --template ] && [ "$4" = "CPU Counters" ] \
  && [ "$5" = --show-recording-options ]; then
  options='{"CPU Counters": {}}'
  echo "${OPTIONS:-$options}"
  # With OPTIONS_FAIL the stub prints the options before reporting an error
  if [ -n "${OPTIONS_FAIL:-}" ]; then
    echo "The stub failed to show the recording options" >&2
    exit 1
  fi
  exit 0
fi
[ "$1" = xctrace ] || reject "Expected xctrace, got «$1»"
if [ "$2" = "export" ]; then
  input=""
  xpath=""
  for ((i = 1; i < $#; i++)); do
    next=$((i + 1))
    [ "${!i}" = "--input" ] && input=${!next}
    [ "${!i}" = "--xpath" ] && xpath=${!next}
  done
  passes=$(cat "$input.passes") || reject "Expected --input to name a recorded trace, got «$input»"
  pid=$(cat "$input.pid") || reject "Could not read the probe PID from $input.pid"
  # The stub identifies the probe as the launched process in the table of contents. TOC_PID overrides the PID.
  # An empty value omits the launched process.
  # The stub always lists the probe under <processes> without type="launched", as xctrace does.
  # With TOC_FAIL the stub prints the table of contents before reporting an error.
  if [ "$#" -eq 5 ] && [ "$3" = --input ] && [ "$5" = --toc ]; then
    toc_pid=${TOC_PID-$pid}
    printf '<trace-toc><run number="1"><info><processes><process name="kernel" pid="0"/>'
    printf '<process name="java" pid="%s"/>' "${toc_pid:-$pid}"
    printf '</processes><target>'
    [ -z "$toc_pid" ] || printf '<process type="launched" return-exit-status="0" name="java" pid="%s"/>' "$toc_pid"
    printf '</target></info></run></trace-toc>\n'
    if [ -n "${TOC_FAIL:-}" ]; then
      echo "The stub failed to export the table of contents" >&2
      exit 1
    fi
    exit 0
  fi
  if [ "$xpath" = '/trace-toc/run[@number="1"]/data/table[@schema="counters-profile"]' ]; then
    # On performance cores, the stub reports one sample for worker before four samples for main on two cores.
    # The sample for worker has more cycles than any sample for main but fewer than their sum.
    printf '<row><thread id="2" fmt="worker (0x2) (java, pid: %s)"><tid id="3" fmt="0x2">2</tid></thread>' "$pid"
    printf '<core id="4" fmt="CPU 4 (S Core)">4</core>'
    printf '<pmc-events id="5" fmt="x">%s 5000 5000 5000 5000 5000</pmc-events></row>' "$((150 + passes))"
    # The first sample for main identifies the thread but has no counters
    printf '<row><thread id="6" fmt="main (0x1) (java, pid: %s)"><tid id="7" fmt="0x1">1</tid></thread>' "$pid"
    printf '<sentinel/></row>'
    printf '<row><thread ref="6"/><core ref="4"/>'
    printf '<pmc-events id="8" fmt="x">%s 20 3 4 5 6</pmc-events></row>' "$((100 + passes))"
    # The kernel sample separates the counters for main from the reference to those counters.
    # It also defines a second performance core, and the next sample for main refers to that core.
    printf '<row><thread id="9" fmt="idle (0x3) (kernel, pid: 0)"><tid id="10" fmt="0x3">3</tid></thread>'
    printf '<core id="14" fmt="CPU 5 (S Core)">5</core>'
    printf '<pmc-events id="11" fmt="x">70 70 70 70 70 70</pmc-events></row>'
    printf '<row><thread ref="6"/><core ref="14"/><pmc-events ref="8"/></row>'
    # The first sample for main on an efficiency core defines the core. The next refers to it by ID.
    printf '<row><thread ref="6"/><core id="12" fmt="CPU 0 (E Core)">0</core>'
    printf '<pmc-events id="13" fmt="x">10 10 10 10 10 10</pmc-events></row>'
    printf '<row><thread ref="6"/><core ref="12"/><pmc-events ref="13"/></row>'
    # The script skips the kernel and E-core samples but needs their counters for the next two rows
    printf '<row><thread ref="6"/><core ref="14"/><pmc-events ref="11"/></row>'
    printf '<row><thread ref="6"/><core ref="4"/><pmc-events ref="13"/></row>'
    # The other Java processes have the probe PID as a prefix and as a suffix, respectively
    counts='<pmc-events id="15" fmt="x">9000 9000 9000 9000 9000 9000</pmc-events>'
    for other in "${pid}0" "1${pid}"; do
      printf '<row><thread id="%s" fmt="main (0x1) (java, pid: %s)"><tid id="%s" fmt="0x1">1</tid></thread>' \
        "$other" "$other" "$((other + 1000))"
      printf '<core ref="4"/>%s</row>' "$counts"
      counts='<pmc-events ref="15"/>'
    done
    printf '%s\n' "${ROW:-}"
    # With TABLE_FAIL the stub prints the rows before reporting an error
    if [ -n "${TABLE_FAIL:-}" ]; then
      echo "The stub failed to export the counters" >&2
      exit 1
    fi
    exit 0
  fi
  [ "$xpath" = '/trace-toc/run[@number="1"]/data/table[@schema="MetricTable"]' ] || reject "Unexpected XPath: $xpath"
  printf '<row><string id="1" fmt="x">x</string><string id="2" fmt="Cycles">x</string>'
  printf '<fixed-decimal id="3" fmt="100">%s</fixed-decimal></row>' "${CYCLES:-$((100 + passes))}"
  printf '<row><string ref="1"/><string id="4" fmt="%s">x</string>' "${MISSES:-L1D Cache Load Misses}"
  printf '<fixed-decimal id="5" fmt="7">7</fixed-decimal></row>'
  printf '<row><string ref="1"/><string id="6" fmt="Incorrectly-predicted Conditional Branches">x</string>'
  printf '<fixed-decimal id="7" fmt="9">9</fixed-decimal></row>'
  printf '<row><string ref="1"/><string ref="%s"/><fixed-decimal ref="%s"/></row>' "${NAME_REF:-2}" "${REF:-7}"
  printf '%s\n' "${ROW:-}"
  # With TABLE_FAIL the stub prints the metrics before reporting an error
  if [ -n "${TABLE_FAIL:-}" ]; then
    echo "The stub failed to export the metrics" >&2
    exit 1
  fi
  exit 0
fi
# A probe that the recording before this one left behind
pgrep -f "$(basename "$PWD") 120\$" > /dev/null && echo "$*" >> "$CALLS.overlap"
[ "$2" = record ] || reject "Expected the command record or export, got «$2»"
template=""
prompt=""
for ((i = 1; i < $#; i++)); do
  next=$((i + 1))
  [ "${!i}" = "--template" ] && template=${!next}
  [ "${!i}" = "--no-prompt" ] && prompt=off
done
[ "$template" = "CPU Counters" ] || reject "Expected the CPU Counters template, got «$template»"
[ "$prompt" = off ] || reject "Expected --no-prompt in xctrace record, got «$*»"
for ((i = 1; i <= $#; i++)); do
  if [ "${!i}" = "--recording-options" ]; then
    next=$((i + 1))
    # In weights mode the stub logs the configuration type and the event count for each run.
    # For the first run, the stub writes '--- archive' before each decoded archive.
    configuration=$(jq -r '."CPU Counters" | if .configurationType
      then "\(.configurationType | tojson) \(.allEventsAndFormulas | length) events"
      else .selectedCountingMode | "\(.analysisMode) \(.countingMode)" end' "${!next}") \
      || reject "Could not read the recording options from ${!next}"
    echo "$configuration" >> "$CALLS"
    if [ ! -e "$CALLS.archives" ]; then
      archives=$(jq -r '."CPU Counters".allEventsAndFormulas // [] | .[]' "${!next}") \
        || reject "Could not read the event archives from ${!next}"
      for archive in $archives; do
        echo '--- archive'
        printf '%s' "$archive" | base64 -d || reject "Could not decode the event archive: $archive"
      done > "$CALLS.archives"
    fi
  fi
done
for ((i = 1; i <= $#; i++)); do
  [ "${!i}" = "--" ] && break
done
# The recorder launches the program only when --launch stands in front of the two dashes
launch=$((i - 1))
[ "${!launch}" = "--launch" ] || reject "Expected --launch in front of the two dashes, got «${!launch}»"
# The path of java after the two dashes goes to a file of its own
java=$((i + 1))
echo "${!java}" >> "$CALLS.java"
# The stub escapes spaces with printf %q to show where each argument ends in the log
printf -v line '%q ' "${@:i + 2}"
echo "${line% }" | sed -e 's#build/xctrace-[a-z1-9]*\.[A-Za-z0-9]*/##' >> "$CALLS"
file=${!#}
passes_at=$(($# - 1))
printf 'iterations %s\nsum 7\n' "${ITERATIONS:-$((10 * ${!passes_at}))}" > "$file"
for ((i = 1; i < $#; i++)); do
  next=$((i + 1))
  if [ "${!i}" = "--output" ]; then
    trace=${!next}
    echo "${!passes_at}" > "$trace.passes"
    # Give completed recordings distinct probe PIDs so the test can detect reuse of a PID from another trace
    echo $((40 + 10 * $(wc -l < "$CALLS.java"))) > "$trace.pid"
  fi
done
if [ -n "${OUTLIVE:-}" ]; then
  launched=()
  after=0
  for argument in "$@"; do
    [ "$after" = 1 ] && launched+=("$argument")
    [ "$argument" = "--" ] && after=1
  done
  # A process with the command line of the probe, which names a file in the directory of the traces
  ( exec -a "${launched[*]} $(basename "$PWD")" sleep 120 ) > /dev/null 2>&1 &
  # The stub waits until pgrep can find the probe that it started
  seen=""
  for _ in {1..50}; do
    pgrep -f "$(basename "$PWD") 120\$" > /dev/null && seen=1 && break
    sleep 0.1
  done
  if [ -z "$seen" ]; then
    echo "pgrep did not find the command line of the probe" > "$CALLS.broken"
    exit 1
  fi
fi
# With INTERRUPT the stub sends SIGTERM to the script while the probe is running
[ -z "${INTERRUPT:-}" ] || kill -TERM "$PPID"
# With HANG=all the stub blocks in every recording. With HANG=N it blocks only in the first recording with N passes.
if [ "${HANG:-}" = all ] || { [ "${HANG:-}" = "${!passes_at}" ] && [ ! -e "$CALLS.pid" ]; }; then
  # The stub changes the iteration count, the pass count and the PID to expose reads from the stopped recording
  echo "iterations 1" > "$file"
  echo 1000 > "$trace.passes"
  echo 48 > "$trace.pid"
  echo $$ >> "$CALLS.pid"
  # The stub of du reports a large trace only after the recorder has written its process ID
  echo "$trace" > "$CALLS.hung"
  exec sleep 120
fi
if [ -n "${END_AT_CHECK:-}" ]; then
  # The recorder waits for du to start measuring. The du stub waits for the recorder to exit before it gives the size.
  echo $$ > "$CALLS.recorder"
  for _ in {1..100}; do
    [ -e "$CALLS.measuring" ] && break
    sleep 0.1
  done
  [ -e "$CALLS.measuring" ] || echo "du did not start while the recorder ran" > "$CALLS.broken"
fi
[ -z "${RECORD_FAILS:-}" ] || exit 1
STUB
printf '#!/bin/sh\nexit 0\n' > nopkill/pkill
cat > bigdu/du << 'DU'
#!/bin/sh
# The du stub reports more than 4 GB for the recording that hangs
if [ "$2" = "$(cat "$CALLS.hung" 2> /dev/null)" ]; then
  printf '4000001\t%s\n' "$2"
else
  printf '0\t%s\n' "$2"
fi
DU
cat > slowdu/du << 'DU'
#!/bin/sh
# Marks the start of its check, waits for the end of the recorder and then gives a size larger than 4 GB
: > "$CALLS.measuring"
tries=0
while [ ! -s "$CALLS.recorder" ] || kill -0 "$(cat "$CALLS.recorder")" 2> /dev/null; do
  tries=$((tries + 1))
  if [ "$tries" -gt 100 ]; then
    if [ -s "$CALLS.recorder" ]; then
      echo "the recorder $(cat "$CALLS.recorder") did not end while du waited" > "$CALLS.broken"
    else
      echo "the recorder did not write its process ID while du waited" > "$CALLS.broken"
    fi
    break
  fi
  sleep 0.1
done
printf '4000001\t%s\n' "$2"
DU
chmod +x stub/xcrun nopkill/pkill bigdu/du slowdu/du

fail() {
  echo "FAIL $1" >&2
  exit 1
}

# Runs the script with the stub. The first argument is the prefix of the names of the output files.
# The script gets the other arguments.
run() {
  local name=$1
  shift
  # The alarm stops a hung script after a minute, so the check of its exit code fails.
  # Bash reports a script that a signal stopped. The group drops this report and keeps the diagnostics of the script.
  {
    CALLS=$here/$name.calls PATH="${before:-}$here/stub:$PATH" \
      perl -e 'alarm 60; exec @ARGV' bash "$script" "$@" > "$name.out" 2> "$name.err"
  } 2> /dev/null
  status=$?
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

# Succeeds when every process named in the file ends, with five seconds for all of them.
# Otherwise gone writes what it found to the standard error.
# On timeout gone sends SIGKILL to a process that still runs only if its command line is sleep 120:
# a stub of the recorder hangs with this command line.
gone() {
  local pid pids command left=0 deadline=$((SECONDS + 5))
  if ! pids=$(cat "$1" 2> /dev/null) || [ -z "$pids" ]; then
    echo "$1 names no recorder" >&2
    return 1
  fi
  for pid in $pids; do
    while kill -0 "$pid" 2> /dev/null; do
      if [ "$SECONDS" -ge "$deadline" ]; then
        command=$(ps -o command= -p "$pid")
        echo "the process $pid of $1 still runs: $command" >&2
        [ "$command" = "sleep 120" ] && kill -9 "$pid"
        left=1
        break
      fi
      sleep 1
    done
  done
  [ "$left" -eq 0 ]
}

# Checks whether the recorder exited after the watchdog sent SIGKILL
stopped() {
  local name=$1 recorder=$2
  gone "$name.calls.pid" || fail "$name: could not confirm that $recorder exited. Script stderr: $(cat "$name.err")"
}

# Checks how many recordings the last run started
recorded() {
  local name=$1 expected=$2 found=0
  # A run without a file of calls started no recording
  [ ! -e "$name.calls" ] || found=$(grep -c 'Probe ' "$name.calls")
  [ "$found" = "$expected" ] || fail "$name: $found recordings instead of $expected: $(cat "$name.calls" 2> /dev/null)"
}

# Prints the row that the script must give for a recording with this number of passes.
# The stub exports 100 cycles plus one per pass and 9 cycles more by a reference, hence 109.
measured() {
  local variant=$1 passes=$2 events=$3 column=$4
  printf '  %-28s %12d iterations %14.0f cycles %14.0f %s' \
    "$variant" $((10 * passes)) $((109 + passes)) "$events" "$column"
}

run l1d l1d probe.jar 5
expected_rows=""
expected_calls=""
for variant in single neighbour-every-64 same-block neighbour step64; do
  expected_rows+="$(measured "$variant" 5 7 'load misses')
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
    expected_rows+="$(measured "$variant" "$passes" 9 'branch misses')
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

# Formats the expected row for a variant, a pass count and six counter totals
weighed() {
  local variant=$1 passes=$2
  printf '  %-28s %12d iterations %14.0f cycles %14.0f instructions %14.0f uops' \
    "$variant" $((10 * passes)) "$3" "$4" "$5"
  printf ' %14.0f cycles stalled at dispatch %14.0f branch misses %14.0f L1D load misses' "$6" "$7" "$8"
}

# For main, two samples share the same counts. The other two reuse counts from rows the script skips.
main_row() {
  local referred=$((70 + 10))
  weighed "$1" "$2" $((2 * (100 + $2) + referred)) $((2 * 20 + referred)) $((2 * 3 + referred)) \
    $((2 * 4 + referred)) $((2 * 5 + referred)) $((2 * 6 + referred))
}

first=5
second=$((2 * first))
VARIANTS="field-3 static-13" run weights-selected-variants weights probe.jar "$first"
configured='{"manual":{}} 6 events'
expected_rows=""
expected_calls=""
for variant in field-3 static-13; do
  # printf %q in the stub escapes the comma and the asterisk
  flags="-Dfeature.weight=${variant#*-} -XX:CompileCommand=quiet"
  flags+=" -XX:CompileCommand=dontinline\,meetup.jit.Scoring::score\*"
  for passes in "$first" "$second"; do
    expected_rows+="$(main_row "$variant" "$passes")
"
    expected_calls+="$configured
-Xms1g -Xmx1g $flags -cp probe.jar meetup.jit.WeightProbe ${variant%-*} $passes $variant-$passes.iterations
"
  done
done
prints weights-selected-variants "${expected_rows%?}"
calls=$(cat weights-selected-variants.calls)
[ "$calls" = "${expected_calls%?}" ] \
  || fail "weights-selected-variants: expected the calls ${expected_calls%?}, got $calls"
for event in FIXED_CYCLES FIXED_INSTRUCTIONS RETIRE_UOP MAP_STALL_DISPATCH BRANCH_MISPRED_NONSPEC \
    L1D_CACHE_MISS_LD_NONSPEC; do
  echo '--- archive'
  cat << ARCHIVE
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>\$archiver</key><string>NSKeyedArchiver</string>
<key>\$version</key><integer>100000</integer>
<key>\$top</key><dict><key>root</key><dict><key>CF\$UID</key><integer>1</integer></dict></dict>
<key>\$objects</key><array>
<string>\$null</string>
<dict>
<key>\$class</key><dict><key>CF\$UID</key><integer>3</integer></dict>
<key>_displayName</key><dict><key>CF\$UID</key><integer>2</integer></dict>
<key>_aliasOrMnemonic</key><dict><key>CF\$UID</key><integer>2</integer></dict>
<key>_mnemonic</key><dict><key>CF\$UID</key><integer>2</integer></dict>
<key>_explanation</key><dict><key>CF\$UID</key><integer>0</integer></dict>
<key>_formulaText</key><dict><key>CF\$UID</key><integer>0</integer></dict>
<key>_formulaEvaluator</key><dict><key>CF\$UID</key><integer>0</integer></dict>
<key>_beingEdited</key><false/>
</dict>
<string>$event</string>
<dict>
<key>\$classname</key><string>XRCountersSetupEventOrFormula</string>
<key>\$classes</key><array><string>XRCountersSetupEventOrFormula</string><string>NSObject</string></array>
</dict>
</array>
</dict></plist>
ARCHIVE
done > expected.archives
diff -u expected.archives weights-selected-variants.calls.archives \
  || fail "weights-selected-variants: the event archives differ from the expected XML. See the differences above."

# The last sample comes from main, but worker has more cycles on performance cores.
# Main has more cycles than worker when the samples on efficiency cores count as well.
extra_rows='<row><thread ref="2"/><core ref="4"/><pmc-events id="20" fmt="x">200 1 1 1 1 1</pmc-events></row>'
extra_rows+='<row><thread ref="6"/><core ref="4"/><pmc-events id="21" fmt="x">51 1 1 1 1 1</pmc-events></row>'
ROW=$extra_rows VARIANTS=static-3 run worker-busiest weights probe.jar "$first"
extra=$((5000 + 1))
prints worker-busiest "$(weighed static-3 "$first" $((150 + first + 200)) "$extra" "$extra" "$extra" "$extra" "$extra")
$(weighed static-3 "$second" $((150 + second + 200)) "$extra" "$extra" "$extra" "$extra" "$extra")"

# The watchdog stops the first attempt at ten passes. The second row must come from the retry.
before="$here/bigdu:" HANG=$second VARIANTS=static-3 run weights-retry weights probe.jar "$first"
stopped weights-retry "the recorder for ten passes"
prints weights-retry "$(main_row static-3 "$first")
$(main_row static-3 "$second")"
arguments="-Xms1g -Xmx1g -Dfeature.weight=3 -XX:CompileCommand=quiet"
arguments+=" -XX:CompileCommand=dontinline\,meetup.jit.Scoring::score\* -cp probe.jar meetup.jit.WeightProbe static"
expected_calls="$configured
$arguments $first static-3-$first.iterations
$configured
$arguments $second static-3-$second.iterations
$configured
$arguments $second static-3-$second.retry.iterations"
[ "$(cat weights-retry.calls)" = "$expected_calls" ] \
  || fail "weights-retry: expected the calls $expected_calls, got $(cat weights-retry.calls)"

# Prints the weight, the mode and the pass count of each run that the stub logged
weight_runs() {
  sed -n 's/.*feature\.\(weight=[0-9]*\) .*Probe \([a-z]* [0-9]*\) .*/\1 \2/p' "$1.calls"
}
run weights-default-passes weights probe.jar
default=2000000
expected_rows=""
expected_runs=""
for variant in field-3 static-1 static-2 static-3 static-5 static-7 static-9 static-11 static-13; do
  expected_rows+="$(main_row "$variant" "$default")
$(main_row "$variant" $((2 * default)))
"
  expected_runs+="weight=${variant#*-} ${variant%-*} $default
weight=${variant#*-} ${variant%-*} $((2 * default))
"
done
prints weights-default-passes "${expected_rows%?}"
runs=$(weight_runs weights-default-passes)
[ "$runs" = "${expected_runs%?}" ] || fail "weights-default-passes: expected runs ${expected_runs%?}, got $runs"
# The script must use the same defaults whether VARIANTS is empty or unset
VARIANTS= run weights-empty-variants weights probe.jar
prints weights-empty-variants "${expected_rows%?}"
runs=$(weight_runs weights-empty-variants)
[ "$runs" = "${expected_runs%?}" ] || fail "weights-empty-variants: expected runs ${expected_runs%?}, got $runs"
# The script uses VARIANTS even when the caller omits the number of passes
VARIANTS=static-3 run weights-variant-default-passes weights probe.jar
prints weights-variant-default-passes "$(main_row static-3 "$default")
$(main_row static-3 $((2 * default)))"
# Doubling the pass count must not overflow a Java int
most=$((2147483647 / 2))
VARIANTS=static-3 run weights-most-passes weights probe.jar "$most"
prints weights-most-passes "$(main_row static-3 "$most")
$(main_row static-3 $((2 * most)))"
VARIANTS=static-3 run weights-too-many-passes weights probe.jar $((most + 1))
refuses weights-too-many-passes "$most"
VARIANTS=static-4 run weights-unknown-variant weights probe.jar 5
refuses weights-unknown-variant "static-4"

# The script rejects failed exports, unresolved references, a wrong number of counter values
# and recordings without matching samples
VARIANTS=static-3 run weights-valid-references weights probe.jar "$first"
prints weights-valid-references "$(main_row static-3 "$first")
$(main_row static-3 "$second")"
ROW='<row><thread ref="99"/></row>' VARIANTS=static-3 run lost-thread weights probe.jar 5
fails lost-thread 1 "не найден элемент thread с id=99"
ROW='<row><thread ref="2"/><core ref="99"/></row>' VARIANTS=static-3 run lost-core weights probe.jar 5
fails lost-core 1 "не найден элемент core с id=99"
ROW='<row><thread ref="2"/><core ref="4"/><pmc-events ref="99"/></row>' VARIANTS=static-3 run lost-counts weights \
  probe.jar 5
fails lost-counts 1 "не найден элемент pmc-events с id=99"
ROW='<row><thread ref="2"/><core ref="4"/><pmc-events id="20" fmt="x">1 2 3 4 5</pmc-events></row>' \
  VARIANTS=static-3 run short-counts weights probe.jar 5
fails short-counts 1 "ожидалось значений счётчиков: 6, получено: 5"
ROW='<row><thread ref="2"/><core ref="4"/><pmc-events id="20" fmt="x">1 2 3 4 5 6 7</pmc-events></row>' \
  VARIANTS=static-3 run long-counts weights probe.jar 5
fails long-counts 1 "ожидалось значений счётчиков: 6, получено: 7"
other_pid=49
no_samples="Запуск static-3-$first: не удалось прочитать счётчики:"
no_samples+=" нет выборок со счётчиками для процесса с PID $other_pid на производительных ядрах"
TOC_PID=$other_pid VARIANTS=static-3 run no-samples weights probe.jar "$first"
fails no-samples 1 "$no_samples"

# Prints one sample for PID $other_pid on the requested core. All six counters read 10.
other_sample() {
  printf '<row><thread id="30" fmt="main (0x1) (java, pid: %s)"><tid id="31" fmt="0x1">1</tid></thread>' "$other_pid"
  printf '<core ref="%s"/><pmc-events ref="13"/></row>' "$1"
}

# The two cases differ in the core ID: 4 for CPU 4 (S Core) and 12 for CPU 0 (E Core)
ROW=$(other_sample 4) TOC_PID=$other_pid VARIANTS=static-3 run p-core-samples weights probe.jar "$first"
prints p-core-samples "$(weighed static-3 "$first" 10 10 10 10 10 10)
$(weighed static-3 "$second" 10 10 10 10 10 10)"
ROW=$(other_sample 12) TOC_PID=$other_pid VARIANTS=static-3 run e-core-samples weights probe.jar "$first"
fails e-core-samples 1 "$no_samples"
TOC_PID= VARIANTS=static-3 run no-launched weights probe.jar "$first"
fails no-launched 1 "Запуск static-3-$first: не удалось найти PID запущенного процесса"

# Checks that the script printed no rows and named the log containing the export error
exported() {
  local name=$1 error=$2 log
  [ ! -s "$name.out" ] || fail "$name: expected no rows after the failed export, got $(cat "$name.out")"
  log=$(grep -o '[^ ]*\.export\.log' "$name.err") \
    || fail "$name: expected the path of the export log in the message, got $(cat "$name.err")"
  grep -qF -- "$error" "$log" || fail "$name: expected «$error» in $log, got $(cat "$log")"
}
TOC_FAIL=1 VARIANTS=static-3 run toc-fails weights probe.jar "$first"
fails toc-fails 1 "Запуск static-3-$first: не удалось выгрузить оглавление трассы"
exported toc-fails "The stub failed to export the table of contents"
TABLE_FAIL=1 VARIANTS=static-3 run table-fails weights probe.jar "$first"
fails table-fails 1 "Запуск static-3-$first: не удалось выгрузить таблицу счётчиков из трассы"
exported table-fails "The stub failed to export the counters"
TABLE_FAIL=1 VARIANTS=branch-sorted run metrics-fail branches probe.jar 5
fails metrics-fail 1 "Запуск branch-sorted-5: не удалось выгрузить таблицу метрик из трассы"
exported metrics-fail "The stub failed to export the metrics"

# The script retries the shorter run after the watchdog stops the first recording
retry="$here/bigdu:"
before=$retry HANG=$first VARIANTS=static-3 run retry-first weights probe.jar "$first"
stopped retry-first "the first recorder"
recorded retry-first 3
prints retry-first "$(main_row static-3 "$first")
$(main_row static-3 "$second")"
# Check the trace path separately from the run name because the .retry suffix belongs to the trace
traced() {
  local name=$1 trace=$2
  grep '^Запуск ' "$name.err" | grep -qF "/$trace" \
    || fail "$name: expected the trace $trace in the message about the run, got $(cat "$name.err")"
}
before=$retry HANG=$first TOC_FAIL=1 VARIANTS=static-3 run retry-toc-fails weights probe.jar "$first"
stopped retry-toc-fails "the first recorder"
recorded retry-toc-fails 2
fails retry-toc-fails 1 "Запуск static-3-$first: не удалось выгрузить оглавление трассы"
traced retry-toc-fails "static-3-$first.retry.trace"
exported retry-toc-fails "The stub failed to export the table of contents"
before=$retry HANG=$first TOC_PID= VARIANTS=static-3 run retry-no-launched weights probe.jar "$first"
stopped retry-no-launched "the first recorder"
recorded retry-no-launched 2
fails retry-no-launched 1 "Запуск static-3-$first: не удалось найти PID запущенного процесса"
traced retry-no-launched "static-3-$first.retry.trace"
before=$retry HANG=$first TABLE_FAIL=1 VARIANTS=static-3 run retry-table-fails weights probe.jar "$first"
stopped retry-table-fails "the first recorder"
recorded retry-table-fails 2
fails retry-table-fails 1 "Запуск static-3-$first: не удалось выгрузить таблицу счётчиков из трассы"
traced retry-table-fails "static-3-$first.retry.trace"
exported retry-table-fails "The stub failed to export the counters"
before=$retry HANG=$first TOC_PID=$other_pid VARIANTS=static-3 run retry-no-samples weights probe.jar "$first"
stopped retry-no-samples "the first recorder"
recorded retry-no-samples 2
fails retry-no-samples 1 "Запуск static-3-$first: не удалось прочитать счётчики: нет выборок"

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
refuses unknown-mode "Использование: xctrace-counts.sh l1d|branches|weights"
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
# Repeat l1d and weights-valid-references with invalid JSON from xctrace to check both ways of preparing the options
OPTIONS=broken run broken-options-l1d l1d probe.jar 5
[ "$status" -eq 1 ] || fail "broken-options-l1d: expected exit code 1, got $status"
[ ! -e broken-options-l1d.calls ] \
  || fail "broken-options-l1d: expected no recording, got $(cat broken-options-l1d.calls)"
OPTIONS=broken VARIANTS=static-3 run broken-options-weights weights probe.jar "$first"
[ "$status" -eq 1 ] || fail "broken-options-weights: expected exit code 1, got $status"
[ ! -e broken-options-weights.calls ] \
  || fail "broken-options-weights: expected no recording, got $(cat broken-options-weights.calls)"
# Check both modes with a stub that prints valid options before it fails
OPTIONS_FAIL=1 run options-fail-l1d l1d probe.jar 5
[ "$status" -eq 1 ] || fail "options-fail-l1d: expected exit code 1, got $status"
[ ! -e options-fail-l1d.calls ] || fail "options-fail-l1d: expected no recording, got $(cat options-fail-l1d.calls)"
OPTIONS_FAIL=1 VARIANTS=static-3 run options-fail-weights weights probe.jar "$first"
[ "$status" -eq 1 ] || fail "options-fail-weights: expected exit code 1, got $status"
[ ! -e options-fail-weights.calls ] \
  || fail "options-fail-weights: expected no recording, got $(cat options-fail-weights.calls)"
# The script does not record a run again when xctrace itself fails
RECORD_FAILS=1 VARIANTS=single run record-fails l1d probe.jar 5
fails record-fails 1 "single.log"
recorded record-fails 1
RECORD_FAILS=1 OUTLIVE=1 VARIANTS=single run record-fails-outlived l1d probe.jar 5
fails record-fails-outlived 1 "single.log"
recorded record-fails-outlived 1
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

# After two stops by the watchdog the script fails and starts no third recording
HANG=all LIMIT=1 VARIANTS=single run watchdog l1d probe.jar 5
# gone comes before the other checks, so a check that fails does not leave a recorder running
gone watchdog.calls.pid || fail "watchdog: a recorder did not start or still runs: $(cat watchdog.err)"
fails watchdog 1 "single.retry: запись идёт дольше 1 с"
recorded watchdog 2
before="$here/bigdu:" HANG=all VARIANTS=single run large-trace l1d probe.jar 5
gone large-trace.calls.pid || fail "large-trace: a recorder did not start or still runs: $(cat large-trace.err)"
fails large-trace 1 "single.retry: трасса больше 4 ГБ"
recorded large-trace 2
[ "$(wc -l < large-trace.calls.pid)" -eq 2 ] \
  || fail "large-trace: expected the process IDs of two recorders, got $(cat large-trace.calls.pid)"

# The watchdog stops the first recording of the longer run of branch-random, the one with 10 passes.
# The script retries with the same parameters of the run and takes the row of the longer run from the retry.
before="$here/bigdu:" HANG=10 VARIANTS=branch-random run retry-row branches probe.jar 5
gone retry-row.calls.pid || fail "retry-row: the first recorder did not start or still runs: $(cat retry-row.err)"
prints retry-row "$(measured branch-random 5 9 'branch misses')
$(measured branch-random 10 9 'branch misses')"
arguments="-Xms1g -Xmx1g -XX:ConditionalMoveLimit=0 -cp probe.jar meetup.memory.BranchProbe random"
expected_calls="bottleneck discarded_sampling
$arguments 5 branch-random-5.iterations
bottleneck discarded_sampling
$arguments 10 branch-random-10.iterations
bottleneck discarded_sampling
$arguments 10 branch-random-10.retry.iterations"
[ "$(cat retry-row.calls)" = "$expected_calls" ] \
  || fail "retry-row: expected the calls $expected_calls, got $(cat retry-row.calls)"
# Bash must not add a message about the stopped recorder, so the whole standard error is checked
stopped='^branch-random-10: трасса больше 4 ГБ, посылаю SIGKILL'
again='^branch-random-10: повторяю запись, трасса .*/branch-random-10\.retry\.trace$'
{ [ "$(wc -l < retry-row.err)" -eq 2 ] && grep -q "$stopped" retry-row.err && grep -q "$again" retry-row.err; } \
  || fail "retry-row: expected only the stop and the second recording in the standard error, got $(cat retry-row.err)"

# The script stops the probe that outlived the first recorder before it starts xctrace again
before="$here/bigdu:" HANG=5 OUTLIVE=1 VARIANTS=single run retry-after-probe l1d probe.jar 5
gone retry-after-probe.calls.pid \
  || fail "retry-after-probe: the first recorder did not start or still runs: $(cat retry-after-probe.err)"
prints retry-after-probe "$(measured single 5 7 'load misses')"
recorded retry-after-probe 2
[ ! -e retry-after-probe.calls.overlap ] \
  || fail "retry-after-probe: the second recording started while the first probe was still running"

# When xctrace fails in the retry, the message of the script names single.retry.log
before="$here/bigdu:" HANG=5 RECORD_FAILS=1 VARIANTS=single run retry-fails l1d probe.jar 5
gone retry-fails.calls.pid || fail "retry-fails: the first recorder did not start or still runs: $(cat retry-fails.err)"
fails retry-fails 1 "single.retry.log"
recorded retry-fails 2

# The du stub reports a trace over the limit only after xctrace has ended on its own,
# so the script takes the exit code of xctrace and does not record the run again
END_AT_CHECK=1 before="$here/slowdu:" VARIANTS=single run no-retry-on-success-during-du l1d probe.jar 5
prints no-retry-on-success-during-du "$(measured single 5 7 'load misses')"
recorded no-retry-on-success-during-du 1
END_AT_CHECK=1 before="$here/slowdu:" RECORD_FAILS=1 VARIANTS=single run no-retry-on-failure-during-du l1d probe.jar 5
fails no-retry-on-failure-during-du 1 "single.log"
recorded no-retry-on-failure-during-du 1

INTERRUPT=1 OUTLIVE=1 VARIANTS=single run stop-probe-on-term l1d probe.jar 5
[ "$status" -eq 143 ] \
  || fail "stop-probe-on-term: expected the exit code 143 of SIGTERM, got $status: $(cat stop-probe-on-term.err)"
pgrep -f "$(basename "$here")" > /dev/null && fail "stop-probe-on-term: the probe still runs"

OUTLIVE=1 VARIANTS=single run outlived l1d probe.jar 5
[ "$status" -eq 0 ] || fail "outlived: the script does not stop the probe, exit code $status: $(cat outlived.err)"
pgrep -f "$(basename "$here")" > /dev/null && fail "outlived: the probe still runs"
OUTLIVE=1 VARIANTS="single step64" run outlived-twice l1d probe.jar 5
[ "$status" -eq 0 ] || fail "outlived-twice: exit code $status: $(cat outlived-twice.err)"
[ ! -e outlived-twice.calls.overlap ] || fail "outlived-twice: a recording started next to the probe of the one before"

before="$here/nopkill:" OUTLIVE=1 VARIANTS=single run unstoppable l1d probe.jar 5
fails unstoppable 1 "pkill -9 -f 'meetup\\.cpu\\.MissProbe"

echo "xctrace-counts.sh проходит все проверки"
