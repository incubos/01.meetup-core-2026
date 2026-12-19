#!/bin/bash
# Runs the measurement targets in a copy of the repository with stub programs.
# A failed run keeps the earlier record, and a failed full measurement keeps make charts from drawing.
# Needs Node.js, as the targets do. A JDK and Xcode are not needed.
set -u -o pipefail
# The test checks that the message about another version of Node names the current version.
# It runs make in a UTF-8 locale because only there bash 3.2 lost the value that stands right before ».
export LC_ALL=en_US.UTF-8
root=$(cd "$(dirname "$0")/.." && pwd) || exit 1
# Without a directory of its own the test would overwrite the records of the repository, so every step must succeed
here=$(mktemp -d "${TMPDIR:-/tmp}/measure-records-test.XXXXXX") || exit 1
trap 'rm -rf "$here"' EXIT
(cd "$root" && tar -cf - --exclude ./build --exclude ./.gradle --exclude ./.git .) | tar -xf - -C "$here" || exit 1
cd "$here" || exit 1
unset FAIL

fail() {
  echo "FAIL $1" >&2
  exit 1
}

# Checks the full file contents, including the final newline. The message names the step in $3, if given.
holds() {
  printf '%s\n' "$2" | diff -u "$1" - \
    || fail "Expected different contents in $1${3:+ after $3}. See the differences above."
}

# The records of the machine of the repository would stop a partial measurement on another machine
rm results/machine.txt results/node/version.txt

# With -rff the stub writes a result at the path after it: the result names the arguments of the run.
# Unless JIT_LOG_LOST is nonempty, every run writes a file jit.log.
# It logs its arguments so the test can check that a target ran no Java.
# The stub fails for the argument that FAILING names or when FAIL is nonempty.
# Like JMH 1.37, the stub reports a failed benchmark by its status only after -foe true.
# Without that option JMH drops the results of the failed benchmark and still writes the others with status 0.
# It prints its arguments, so a record shows which command wrote it.
# It fails for OverlapProbe when OVERLAP_FAILS is nonempty.
cat > fake-java <<'JAVA'
#!/bin/bash
echo "$*" >> java-calls.txt
# The demo with the logs of make demo-trace, the only run with a log of inline caches, goes to the stub of the
# fixtures, which writes these logs
case " $* " in *" -Xlog:inlinecache="*) exec tests/fixtures/demo-trace/java "$@" ;; esac
failing=
jmh=
stops=
output="new output of $*"
result="[ { \"jvm\" : \"/path/java\", \"args\" : \"$*\" } ]"
while [ $# -gt 0 ]; do
  case $1 in
    -jar) jmh=1 ;;
    -foe) stops=$2; shift ;;
    -rff) echo "$result" > "$2"; shift ;;
    "${FAILING:-}") [ -z "${FAILING:-}" ] || failing=1 ;;
    meetup.cpu.OverlapProbe) [ -z "${OVERLAP_FAILS:-}" ] || failing=1 ;;
  esac
  shift
done
echo "$output"
[ -n "${JIT_LOG_LOST:-}" ] || echo 'scoreDynamic new event' > jit.log
if [ -n "$failing" ] || [ -n "${FAIL:-}" ]; then
  echo 'fake-java fails' >&2
  [ -n "$jmh" ] && [ "$stops" != true ] || exit 1
fi
JAVA
chmod +x fake-java
# The Gradle stub logs its arguments so the test can check which targets build the JAR.
# The stub escapes spaces with printf %q to show where each argument ends in the log.
cat > gradlew << GRADLEW
#!/bin/bash
printf -v line '%q ' "\$@"
echo "\${line% }" >> "$here/gradlew.calls"
GRADLEW
# The recipes find the Java stub through JAVA_HOME.
# Make does not export JAVA here, so each recipe must pass it to the counter script.
# make_fake clears MAKEFLAGS so the outer make cannot override the test values of JAVA and VARIANTS.
mkdir -p jdk/bin
cp fake-java jdk/bin/java
make_fake() {
  env -u JAVA -u MAKEFLAGS make -s JAVA_HOME="$here/jdk" "$@" > make.log 2>&1
}
# Prints checksums under $1. The remaining arguments name a directory and the files to skip in it.
checksums() {
  local tree=$1 directory=$2 own
  shift 2
  own=$(IFS='|'; echo "$*")
  find "$tree" -type f -exec cksum {} + | sort -k 3 | grep -v -x -E "[0-9]+ [0-9]+ $directory/($own)"
}
# Compares the saved checksums in $1 with the current values. The test states its expectation in $2.
unchanged() {
  local saved=$1 claim=$2
  shift 2
  checksums "$@" | diff -u "$saved" - || fail "Expected $claim. See the differences above."
}
# The classpath of every run of the Java stub
jar='-cp build/libs/benchmarks.jar'
# The record that the Java stub writes for the arguments of a run of JMH, with the path of the JVM replaced
result() {
  printf '[ { "jvm" : "java", "args" : "%s" } ]' "$*"
}
# The start of every run of JMH
benchmarks='-jar build/libs/benchmarks.jar -foe true'
vectorized=$(result $benchmarks 'StrideBench.stride1$' -jvmArgsPrepend -XX:+UnlockDiagnosticVMOptions \
  -XX:AutoVectorizationOverrideProfitability=2 -rf json -rff build/records/StrideVectorized.json)
sums=$(result $benchmarks VectorSumBench -rf json -rff build/records/VectorSums.json)
weights=$(result $benchmarks 'TogglesBench.(beanField|staticFinal)' -p weight=3,5,7,9,11,13 -p size=10000000 \
  -rf json -rff build/records/ToggleWeights.json)

