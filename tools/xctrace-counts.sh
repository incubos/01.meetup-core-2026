#!/bin/bash
# Counts events of a probe with xctrace.
# Each run is a separate JVM under the CPU Counters template, which counts the events of user mode only.
# The script needs Xcode with xctrace and jq. It does not need root.
#   l1d       loads that missed the first level data cache, variants of MissProbe, mode L1D Miss Sampling
#   branches  mispredicted conditional branches, variants of BranchProbe, mode Discarded Sampling
#   weights   six processor events for WeightProbe, selected in manual mode
# Usage: xctrace-counts.sh l1d|branches|weights <jar> [passes]
# The rows go to the standard output, the traces to a new directory in build/.
# In branches and weights mode, the script prints one row for N passes and another for 2N passes per variant.
# For branches, the chart generator subtracts the first row from the second.
# It divides the extra cycles and branch misses by the extra iterations to estimate both counts per element.
# The start of the JVM and the preparation of the data cancel only as far as the two runs spend the same on them.
# In weights mode, the script sums the counters for each thread of the launched process
# across samples from performance cores. It prints the totals for the thread with the most cycles.
# Background load can shift samples to other threads and lower the counts per iteration.
# Compare the instruction count per element with the loop listing before using the results.
# The variable VARIANTS replaces the list of the variants.
# The chains chain, chain-neighbour and chain-neighbour-every-64 are not in the default list of l1d
# because the recording of a chain once did not end and grew to 10 GB.
# A recording can fail to end, so a watchdog stops it when its trace is larger than 4 GB
# or when it runs longer than LIMIT seconds, 600 by default.
# When the stopped recorder and its probe have ended, the script records the run once more
# into the trace <run>.retry.trace. It fails when the watchdog stops this recording too.
set -o pipefail

usage() {
  echo "Использование: xctrace-counts.sh l1d|branches|weights <jar> [число проходов]" >&2
  exit 2
}

[ "$#" -le 3 ] || usage
mode=$1
jar=$2
limit=${LIMIT:-600}
java=${JAVA:-java}

# A probe reads the passes as a Java int
max_int=2147483647

case $mode in
  l1d)
    passes=${3:-400}
    max_passes=$max_int
    variants=${VARIANTS:-"single neighbour-every-64 same-block neighbour step64"}
    known="single step64 same-block neighbour neighbour-every-64 chain chain-neighbour chain-neighbour-every-64"
    probe=meetup.cpu.MissProbe
    heap=2g
    counting=l1d_miss_sampling
    title="L1D Miss Sampling"
    metric="L1D Cache Load Misses"
    column="load misses"
    ;;
  branches)
    passes=${3:-2000}
    # The second run of a variant makes twice as many passes
    max_passes=$((max_int / 2))
    variants=${VARIANTS:-"branch-random branch-sorted cmov-random cmov-sorted"}
    known="branch-random branch-sorted cmov-random cmov-sorted"
    probe=meetup.memory.BranchProbe
    heap=1g
    counting=discarded_sampling
    title="Discarded Sampling"
    metric="Incorrectly-predicted Conditional Branches"
    column="branch misses"
    ;;
  weights)
    passes=${3:-2000000}
    # The second run of a variant makes twice as many passes
    max_passes=$((max_int / 2))
    # A variant has the form <source>-<weight>
    known="field-3 static-1 static-2 static-3 static-5 static-7 static-9 static-11 static-13"
    variants=${VARIANTS:-$known}
    probe=meetup.jit.WeightProbe
    heap=1g
    # Keep the column labels in the order of the events so each count gets the right label
    events="FIXED_CYCLES FIXED_INSTRUCTIONS RETIRE_UOP MAP_STALL_DISPATCH BRANCH_MISPRED_NONSPEC"
    events+=" L1D_CACHE_MISS_LD_NONSPEC"
    columns="cycles|instructions|uops|cycles stalled at dispatch|branch misses|L1D load misses"
    ;;
  *)
    usage
    ;;
esac
[ -n "$jar" ] || usage

# A list of blanks replaces the default one and names no variant
if [ -z "${variants//[[:space:]]/}" ]; then
  echo "VARIANTS не называет ни одного варианта" >&2
  exit 2
fi

if ! [[ $limit =~ ^[1-9][0-9]{0,8}$ ]]; then
  echo "LIMIT должен быть целым числом секунд от 1 до 999999999: $limit" >&2
  exit 2
fi

if ! [[ $passes =~ ^[1-9][0-9]{0,9}$ ]] || [ "$passes" -gt "$max_passes" ]; then
  echo "Число проходов должно быть целым от 1 до $max_passes: $passes" >&2
  exit 2
