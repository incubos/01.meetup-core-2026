#!/bin/bash
# Runs tools/demo-trace-summary.sh on the small logs of tests/fixtures/demo-trace and compares the log lines
# at the end of the summary with expected-lines.txt.
# The test checks only this last block of the summary: which lines the script chooses for it and in which order.
# For each condition of the choice the logs have a line that fails only that condition.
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
shown=$(awk 'found { print } /^строки журналов HotSpot: / { found = 1 }' <<< "$summary")
if ! diff "$root/tests/fixtures/demo-trace/expected-lines.txt" <(printf '%s\n' "$shown"); then
    echo "FAIL  the log lines at the end of the summary differ from expected-lines.txt: < expected, > printed"
    exit 1
fi
echo "OK    the summary ends with the expected log lines"
