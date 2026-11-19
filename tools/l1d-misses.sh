#!/bin/bash
# Counts the loads that missed the first level data cache for every variant of MissProbe.
# Every variant runs in its own process under xctrace in the mode L1D Miss Sampling of the template CPU Counters.
# The script needs Xcode with xctrace and jq. It does not need root.
# Usage: l1d-misses.sh <jar> [passes]. The rows go to the standard output, the traces to a new directory in build/.
# The variable VARIANTS replaces the list of the variants. The chains chain, chain-neighbour and
# chain-neighbour-every-64 are not in the default list: the recording of a chain once did not end and grew to 10 GB.
# After that no recording ended on the machine of the author, so the chains were not repeated.
# A recording can fail to end and grow without a limit, so a watchdog stops a recording whose trace is larger than 4 GB.
set -o pipefail

jar=$1
passes=${2:-400}
java=${JAVA:-java}
variants=${VARIANTS:-"single neighbour-every-64 same-block neighbour step64"}

if ! command -v jq > /dev/null || ! xcrun --find xctrace > /dev/null 2>&1; then
  echo "Нужны jq и xctrace из Xcode" >&2
  exit 2
fi

mkdir -p build
work=$(mktemp -d build/l1d-misses.XXXXXX) || exit 1

# The options of the template with the mode that counts the retired loads that missed the cache
xcrun xctrace record --template 'CPU Counters' --show-recording-options \
  | jq '."CPU Counters".selectedCountingMode = {"analysisMode": "bottleneck", "countingMode": "l1d_miss_sampling"}
        | ."CPU Counters".selectedCountingModeDisplayName = "L1D Miss Sampling"' > "$work/options.json" || exit 1

for variant in $variants; do
  trace="$work/$variant.trace"
  xcrun xctrace record --template 'CPU Counters' --recording-options "$work/options.json" --output "$trace" \
    --no-prompt --launch -- "$(command -v "$java")" -Xms2g -Xmx2g -cp "$jar" \
    meetup.cpu.MissProbe "$variant" "$passes" "$work/$variant.iterations" \
    > "$work/$variant.log" 2>&1 &
  recorder=$!
  while kill -0 "$recorder" 2> /dev/null; do
    size=$(du -sk "$trace" 2> /dev/null | cut -f1)
    if [ "${size:-0}" -gt 4000000 ]; then
      kill -9 "$recorder"
      echo "Трасса $variant больше 4 ГБ, запись остановлена: $trace" >&2
      exit 1
    fi
    sleep 2
  done
  wait "$recorder" || { echo "xctrace не записал $variant, см. $work/$variant.log" >&2; exit 1; }
  iterations=$(awk '$1 == "iterations" { print $2 }' "$work/$variant.iterations")
  # Sums of the metrics over all the rows of the process: the name of a metric is the second string of a row
  xcrun xctrace export --input "$trace" \
    --xpath '/trace-toc/run[@number="1"]/data/table[@schema="MetricTable"]' 2> /dev/null \
    | sed 's/<row>/\n<row>/g' \
    | awk -v variant="$variant" -v iterations="$iterations" '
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
          if (match($0, /<fixed-decimal id="[0-9]+" fmt="[^"]*">[0-9.]+<\/fixed-decimal>/)) {
            value = substr($0, RSTART, RLENGTH)
            sub(/<[^>]*>/, "", value)
            sub(/<.*/, "", value)
            sum[name] += value
          }
        }
        END {
          if (sum["Cycles"] == 0) {
            print "Нет метрик для " variant > "/dev/stderr"
            exit 1
          }
          printf "  %-28s %12d iterations %14.0f cycles %14.0f load misses\n", variant, iterations, \
            sum["Cycles"], sum["L1D Cache Load Misses"]
        }' || exit 1
done