# The first script of Node passes, and the second one prints a line and fails
printf "console.log('new constant, MASK ' + process.env.MASK);\n" > node/constant.js
printf "console.log('partial'); process.exit(1);\n" > node/stride.js
echo old > results/node/constant.txt
echo old > results/node/stride.txt
# The recipes set the mask of the loops themselves
MASK=7 make_fake measure-node NODE_SCRIPTS='constant stride' && fail "measure-node passes with a failing script"
holds results/node/constant.txt 'new constant, MASK 0'
holds results/node/stride.txt old
# A partial measurement without constant writes no other record. The old record differs from the output of the script.
echo old > results/node/constant.txt
checksums results results/node stride.txt > node.sum || fail "Could not compute checksums before make measure-node"
make_fake measure-node NODE_SCRIPTS=stride && fail "measure-node passes with a failing script"
unchanged node.sum 'measure-node to keep the records outside NODE_SCRIPTS' results results/node stride.txt
holds results/node/stride.txt old
# A partial measurement that passes writes the record of its script and no other record
printf "console.log('new stride');\n" > node/stride.js
make_fake measure-node NODE_SCRIPTS=stride || fail "measure-node with a passing script: $(cat make.log)"
unchanged node.sum 'a passing measure-node to keep the records outside NODE_SCRIPTS' results results/node stride.txt
holds results/node/stride.txt 'new stride'
MASK=7 make_fake node-constant || fail "node-constant: $(cat make.log)"
grep -q '^new constant, MASK 0$' make.log || fail "node-constant passes another mask: $(cat make.log)"
# A partial measurement refuses a version of Node other than the recorded one and keeps the record.
# Only the full measurement sets FULL, so a value from the environment changes nothing.
recorded=$(cat results/node/version.txt)
echo v0.0.1 > results/node/version.txt
echo kept > results/node/constant.txt
FULL=0 make_fake measure-node NODE_SCRIPTS=constant && fail "measure-node passes with another version of Node"
grep -qF "Версия Node изменилась: в results/node/version.txt записано «v0.0.1», сейчас «$(node --version)»" \
  make.log || fail "measure-node with another version of Node: $(cat make.log)"
holds results/node/version.txt v0.0.1
holds results/node/constant.txt kept
# FULL=1 on the command line, as make measure passes it to its parts, replaces the recorded version
make_fake measure-node NODE_SCRIPTS=constant FULL=1 || fail "measure-node with FULL=1: $(cat make.log)"
holds results/node/version.txt "$(node --version)" 'measure-node with FULL=1'
echo "$recorded" > results/node/version.txt

# A partial measurement refuses the names whose records the charts do not read and runs no Java and no Node.js
: > java-calls.txt
make_fake measure-jmh BENCHES='BranchBench VectorSumBench' && fail "measure-jmh passes with VectorSumBench"
grep -qF 'Лишнее в BENCHES: VectorSumBench.' make.log || fail "measure-jmh with VectorSumBench: $(cat make.log)"
[ ! -s java-calls.txt ] || fail "measure-jmh ran Java for VectorSumBench: $(cat java-calls.txt)"
[ ! -e results/jmh/VectorSumBench.json ] || fail "measure-jmh wrote results/jmh/VectorSumBench.json"
echo kept > results/node/constant.txt
printf "console.log('top level');\n" > node/toplevel.js
make_fake measure-node NODE_SCRIPTS='constant toplevel' && fail "measure-node passes with toplevel"
grep -qF 'Лишнее в NODE_SCRIPTS: toplevel.' make.log || fail "measure-node with toplevel: $(cat make.log)"
holds results/node/constant.txt kept
[ ! -e results/node/toplevel.txt ] || fail "measure-node wrote results/node/toplevel.txt"

echo old > results/jmh/BranchBench.json
echo old > results/jmh/StrideBench.json
# The partial measurement writes only the records of BENCHES
checksums results results/jmh BranchBench.json StrideBench.json > jmh.sum \
  || fail "Could not compute checksums before make measure-jmh"
FAILING=StrideBench make_fake measure-jmh BENCHES='BranchBench StrideBench' \
  && fail "measure-jmh passes with a failing benchmark"
holds results/jmh/BranchBench.json "$(result $benchmarks BranchBench -rf json -rff build/records/BranchBench.json)"
holds results/jmh/StrideBench.json old
unchanged jmh.sum 'measure-jmh to keep the records outside BENCHES' results results/jmh BranchBench.json \
  StrideBench.json
# A partial measurement that passes writes the record of its benchmark and no other record
echo old > results/jmh/BranchBench.json
checksums results results/jmh StrideBench.json > jmh.sum || fail "Could not compute checksums before make measure-jmh"
# The failed run above left its own output here. The record must come from the new run.
echo stale > build/records/StrideBench.json
make_fake measure-jmh BENCHES=StrideBench || fail "measure-jmh with a passing benchmark: $(cat make.log)"
unchanged jmh.sum 'a passing measure-jmh to keep the records outside BENCHES' results results/jmh StrideBench.json
holds results/jmh/StrideBench.json "$(result $benchmarks StrideBench -rf json -rff build/records/StrideBench.json)"

echo old > results/live/toggle.txt
echo old > results/live/jit.txt
FAIL=1 make_fake measure-live && fail "measure-live passes with a failing demo"
holds results/live/toggle.txt old
holds results/live/jit.txt old
: > java-calls.txt
make_fake measure-live || fail "measure-live: $(cat make.log)"
[ -s java-calls.txt ] || fail "Expected measure-live to run the Java stub"
holds results/live/toggle.txt "new output of -XX:+UnlockDiagnosticVMOptions -XX:-DisplayVMOutput -XX:+LogVMOutput \
-XX:LogFile=jit.log -XX:+PrintCompilation $jar meetup.jit.ToggleLiveDemo 100000 12"
holds results/live/jit.txt 'scoreDynamic new event'
# A demo that writes no log of the JIT fails, so the records stay and no event of an earlier demo reaches them
echo old > results/live/toggle.txt
echo old > results/live/jit.txt
echo 'scoreDynamic old event' > jit.log
JIT_LOG_LOST=1 make_fake measure-live && fail "measure-live passes without a new jit.log"
holds results/live/toggle.txt old 'measure-live without a new jit.log'
holds results/live/jit.txt old 'measure-live without a new jit.log'