fi

# A variant named twice would record into the same trace
repeated=$(printf '%s\n' $variants | sort | uniq -d)
if [ -n "$repeated" ]; then
  echo "Вариант назван дважды: $repeated" >&2
  exit 2
fi

# Every variant is checked before the first recording, because its name becomes a part of a file name
for variant in $variants; do
  if [[ " $known " != *" $variant "* ]]; then
    echo "Неизвестный вариант: $variant" >&2
    exit 2
  fi
done

if ! command -v jq > /dev/null || ! xcrun --find xctrace > /dev/null 2>&1; then
  echo "Нужны jq и xctrace из Xcode" >&2
  exit 2
fi

mkdir -p build
work=$(mktemp -d "build/xctrace-$mode.XXXXXX") || exit 1

# Stops the recorder and the JVM that it launched, which can outlive it.
# The command lines of both name the probe and a file in $work.
stop_probes() {
  local launched="${probe//./\\.} [^ ]+ [0-9]+ $work/"
  pkill -9 -f "$launched"
  local deadline=$((SECONDS + 10))
  while pgrep -f "$launched" > /dev/null; do
    if [ "$SECONDS" -ge "$deadline" ]; then
      echo "Проба ещё работает, остановите её вручную: pkill -9 -f '$launched'" >&2
      exit 1
    fi
    sleep 1
  done
}
trap stop_probes EXIT

# The CPU Counters template in Xcode 27 expects a Base64-encoded keyed archive for each event.
# This function builds an XRCountersSetupEventOrFormula archive from the event name in /usr/share/kpep.
event_archive() {
  local event=$1
  base64 << ARCHIVE | tr -d '\n'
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
}

# In weights mode the script selects individual events. The other modes use a preset.
if [ "$mode" = weights ]; then
  archives='[]'
  for event in $events; do
    archives=$(jq -c --arg archive "$(event_archive "$event")" '. + [$archive]' <<< "$archives") || exit 1
  done
  xcrun xctrace record --template 'CPU Counters' --show-recording-options \
    | jq --argjson archives "$archives" \
      '."CPU Counters".configurationType = {"manual": {}} | ."CPU Counters".allEventsAndFormulas = $archives' \
      > "$work/options.json" || exit 1
else
  xcrun xctrace record --template 'CPU Counters' --show-recording-options \
    | jq --arg counting "$counting" --arg title "$title" \
      '."CPU Counters".selectedCountingMode = {"analysisMode": "bottleneck", "countingMode": $counting}
       | ."CPU Counters".selectedCountingModeDisplayName = $title' > "$work/options.json" || exit 1
fi

# Records one run of the probe into the trace $work/<name>.trace and then stops the probe if it still runs.
# The arguments are the name of the recording, the first argument of the probe, its number of passes and the JVM flags.
# After a watchdog stop record returns 1 once the recorder and the probe have ended, so that the caller can retry.
# If xctrace fails, record exits the script.
record() {
  local name=$1 argument=$2 runs=$3
  shift 3
  local trace="$work/$name.trace"
  xcrun xctrace record --template 'CPU Counters' --recording-options "$work/options.json" --output "$trace" \
    --no-prompt --launch -- "$(command -v "$java")" "-Xms$heap" "-Xmx$heap" "$@" -cp "$jar" \
    "$probe" "$argument" "$runs" "$work/$name.iterations" \
    > "$work/$name.log" 2>&1 &
  local recorder=$! started=$SECONDS size reason stopped=0

  while kill -0 "$recorder" 2> /dev/null; do
    size=$(du -sk "$trace" 2> /dev/null | cut -f1)
    reason=""
    [ $((SECONDS - started)) -gt "$limit" ] && reason="запись идёт дольше $limit с"
    [ "${size:-0}" -gt 4000000 ] && reason="трасса больше 4 ГБ"
    if [ -n "$reason" ]; then
      echo "$name: $reason, посылаю SIGKILL. Трасса ${size:-0} КБ, $((SECONDS - started)) с: $trace" >&2
      # The command kill fails for a recorder that ended on its own during the check
      if kill -9 "$recorder" 2> /dev/null; then
        # Without disown Bash could report the termination of the recorder on the standard error
        disown "$recorder"
        stopped=1
      fi
      break
    fi
    sleep 2
  done

  if [ "$stopped" -eq 0 ] && ! wait "$recorder"; then
    echo "xctrace не записал $name. См. $work/$name.log" >&2
    exit 1
  fi
  # A probe that outlived its recording would load the machine during the next one.
  # stop_probes also checks that a recorder stopped by the watchdog has ended, within the same ten-second deadline.
  stop_probes
  return "$stopped"
}

