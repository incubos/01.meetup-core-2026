#!/bin/bash
# Counts events of a probe with xctrace.
# Each run is a separate JVM under the CPU Counters template, which counts the events of user mode only.
# The script needs Xcode with xctrace and jq. It does not need root.
#   l1d       loads that missed the first level data cache, variants of MissProbe, mode L1D Miss Sampling
#   branches  mispredicted conditional branches, variants of BranchProbe, mode Discarded Sampling
# Usage: xctrace-counts.sh l1d|branches <jar> [passes]
# The rows go to the standard output, the traces to a new directory in build/.
# The mode branches runs every variant twice, with the given number of passes and with twice as many.
# It prints a row for each run.
# The generator divides the difference of the counts by the number of extra iterations of the longer run.
# The result estimates the cycles and the mispredicted branches per element.
# The start of the JVM and the preparation of the data cancel only as far as the two runs spend the same on them.
# The variable VARIANTS replaces the list of the variants.
# The chains chain, chain-neighbour and chain-neighbour-every-64 are not in the default list of l1d
# because the recording of a chain once did not end and grew to 10 GB.
# A recording can fail to end, so a watchdog stops it when its trace is larger than 4 GB
# or when it runs longer than LIMIT seconds, 600 by default.
# When the stopped recorder and its probe have ended, the script records the run once more
# into the trace <run>.retry.trace. It fails when the watchdog stops this recording too.
set -o pipefail

usage() {
  echo "Использование: xctrace-counts.sh l1d|branches <jar> [число проходов]" >&2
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

# Takes the options of the CPU Counters template and sets in them the counting mode of the requested events
xcrun xctrace record --template 'CPU Counters' --show-recording-options \
  | jq --arg counting "$counting" --arg title "$title" \
    '."CPU Counters".selectedCountingMode = {"analysisMode": "bottleneck", "countingMode": $counting}
     | ."CPU Counters".selectedCountingModeDisplayName = $title' > "$work/options.json" || exit 1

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
    echo "xctrace не записал $name, см. $work/$name.log" >&2
    exit 1
  fi
  # A probe that outlived its recording would load the machine during the next one.
  # stop_probes also checks that a recorder stopped by the watchdog has ended, within the same ten-second deadline.
  stop_probes
  return "$stopped"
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

  # Sums of the metrics over all the rows of the process: the name of a metric is the second string of a row
  xcrun xctrace export --input "$work/$name.trace" \
    --xpath '/trace-toc/run[@number="1"]/data/table[@schema="MetricTable"]' 2> /dev/null \
    | sed 's/<row>/\n<row>/g' \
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
  if [ "$mode" = branches ]; then
    count "$variant" $((passes * 2))
  fi
done