echo old > results/extra/StrideVectorized.json
FAIL=1 make_fake measure-vectorized && fail "measure-vectorized passes with a failing benchmark"
holds results/extra/StrideVectorized.json old
make_fake measure-vectorized || fail "measure-vectorized: $(cat make.log)"
holds results/extra/StrideVectorized.json "$vectorized"

echo old > results/extra/VectorSums.json
FAIL=1 make_fake measure-vector-sums && fail "measure-vector-sums passes with a failing benchmark"
holds results/extra/VectorSums.json old
make_fake measure-vector-sums || fail "measure-vector-sums: $(cat make.log)"
holds results/extra/VectorSums.json "$sums"

echo old > results/extra/ToggleWeights.json
FAIL=1 make_fake measure-weights \
  && fail "Expected make measure-weights to fail after a benchmark error, but make exited with status 0"
holds results/extra/ToggleWeights.json old
make_fake measure-weights || fail "Expected make measure-weights to succeed, but it failed: $(cat make.log)"
holds results/extra/ToggleWeights.json "$weights"

# The test compares the recipes with make -n so it can run without a JDK or an ARM64 build of Node.js.
# It supplies the files in build/ and uses make -o to run the recording step on its own.
records_of() {
  case $1 in
    asm) ls results/extra | grep -E '^asm-.*\.s$|^asm-(guard|sums)-log\.txt$' | grep -v '^asm-v8-' ;;
    howto) ls results/extra | grep '^howto-.*\.txt$' ;;
    node-asm)
      ls results/extra | grep -E '^asm-v8-.*\.s$|^v8-(frame-states|trace-opt|node-version)\.txt$' \
        | grep -v -E '^asm-v8-with(out)?-branch\.s$' ;;
    node-branch-asm) ls results/extra | grep -E '^asm-v8-with(out)?-branch\.s$|^v8-branch-log\.txt$' ;;
    node-toplevel) echo v8-toplevel.txt ;;
  esac
}
# Stops the test if grep -q reports an error.
# Otherwise it returns the status of grep: 0 when a line matches and 1 when none does.
matches() {
  local status=0
  grep -q "$@" || status=$?
  [ "$status" -le 1 ] || fail "grep -q $* stopped with status $status"
  return "$status"
}
# Matches a whole path or glob rather than part of a longer name
names() {
  local pattern=${2//./\\.}
  pattern=${pattern//\*/\\*}
  grep -qE "(^|[^[:alnum:]_.*/-])$pattern(\$|[^[:alnum:]_.*/-])" <<< "$1"
}
# Looks for mkdir -p $2 in $1 before the first reference to a path under $2/
creates_first() {
  awk -v made="mkdir -p $2" -v used="$2/" '$0 == made { found = 1; exit } index($0, used) { exit }
    END { exit !found }' "$1"
}
# The first three columns give the target, its output directory and the names of raw output files.
# Column four lists file names and glob patterns for mv. The value «records» selects all names from records_of.
targets='asm|build/asm|sums.txt guard-run.txt|asm-*.s asm-guard-log.txt asm-sums-log.txt
howto|build/howto|jol.txt java-gc.txt ic-4.log|records
node-asm|build/v8|literal-zero.txt turbo-literalZero-0.json bytecode-literalZero.txt|records
node-branch-asm|build/v8|with-branch.txt|records
node-toplevel|build/v8||records'
# Adds the names of the records of each target in results/extra/ as the fifth column
targets=$(while IFS='|' read -r name built raw files <&4; do
  records=$(records_of "$name") || fail "Could not find the records of $name in results/extra/"
  echo "$name|$built|$raw|$files|${records//$'\n'/ }"
done 4<<< "$targets") || exit 1
writes() {
  printf '%s\n' "$2" > "$1" || fail "Could not write $1"
}
# Writes the file name and target into each sample in build/ so the test can tell the samples apart
populate() {
  local name built raw files records file
  while IFS='|' read -r name built raw files records <&4; do
    mkdir -p "$built" || fail "Could not create $built for the samples of $name"
    for file in $records $raw; do
      writes "$built/$file" "$file of $name"
    done
  done 4<<< "$targets"
}
# Compares the commands that make -n prints for $1 and record-$1. The second argument names the output directory.
# The remaining arguments are the file names and glob patterns expected in the mv command and the output of $1.
checks_recipes() {
  local name=$1 built=$2 shown recorded lines step moved path words word
  # The shell still interprets a dollar sign, a backquote and a backslash inside double quotes
  local text='[^"&;|$\`]*'
  local message="^echo \"$text\"\$" moved_message="^echo \"$text results/extra/\"\$"
  shift 2

  make -n --no-print-directory "$name" > show.log 2>&1 || fail "make -n $name: $(cat show.log)"
  make -n --no-print-directory "record-$name" > record.log 2>&1 || fail "make -n record-$name: $(cat record.log)"

  matches -w results show.log \
    && fail "Expected no references to results in the $name recipe. Found: $(grep -w results show.log)"
  creates_first show.log "$built" \
    || fail "$name: expected mkdir -p $built before paths under $built/. Got: $(cat show.log)"
  # If a step fails, make must stop before printing the success message
  shown=$(tail -n 1 show.log)
  [[ $shown =~ $message ]] || fail "Expected the last command of $name to match $message. Got: $shown"
  for path in "$built/" "$@"; do
    names "$shown" "$path" || fail "Expected the last command of the $name recipe to print $path. Got: $shown"
  done

  lines=$(wc -l < show.log)
  head -n "$lines" record.log | diff -u show.log - \
    || fail "Expected make record-$name to start with the commands from make $name. See the differences above."
  step=$(tail -n "+$((lines + 1))" record.log)
  [ "$(sed -n 1p <<< "$step")" = 'mkdir -p results/extra' ] && [ "$(grep -c '' <<< "$step")" -eq 3 ] \
    || fail "Expected mkdir -p results/extra, one mv and one echo after the commands of $name. Got: $step"

  read -r -a moved <<< "$(sed -n 2p <<< "$step")"
  [ "${moved[0]}" = mv ] && [ "${moved[${#moved[@]} - 1]}" = results/extra/ ] \
    || fail "Expected record-$name to move files to results/extra/. Got: ${moved[*]}"
  [ "$(printf '%s\n' "${moved[@]:1:${#moved[@]} - 2}" | sort)" = "$(printf "$built/%s\n" "$@" | sort)" ] \
    || fail "Expected record-$name to move these files from $built: $*. Got: ${moved[*]}"

  recorded=$(sed -n 3p <<< "$step")
  [[ $recorded =~ $moved_message ]] \
    || fail "Expected the last command of record-$name to match $moved_message. Got: $recorded"
  # The test treats words with a dot as file names or glob patterns and ignores the directory in each path
  read -r -a words <<< "${shown//\"/} ${recorded//\"/}"
  for word in "${words[@]}"; do
    [[ $word != *.* || " $* " == *" ${word##*/} "* ]] \
      || fail "Expected the messages for $name and record-$name to name only $*. Got $word in: $shown $recorded"
  done
  return 0
}
while IFS='|' read -r name built raw files records <&3; do
  [ "$files" = records ] && files=$records
  read -r -a moved_names <<< "$files"
  checks_recipes "$name" "$built" "${moved_names[@]}"

  populate
  for file in $records; do
    writes "$built/$file" "new $file"
  done
  checksums results results/extra $records > records.sum || fail "Could not compute checksums before make record-$name"
  checksums build "$built" $records > built.sum || fail "Could not compute checksums before make record-$name"
  make -s -o "$name" "record-$name" > make.log 2>&1 || fail "record-$name: $(cat make.log)"
  grep -q ' results/extra/$' make.log \
    || fail "No line from make record-$name ends with « results/extra/». Got: $(cat make.log)"
  for file in $records; do
    holds "results/extra/$file" "new $file"
    [ ! -e "$built/$file" ] || fail "record-$name leaves $built/$file in place"
  done
  unchanged records.sum "make record-$name to preserve the other records" results results/extra $records
  unchanged built.sum "make record-$name to preserve the other files in build/" build "$built" $records
done 3<<< "$targets"

# make asm takes every scoreStatic listing of results/extra/ from a run of AsmScoring with the weight in the file name.
# The test gives make its own JDK and clears JAVA and MAKEFLAGS, so it knows the whole command of each run.
env -u JAVA -u MAKEFLAGS make -n --no-print-directory JAVA_HOME="$here/jdk" asm > asm.log 2>&1 \
  || fail "make -n asm: $(cat asm.log)"
listings=$(records_of asm | grep '^asm-score-static.*\.s$')
[ -n "$listings" ] || fail "Expected scoreStatic listings in results/extra/. Got none."
extract="tools/hsdis-listing.sh 'Scoring::scoreStatic' < "
for listing in $listings; do
  weight=${listing#asm-score-static}
  weight=${weight#-weight}
  weight=${weight%.s}
  weight=${weight:-0}
  [[ $weight =~ ^[0-9]+$ ]] || fail "Expected the name of $listing to end with a weight. Got: $weight"
  # Only the extraction names the listing
  extracted=$(grep -F "build/asm/$listing" asm.log)
  raw=${extracted#"$extract"}
  raw=${raw%" > build/asm/$listing"}
  [[ $extracted == "$extract$raw > build/asm/$listing" && $extracted != *$'\n'* ]] \
    || fail "Expected make asm to name $listing in one extraction of Scoring::scoreStatic. Got: $extracted"
  # build/asm keeps the output of the last run. So the run with the weight and with the filter that prints scoreStatic
  # writes the output before the extraction, and no other command names the output.
  run="\"$here/jdk/bin/java\" -XX:+UnlockDiagnosticVMOptions -XX:CompileCommand=quiet -Dfeature.weight=$weight"
  run+=" \"-XX:CompileCommand=PrintAssembly,meetup.jit.Scoring::score*\" -cp build/libs/benchmarks.jar"
  run+=" meetup.jit.AsmScoring > $raw"
  uses=$(grep -F "$raw" asm.log)
  [ "$uses" = "$run"$'\n'"$extracted" ] \
    || fail "Expected $raw only in the run with -Dfeature.weight=$weight and then in the extraction. Got: $uses"
done

# The scripts print different lines so the test can tell which run produced the record.
# The first run must create build/v8/v8-toplevel.txt.
populate
rm build/v8/v8-toplevel.txt || fail "Could not remove the sample build/v8/v8-toplevel.txt"
writes node/toplevel.js "console.log('first run');"
writes results/extra/v8-toplevel.txt old
checksums results results/extra > records.sum || fail "Could not compute checksums before make node-toplevel"
checksums build build/v8 v8-toplevel.txt > built.sum || fail "Could not compute checksums before make node-toplevel"
make -s node-toplevel > make.log 2>&1 || fail "node-toplevel: $(cat make.log)"
holds build/v8/v8-toplevel.txt "Node $(node --version)
first run"
grep -qx "first run" make.log \
  || fail "Expected a separate line «first run» in the output of node-toplevel. Got: $(cat make.log)"
grep -q ' build/v8/: v8-toplevel\.txt$' make.log \
  || fail "No line from make node-toplevel ends with « build/v8/: v8-toplevel.txt». Got: $(cat make.log)"
unchanged records.sum "make node-toplevel to preserve the records" results results/extra
unchanged built.sum "make node-toplevel to preserve the other files in build/" build build/v8 v8-toplevel.txt

writes node/toplevel.js "console.log('second run');"
checksums results results/extra v8-toplevel.txt > records.sum \
  || fail "Could not compute checksums before make record-node-toplevel"
make -s record-node-toplevel > make.log 2>&1 || fail "record-node-toplevel: $(cat make.log)"
expected="Node $(node --version)
second run"
holds results/extra/v8-toplevel.txt "$expected"
grep -q ' results/extra/$' make.log \
  || fail "No line from make record-node-toplevel ends with « results/extra/». Got: $(cat make.log)"
[ ! -e build/v8/v8-toplevel.txt ] || fail "record-node-toplevel leaves build/v8/v8-toplevel.txt in place"
unchanged records.sum "make record-node-toplevel to preserve the other records" results results/extra v8-toplevel.txt
unchanged built.sum "make record-node-toplevel to preserve the other files in build/" build build/v8 v8-toplevel.txt

writes node/toplevel.js "console.log('partial'); process.exit(1);"
make -s record-node-toplevel > make.log 2>&1 && fail "record-node-toplevel passes with a failing script"
grep -qx partial make.log || fail "Expected «partial» on a separate line from node/toplevel.js. Got: $(cat make.log)"
holds results/extra/v8-toplevel.txt "$expected"
unchanged records.sum "a failed record-node-toplevel to preserve the other records" \
  results results/extra v8-toplevel.txt
unchanged built.sum "a failed record-node-toplevel to preserve the other files in build/" \
  build build/v8 v8-toplevel.txt

# The failing runs skip demo-trace and probe-gc, so the test creates the two files that measure-extra copies.
# If OverlapProbe fails after printing a line, measure-extra must keep the earlier record.
# When OverlapProbe passes in the next run, measure-extra replaces the record.
# Fake counters of branches fail, so make must keep their earlier record. Counters that pass replace it.
# A fake Native Image stands for the compiler.
# The images that an earlier compiler built are newer than the jar, and the measurement builds them anew.
mkdir -p build/trace build/libs
echo 'new summary' > build/trace/summary.txt
echo 'new layout' > build/gc-layout.txt
touch -t 202001010000 build/libs/benchmarks.jar
for image in build/toggles-native build/toggles-native-baked; do
  printf '#!/bin/sh\necho old image\n' > "$image"
  chmod +x "$image"
done
# Creates an executable file at the path that follows -o. When run, the file prints a line with its own name,
# the arguments of its build and the arguments of its run. printf %q escapes spaces in the arguments of the build, so
# two arguments that the Makefile passes as one show a backslash.
cat > fake-native-image <<'IMAGE'
#!/bin/bash
printf -v built '%q ' "$@"
built=${built% }
while [ $# -gt 0 ]; do
  [ "$1" = -o ] && image=$2
  shift
done
printf '#!/bin/sh\necho "new image of %s, built with %s, run with $*"\n' "$(basename "$image")" "$built" > "$image"
chmod +x "$image"
IMAGE
chmod +x fake-native-image
# The weight 0 comes at the run of the first image and at the build of the second one, which runs with the weight 3
classes='-cp build/classes/java/main'
native="new image of toggles-native, built with $classes -o build/toggles-native meetup.jit.ToggleSteadyMain, \
run with -Dfeature.weight=0"
baked="new image of toggles-native-baked, built with -Dfeature.weight=0 \
--initialize-at-build-time=meetup.jit.StaticFlags $classes -o build/toggles-native-baked meetup.jit.ToggleSteadyMain, \
run with -Dfeature.weight=3"
cat > tools/xctrace-counts.sh <<'COUNTS'
#!/bin/bash
# The stub escapes spaces with printf %q to show where each argument ends in the log
printf -v line '%q ' "$@"
echo "${line% }" >> counter-calls.txt
echo "counts of $1 in $2 with ${JAVA:-no JAVA}${VARIANTS:+, variants $VARIANTS}"
# The stub prints two lines so the test can detect a recipe that keeps only one of them
echo "second line of $1"
# A line on stderr lets the test detect a recipe that hides the messages of the script
echo "messages of $1" >&2
[ -z "${COUNTS_FAIL:-}" ] || exit 1
[ "$1" != branches ] || [ -n "${BRANCHES_PASS:-}" ]
COUNTS
counted="in build/libs/benchmarks.jar with $here/jdk/bin/java"
# Prints the expected output for mode $1 and the optional list of variants in $2
stub_lines() {
  printf 'counts of %s %s%s\nsecond line of %s' "$1" "$counted" "${2:+, variants $2}" "$1"
}
echo old > results/extra/weight-counters.txt
COUNTS_FAIL=1 VARIANTS=static-3 make_fake measure-weight-counters \
  && fail "Expected make measure-weight-counters to fail with COUNTS_FAIL=1. Got exit status 0."
holds results/extra/weight-counters.txt old
# Writes another processor model into results/machine.txt but keeps the recorded cache line size,
# so only the model can explain a refusal
other_processor() {
  local size
  rm -f results/machine.txt
  make_fake results/machine.txt || fail "make results/machine.txt: $(cat make.log)"
  size=$(sed -n 2p results/machine.txt)
  [ -n "$size" ] \
    || fail "Expected the cache line size on the second line of results/machine.txt. Got: $(cat results/machine.txt)"
  printf 'another processor\n%s\n' "$size" > results/machine.txt
}
# A partial measurement must not mix results from different processors
other_processor
: > counter-calls.txt
VARIANTS=static-3 make_fake measure-weight-counters \
  && fail "measure-weight-counters succeeded despite the processor mismatch"
{ grep -qF results/machine.txt make.log && grep -qF 'another processor' make.log; } \
  || fail "Expected make to report the mismatch in results/machine.txt. Got: $(cat make.log)"
[ ! -s counter-calls.txt ] \
  || fail "measure-weight-counters ran the counter script despite the processor mismatch: $(cat counter-calls.txt)"
holds results/extra/weight-counters.txt old
# A wrapper of node logs its arguments, so the test can check that a target ran no Node.js script
mkdir node-stub
printf '#!/bin/bash\necho "$*" >> %q\nexec %q "$@"\n' "$here/node-calls.txt" "$(command -v node)" > node-stub/node
chmod +x node-stub/node
PATH="$here/node-stub:$PATH" make_fake node-constant || fail "node-constant with the node wrapper: $(cat make.log)"
[ -s node-calls.txt ] || fail "Expected the node wrapper to log the call of make node-constant"
# The other partial measurements stop on the same mismatch: they call neither Java, Node.js nor the counter script.
# The test lacks the tools that check-tools wants, so measure-extra skips that check.
# With NODE_SCRIPTS=constant a target that missed the mismatch would run only the stub script of the test.
checksums results results/extra > records.sum || fail "Could not compute checksums before the partial measurements"
for target in measure-jmh measure-node measure-live measure-extra measure-vectorized measure-vector-sums \
  measure-weights; do
  : > counter-calls.txt
  : > java-calls.txt
  : > node-calls.txt
  PATH="$here/node-stub:$PATH" make_fake -o check-tools "$target" NODE_SCRIPTS=constant \
    && fail "$target succeeded despite the processor mismatch"
  { grep -qF results/machine.txt make.log && grep -qF 'another processor' make.log; } \
    || fail "Expected $target to report the mismatch in results/machine.txt. Got: $(cat make.log)"
  [ ! -s counter-calls.txt ] && [ ! -s java-calls.txt ] && [ ! -s node-calls.txt ] \
    || fail "$target measured despite the processor mismatch: $(cat counter-calls.txt java-calls.txt node-calls.txt)"
  unchanged records.sum "$target to keep the records despite the processor mismatch" results results/extra
done
# FULL=1 on the command line, as make measure passes it to its parts, replaces the recorded processor
rm results/machine.txt
make_fake results/machine.txt || fail "make results/machine.txt: $(cat make.log)"
machine=$(cat results/machine.txt)
other_processor
make_fake results/machine.txt FULL=1 || fail "results/machine.txt with FULL=1: $(cat make.log)"
holds results/machine.txt "$machine" 'results/machine.txt with FULL=1'
rm results/machine.txt
# probe-weights passes VARIANTS to the script, but measure-weight-counters clears it
: > gradlew.calls
: > counter-calls.txt
VARIANTS=static-3 make_fake measure-weight-counters \
  || fail "Expected make measure-weight-counters to succeed. Got: $(cat make.log)"
holds results/extra/weight-counters.txt "$(stub_lines weights)"
holds counter-calls.txt 'weights build/libs/benchmarks.jar'
holds gradlew.calls '-q jar'
# Runs make with the stubs like make_fake, but keeps the output of make apart from its errors.
# Without -s make prints the recipe lines that lack @.
# It clears the logs of the stubs first, so the checks see the calls of this run only.
make_probe() {
  : > gradlew.calls
  : > counter-calls.txt
  env -u JAVA -u MAKEFLAGS BRANCHES_PASS=1 make --no-print-directory JAVA_HOME="$here/jdk" "$@" \
    > probe.out 2> probe.err
}
# Checks what the run named in $3 left: the whole output of the counter stub for mode $1 and variants $2,
# the message of the stub among the errors, one call of the stub, one build of the JAR and unchanged records
shows_counters() {
  holds probe.out "$(stub_lines "$1" "$2")" "$3"
  matches -xF "messages of $1" probe.err \
    || fail "Expected the messages of the counter script among the errors of $3. Got: $(cat probe.err)"
  holds counter-calls.txt "$1 build/libs/benchmarks.jar" "$3"
  holds gradlew.calls '-q jar' "$3"
  unchanged records.sum "$3 to preserve the records" results results/extra
}
# The probe commands show the counters and keep all the records.
# Unlike the partial measurements, they also run when results/machine.txt names another processor.
echo kept > results/extra/weight-counters.txt
other_processor
checksums results results/extra > records.sum || fail "Could not compute checksums before the probe commands"
while read -r target mode variants <&3; do
  VARIANTS=$variants make_probe "$target" \
    || fail "Expected make $target to exit with status 0. Got status $?: $(cat probe.out probe.err)"
  shows_counters "$mode" "$variants" "make $target"
  (unset VARIANTS; make_probe "$target") \
    || fail "Expected make $target without VARIANTS to exit with status 0. Got status $?: $(cat probe.out probe.err)"
  shows_counters "$mode" '' "make $target without VARIANTS"
  COUNTS_FAIL=1 VARIANTS=$variants make_probe "$target" \
    && fail "Expected make $target to fail with COUNTS_FAIL=1. Got exit status 0."
  shows_counters "$mode" "$variants" "make $target failed"
done 3<<'PROBES'
probe-weights weights field-3 static-13
probe-misses l1d single step64
probe-branches branches branch-sorted branch-random
PROBES
mkdir sysctl-stub
printf '#!/bin/sh\necho "$*"\n' > sysctl-stub/sysctl
chmod +x sysctl-stub/sysctl
echo old > results/extra/branch-misses.txt
echo old > results/extra/overlap-probe.txt
rm results/machine.txt
# A failed run of JMH keeps both records of the JMH runs of measure-extra
echo old > results/extra/GcDefault.json
echo old > results/extra/BranchNoSuperWord.json
for bench in 'LocalityBench.sum$' 'BranchBench.sumIfLarge$'; do
  FAILING=$bench BRANCHES_PASS=1 PATH="$here/sysctl-stub:$PATH" \
    make_fake -o check-tools -o demo-trace -o probe-gc measure-extra NATIVE_IMAGE="$here/fake-native-image" \
    && fail "measure-extra succeeded with a failing run of $bench"
  holds results/extra/GcDefault.json old "a failed run of $bench"
  holds results/extra/BranchNoSuperWord.json old "a failed run of $bench"
done
OVERLAP_FAILS=1 BRANCHES_PASS=1 PATH="$here/sysctl-stub:$PATH" make_fake -o check-tools -o demo-trace -o probe-gc \
  measure-extra NATIVE_IMAGE="$here/fake-native-image" && fail "measure-extra succeeded with OVERLAP_FAILS set"
grep -q 'fake-java fails' make.log || fail "make.log has no failure of fake-java: $(cat make.log)"
holds results/extra/overlap-probe.txt old
# One failing JVM of probe-gc stops measure-extra before its recipe, and the earlier record of the layout stays
echo old > results/extra/gc-layout.txt
FAILING=-XX:SurvivorRatio=2 BRANCHES_PASS=1 PATH="$here/sysctl-stub:$PATH" make_fake -o check-tools -o demo-trace \
  measure-extra NATIVE_IMAGE="$here/fake-native-image" && fail "measure-extra succeeded with a failing run of probe-gc"
grep -q 'fake-java fails' make.log || fail "make.log has no failure of fake-java: $(cat make.log)"
holds results/extra/gc-layout.txt old 'a failed run of probe-gc'
PATH="$here/sysctl-stub:$PATH" make_fake -o check-tools -o demo-trace -o probe-gc measure-extra \
  NATIVE_IMAGE="$here/fake-native-image" && fail "measure-extra passes with failing counters"
overlap="new output of -XX:CompileCommand=quiet -XX:CompileCommand=dontinline,meetup.cpu.OverlapProbe::sum* \
$jar meetup.cpu.OverlapProbe"
holds results/extra/overlap-probe.txt "$overlap"
holds results/extra/steady.txt "new output of -Dfeature.weight=0 $jar meetup.jit.ToggleSteadyMain"
holds results/extra/native.txt "$native"
holds results/extra/native-baked.txt "$baked"
holds results/extra/l1d-misses.txt "$(stub_lines l1d)"
holds results/extra/branch-misses.txt old
# Every record of the passing run must be new
for record in GcDefault.json BranchNoSuperWord.json stride-probe.txt cache-probe.txt overlap-probe.txt \
    cache-sizes.txt demo-no-osr.txt demo-single-compiler.txt demo-notify10.txt demo-interp-notify11.txt \
    demo-interp-notify12.txt demo-trace.txt gc-layout.txt steady.txt native.txt native-baked.txt l1d-misses.txt \
    branch-misses.txt StrideVectorized.json VectorSums.json ToggleWeights.json weight-counters.txt; do
  echo old > "results/extra/$record"
done
# The passing run makes the summary of demo-trace and the layout of probe-gc anew, so the old files stay out
echo 'old summary' > build/trace/summary.txt
echo 'old layout' > build/gc-layout.txt
# The records of the counters hold the default variants, whatever VARIANTS the environment sets
: > counter-calls.txt
VARIANTS=branch-sorted BRANCHES_PASS=1 PATH="$here/sysctl-stub:$PATH" make_fake -o check-tools measure-extra \
  NATIVE_IMAGE="$here/fake-native-image" || fail "measure-extra with passing counters: $(cat make.log)"
holds results/extra/stride-probe.txt "new output of -Xms2g -Xmx2g -XX:+AlwaysPreTouch $jar meetup.cpu.StrideProbe"
holds results/extra/cache-probe.txt "new output of -Xms3g -Xmx3g -XX:+AlwaysPreTouch -XX:CompileCommand=quiet \
-XX:CompileCommand=dontinline,meetup.cpu.CacheProbe::sum* $jar meetup.cpu.CacheProbe"
holds results/extra/overlap-probe.txt "$overlap" 'measure-extra'
holds results/extra/cache-sizes.txt \
  'hw.perflevel0.l1dcachesize hw.perflevel0.l2cachesize hw.perflevel1.l1dcachesize hw.perflevel1.l2cachesize'
demo="$jar meetup.jit.ToggleLiveDemo 100000 12"
holds results/extra/demo-no-osr.txt "new output of -XX:-UseOnStackReplacement $demo"
holds results/extra/demo-single-compiler.txt "new output of -XX:-TieredCompilation $demo"
holds results/extra/demo-notify10.txt "new output of -XX:Tier3BackedgeNotifyFreqLog=10 $demo"
holds results/extra/demo-interp-notify11.txt "new output of -XX:Tier0BackedgeNotifyFreqLog=11 $demo"
holds results/extra/demo-interp-notify12.txt "new output of -XX:Tier0BackedgeNotifyFreqLog=12 $demo"
# The run of the demo with the logs of HotSpot takes the size and the duration of the main demo
holds <(grep -F -- -Xlog:inlinecache= java-calls.txt) "-XX:+UnlockDiagnosticVMOptions -XX:+LogCompilation \
-XX:LogFile=build/trace/compilation.log -XX:+PrintTieredEvents -XX:+DisplayVMOutputToStderr \
-Xlog:inlinecache=trace:file=build/trace/inlinecache.log:uptime \
-Xlog:nmethod+barrier=trace:file=build/trace/osr.log:uptime $demo" 'measure-extra'
# The stub of the demo prints the reports of 9.5 s and 10.0 s, and the summary comes from the logs of the fixtures
holds results/extra/demo-trace.txt "t=  9.5 с  weight=0        83,429.5 нс/вызов
t= 10.0 с  weight=0           131.7 нс/вызов
$(cat tests/fixtures/demo-trace/expected-summary.txt)"
layout="-Xlog:gc+heap+coops=debug $jar meetup.memory.GcLayout"
holds results/extra/gc-layout.txt "new output of -XX:+UseG1GC -Xms3g -Xmx3g $layout
new output of -XX:+UseG1GC -Xms3g -Xmx3g -Xmn2g $layout
new output of -XX:+UseSerialGC -Xms3g -Xmx3g -Xmn2g -XX:SurvivorRatio=2 -XX:+AlwaysPreTouch $layout
new output of -XX:+UseSerialGC -Xms3g -Xmx3g -Xmn256m $layout" 'measure-extra'
holds results/extra/steady.txt "new output of -Dfeature.weight=0 $jar meetup.jit.ToggleSteadyMain" 'measure-extra'
holds results/extra/native.txt "$native" 'measure-extra'
holds results/extra/native-baked.txt "$baked" 'measure-extra'
holds results/extra/l1d-misses.txt "$(stub_lines l1d)" 'measure-extra'
holds results/extra/branch-misses.txt "$(stub_lines branches)"
holds results/extra/StrideVectorized.json "$vectorized" 'measure-extra'
holds results/extra/VectorSums.json "$sums" 'measure-extra'
holds results/extra/ToggleWeights.json "$weights" 'measure-extra'
holds results/extra/weight-counters.txt "$(stub_lines weights)"
# The prerequisite measure-weight-counters runs before the recipe of measure-extra
holds counter-calls.txt 'weights build/libs/benchmarks.jar
l1d build/libs/benchmarks.jar
branches build/libs/benchmarks.jar' 'measure-extra'
holds results/extra/GcDefault.json "$(result $benchmarks 'LocalityBench.sum$' -p size=10000000 \
  -p order=ALLOCATION,SORTED,SORTED_THEN_YOUNG_GC -jvmArgsAppend -XX:+UseG1GC -Xms3g -Xmx3g \
  -rf json -rff build/records/GcDefault.json)"
holds results/extra/BranchNoSuperWord.json "$(result $benchmarks 'BranchBench.sumIfLarge$' \
  -jvmArgsAppend -Xms1g -Xmx1g -XX:-UseSuperWord -rf json -rff build/records/BranchNoSuperWord.json)"
rm results/machine.txt

# A full measurement checks its tools before the first of its parts runs
mkdir tool-stubs
printf '#!/bin/sh\nexit 0\n' > tool-stubs/xcrun
printf '#!/bin/sh\necho "$*"\n' > tool-stubs/sysctl
printf '#!/bin/sh\nexit 0\n' > image
chmod +x tool-stubs/xcrun tool-stubs/sysctl image
tools() {
  PATH="$here/tool-stubs:$PATH" make_fake -o check-full -o check-quiet measure MAKE=true NATIVE_IMAGE="$here/image" "$@"
}
tools || fail "measure with every tool: $(cat make.log)"
tools NATIVE_IMAGE="$here/no-image" && fail "measure starts without native-image"
grep -q 'Нет native-image' make.log || fail "measure without native-image: $(cat make.log)"
[ ! -e results/incomplete ] || fail "a measure without its tools starts"

# A full measurement with a list of benchmarks or scripts would replace the records of the machine for some results
# only. Its parts are replaced with a program that fails, so a measure that starts leaves results/incomplete.
refusal='Полный замер идёт без BENCHES и NODE_SCRIPTS'
make_fake -o check-tools -o check-quiet measure MAKE=false BENCHES=StrideBench \
  && fail "measure starts with BENCHES on the command line"
grep -q "$refusal" make.log || fail "measure with BENCHES: $(cat make.log)"
NODE_SCRIPTS=stride make_fake -o check-tools -o check-quiet measure MAKE=false \
  && fail "measure starts with NODE_SCRIPTS in the environment"
grep -q "$refusal" make.log || fail "measure with NODE_SCRIPTS: $(cat make.log)"
[ ! -e results/incomplete ] || fail "a measure with a list of benchmarks or scripts starts"

# The checks of the machine of a full measurement are left out
full() {
  make_fake -o check-full -o check-tools -o check-quiet measure "$@"
}
FAIL=1 full && fail "measure passes with a failing benchmark"
grep -q 'fake-java fails' make.log || fail "measure fails before its benchmarks: $(cat make.log)"
[ -e results/incomplete ] || fail "a failed measure leaves no results/incomplete: $(cat make.log)"
make -s charts > charts.log 2>&1 && fail "charts are drawn after a failed measure"
grep -q 'Полный замер не закончен' charts.log || fail "charts after a failed measure: $(head -c 300 charts.log)"
# The parts of the full measurement are replaced with a program that passes and logs its arguments
printf '#!/bin/sh\necho "$*" > "%s/make-args.txt"\n' "$here" > fake-make
chmod +x fake-make
full MAKE="$here/fake-make" || fail "measure: $(cat make.log)"
[ ! -e results/incomplete ] || fail "a passed measure leaves results/incomplete"
holds make-args.txt 'FULL=1 measure-jmh measure-node measure-live measure-extra' 'a passed measure'

# Without a list measure-jmh and measure-node run every benchmark and every script whose record the charts read.
# A record that JMH_RECORDS or NODE_RECORDS left out would stay from an earlier run under the CPU of a new one.
for record in results/jmh/*.json; do echo old > "$record"; done
make_fake measure-jmh || fail "measure-jmh without BENCHES: $(cat make.log)"
for record in results/jmh/*.json; do
  bench=$(basename "$record" .json)
  holds "$record" "$(result $benchmarks "$bench" -rf json -rff "build/records/$bench.json")" \
    'measure-jmh without BENCHES'
done
for record in results/node/*.txt; do
  script=$(basename "$record" .txt)
  [ "$script" = version ] && continue
  printf "console.log('new %s');\n" "$script" > "node/$script.js"
  echo old > "$record"
done
make_fake measure-node || fail "measure-node without NODE_SCRIPTS: $(cat make.log)"
for record in results/node/*.txt; do
  script=$(basename "$record" .txt)
  [ "$script" = version ] || holds "$record" "new $script" 'measure-node without NODE_SCRIPTS'
done

echo "Замеры сохраняют прежние записи при отказе"
