#!/bin/bash
# Checks how tests/generator-test.mjs selects its cases by the arguments of the command line.
# The test runs the generator with Node.js.
set -u -o pipefail
export LC_ALL=en_US.UTF-8
cd "$(dirname "$0")/.." || exit 1

fail() {
  echo "FAIL $1" >&2
  exit 1
}

# Prints the number of selected cases that the last line of a report declares when it declares no failed case
selected() {
  tail -1 <<<"$1" | sed -n -E 's/^Случаев ([0-9]+) из [0-9]+, не прошло 0$/\1/p'
}

# The test refuses an unknown argument, even when another argument selects cases
out=$(node tests/generator-test.mjs howto-jol 'no case holds this text' 2>&1)
code=$?
[ "$code" -eq 1 ] || fail "expected exit code 1 for an unknown argument but got $code: $out"
grep -q -F 'no case holds this text' <<<"$out" || fail "the output does not name the unknown argument: $out"
grep -q -F howto-jol <<<"$out" && fail "the output names the argument that selects cases: $out"

# The argument howto-jol stands in the path of a record. Only a part of the cases holds it.
out=$(node tests/generator-test.mjs howto-jol 2>&1) || fail "the test failed with howto-jol: $out"
one=$(selected "$out")
all=$(tail -1 <<<"$out" | sed -n -E 's/^Случаев [0-9]+ из ([0-9]+), .*/\1/p')
[ "${one:-0}" -ge 1 ] && [ "$one" -lt "${all:-0}" ] \
  || fail "howto-jol must select at least one case and not all of them: $(tail -1 <<<"$out")"
passed=$(grep -c '^OK ' <<<"$out")
[ "$passed" -eq "$one" ] || fail "expected the number of OK lines to be $one but got $passed"
other=$(grep '^OK ' <<<"$out" | grep -v howto-jol)
[ -z "$other" ] || fail "a case without howto-jol ran: $other"
first=$(grep '^OK ' <<<"$out")

# The second argument adds cases with "the generator passes" in the report line and keeps the cases of the first one
out=$(node tests/generator-test.mjs howto-jol 'the generator passes' 2>&1) \
  || fail "the test failed with two arguments: $out"
two=$(selected "$out")
[ "${two:-0}" -gt "$one" ] \
  || fail "expected the second argument to raise the count above $one: $(tail -1 <<<"$out")"
other=$(grep '^OK ' <<<"$out" | grep -v -e howto-jol -e 'the generator passes')
[ -z "$other" ] || fail "neither argument appears in this report line: $other"
lost=$(grep -v -x -F -f <(grep '^OK ' <<<"$out") <<<"$first")
[ -z "$lost" ] || fail "the second argument drops a case of the first one: $lost"

echo "Тест генератора выбирает случаи по тексту"