# Prints the counter totals for one run in weights mode.
# On a retry, name includes the .retry suffix, but run keeps the original name for diagnostics.
# The script reads each counter as the change since the preceding sample on the same core.
# Repeated XML elements refer to their first occurrence by ID.
event_sums() {
  local name=$1 variant=$2 run=$3 iterations=$4
  local trace="$work/$name.trace" log="$work/$name.export.log" table="$work/$name.counters.xml" toc pid
  if ! toc=$(xcrun xctrace export --input "$trace" --toc 2> "$log"); then
    echo "Запуск $run: не удалось выгрузить оглавление трассы $trace. См. $log" >&2
    exit 1
  fi
  # The script reads the probe PID from the table of contents to exclude samples from other processes
  pid=$(grep -o '<process [^>]*type="launched"[^>]*>' <<< "$toc" | grep -o ' pid="[0-9]*"' | tr -dc '0-9')
  if [ -z "$pid" ]; then
    echo "Запуск $run: не удалось найти PID запущенного процесса в оглавлении трассы $trace" >&2
    exit 1
  fi
  # The script checks that the export succeeded before running awk to avoid printing totals from a partial table
  if ! xcrun xctrace export --input "$trace" \
    --xpath '/trace-toc/run[@number="1"]/data/table[@schema="counters-profile"]' > "$table" 2> "$log"; then
    echo "Запуск $run: не удалось выгрузить таблицу счётчиков из трассы $trace. См. $log" >&2
    exit 1
  fi
  sed 's/<row>/\n<row>/g' "$table" \
    | awk -v variant="$variant" -v run="$run" -v iterations="$iterations" -v columns="$columns" -v pid="$pid" '
        # Reads fmt from the element or looks it up by ID for a reference
        function label(tag, known,    token, id, text) {
          if (!match($0, "<" tag " (id=\"[0-9]+\" fmt=\"[^\"]*\"|ref=\"[0-9]+\")")) {
            return ""
          }
          token = substr($0, RSTART, RLENGTH)
          id = token
          if (token ~ / ref=/) {
            gsub(/[^0-9]/, "", id)
            if (!(id in known)) {
              broken = "не найден элемент " tag " с id=" id
              exit 1
            }
            return known[id]
          }
          sub(/^[^"]*"/, "", id)
          sub(/".*/, "", id)
          text = token
          sub(/.* fmt="/, "", text)
          sub(/"$/, "", text)
          known[id] = text
          return text
        }
        BEGIN {
          events = split(columns, column, "|")
        }
        /^<row>/ {
          thread = label("thread", threads)
          core = label("core", cores)
          if (match($0, /<pmc-events id="[0-9]+" fmt="[^"]*">[0-9 ]+</)) {
            values = substr($0, RSTART, RLENGTH - 1)
            id = values
            sub(/^[^"]*"/, "", id)
            sub(/".*/, "", id)
            sub(/.*>/, "", values)
            counts[id] = values
          } else if (match($0, /<pmc-events ref="[0-9]+"\/>/)) {
            id = substr($0, RSTART, RLENGTH)
            gsub(/[^0-9]/, "", id)
            if (!(id in counts)) {
              broken = "не найден элемент pmc-events с id=" id
              exit 1
            }
            values = counts[id]
          } else {
            # A row without counters can still define a thread for later samples
            next
          }
          if (index(thread, ", pid: " pid ")") == 0 || core ~ /\(E Core\)/) {
            next
          }
          found = split(values, value, " ")
          if (found != events) {
            broken = "ожидалось значений счётчиков: " events ", получено: " found
            exit 1
          }
          for (i = 1; i <= events; i++) {
            sum[thread, i] += value[i]
          }
          sampled[thread] = 1
        }
        END {
          if (broken == "") {
            for (thread in sampled) {
              if (busiest == "" || sum[thread, 1] > sum[busiest, 1]) {
                busiest = thread
              }
            }
            if (busiest == "") {
              broken = "нет выборок со счётчиками для процесса с PID " pid " на производительных ядрах"
            }
          }
          if (broken != "") {
            print "Запуск " run ": не удалось прочитать счётчики: " broken > "/dev/stderr"
            exit 1
          }
          printf "  %-28s %12d iterations", variant, iterations
          for (i = 1; i <= events; i++) {
            printf " %14.0f %s", sum[busiest, i], column[i]
          }
          printf "\n"
        }' || exit 1
}

# Records one run of the probe and prints its row. The arguments are the variant and the number of passes.
count() {
  local variant=$1 runs=$2
  local run=$variant argument=$variant flags=()
  if [ "$mode" = branches ]; then
    run=$variant-$runs
    # The name of a variant is the code that C2 is expected to make and the order of the data
    argument=${variant#*-}
    [ "${variant%-*}" = branch ] && flags=(-XX:ConditionalMoveLimit=0)
  fi
  if [ "$mode" = weights ]; then
    run=$variant-$runs
    argument=${variant%-*}
    # Keep Scoring.score and Scoring.scoreStatic as separate calls so their loops can be compared with C2 listings
    flags=("-Dfeature.weight=${variant#*-}" -XX:CompileCommand=quiet)
    flags+=("-XX:CompileCommand=dontinline,meetup.jit.Scoring::score*")
  fi

  local name=$run
  if ! record "$name" "$argument" "$runs" "${flags[@]}"; then
    name=$run.retry
    echo "$run: повторяю запись, трасса $work/$name.trace" >&2
    record "$name" "$argument" "$runs" "${flags[@]}" || exit 1
  fi

  local iterations
  iterations=$(awk '$1 == "iterations" { print $2 }' "$work/$name.iterations")
  if ! [[ $iterations =~ ^[1-9][0-9]*$ ]]; then
    echo "Число итераций запуска $run должно быть целым больше нуля: '$iterations'" >&2
    exit 1
  fi
  if [ "$mode" = weights ]; then
    event_sums "$name" "$variant" "$run" "$iterations"
    return
  fi

  local table="$work/$name.metrics.xml" log="$work/$name.export.log"
  # The script checks that the export succeeded before running awk to avoid printing totals from a partial table
  if ! xcrun xctrace export --input "$work/$name.trace" \
    --xpath '/trace-toc/run[@number="1"]/data/table[@schema="MetricTable"]' > "$table" 2> "$log"; then
    echo "Запуск $run: не удалось выгрузить таблицу метрик из трассы $work/$name.trace. См. $log" >&2
    exit 1
  fi
  # Sums of the metrics over all the rows of the process: the name of a metric is the second string of a row
  sed 's/<row>/\n<row>/g' "$table" \
    | awk -v variant="$variant" -v run="$run" -v iterations="$iterations" -v metric="$metric" -v column="$column" '
        /^<row>/ {
          n = 0
          name = ""
          line = $0
          while (match(line, /<string id="[0-9]+" fmt="[^"]*">|<string ref="[0-9]+"\/>/)) {
            token = substr(line, RSTART, RLENGTH)
            line = substr(line, RSTART + RLENGTH)
            n++
            if (token ~ /ref=/) {
              id = token
              gsub(/[^0-9]/, "", id)
              if (!(id in names)) {
                broken = "ссылка на неизвестную строку " id
                exit 1
              }
              text = names[id]
            } else {
              id = token
              sub(/<string id="/, "", id)
              sub(/".*/, "", id)
              text = token
              sub(/.*fmt="/, "", text)
              sub(/".*/, "", text)
              names[id] = text
            }
            if (n == 2) {
              name = text
            }
          }
          if (name == "") {
            broken = "строка без имени метрики"
            exit 1
          }
          if (match($0, /<fixed-decimal id="[0-9]+" fmt="[^"]*">[0-9.]+<\/fixed-decimal>/)) {
            value = substr($0, RSTART, RLENGTH)
            id = value
            sub(/<fixed-decimal id="/, "", id)
            sub(/".*/, "", id)
            sub(/<[^>]*>/, "", value)
            sub(/<.*/, "", value)
            values[id] = value
          } else if (match($0, /<fixed-decimal ref="[0-9]+"\/>/)) {
            # The export gives a value that repeats as a reference to its first occurrence
            id = substr($0, RSTART, RLENGTH)
            gsub(/[^0-9]/, "", id)
            if (!(id in values)) {
              broken = "ссылка на неизвестное значение " id
              exit 1
            }
            value = values[id]
          } else {
            broken = "строка без значения"
            exit 1
          }
          sum[name] += value
        }
        END {
          if (broken != "") {
            print "Не разобрана таблица метрик запуска " run ": " broken > "/dev/stderr"
            exit 1
          }
          if (!("Cycles" in sum) || !(metric in sum)) {
            print "Нет метрики Cycles или " metric " для " run > "/dev/stderr"
            exit 1
          }
          if (sum["Cycles"] == 0) {
            print "Сумма метрики Cycles равна нулю для " run > "/dev/stderr"
            exit 1
          }
          printf "  %-28s %12d iterations %14.0f cycles %14.0f %s\n", variant, iterations, \
            sum["Cycles"], sum[metric], column
        }' || exit 1
}

for variant in $variants; do
  count "$variant" "$passes"
  if [ "$mode" != l1d ]; then
    count "$variant" $((passes * 2))
  fi
done
