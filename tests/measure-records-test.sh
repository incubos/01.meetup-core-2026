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

# Checks that the file holds the line and nothing else
holds() {
  printf '%s\n' "$2" | cmp -s - "$1" || fail "$1 holds «$(head -c 80 "$1")», expected the line «${2}»"
}

# The records of the machine of the repository would stop a partial measurement on another machine
rm results/machine.txt results/node/version.txt

# With -rff the stub writes a result at the path after it. In every run it writes a file jit.log.
# The stub fails for the benchmark Bad or when FAIL is nonempty.
# For OverlapProbe it prints a line of its own, and it fails when OVERLAP_FAILS is nonempty.
cat > fake-java <<'JAVA'
#!/bin/bash
bench=
output='new output'
while [ $# -gt 0 ]; do
  case $1 in
    -rff) printf '[ { "jvm" : "/path/java", "new" : true } ]\n' > "$2"; shift ;;
    Good|Bad) bench=$1 ;;
    meetup.cpu.OverlapProbe) output='new passes'; [ -z "${OVERLAP_FAILS:-}" ] || bench=Bad ;;
  esac
  shift
done
echo "$output"
echo 'scoreDynamic new event' > jit.log
if [ "$bench" = Bad ] || [ -n "${FAIL:-}" ]; then
  echo 'fake-java fails' >&2
  exit 1
fi
JAVA
chmod +x fake-java
# A stub of Gradle stands for the build of the jar, which some targets run
printf '#!/bin/sh\nexit 0\n' > gradlew
make_fake() {
  make -s JAVA="$here/fake-java" "$@" > make.log 2>&1
}

# The first script of Node passes, and the second one prints a line and fails
printf "console.log('new constant, MASK ' + process.env.MASK);\n" > node/constant.js
printf "console.log('partial'); process.exit(1);\n" > node/stride.js
echo old > results/node/constant.txt
echo old > results/node/stride.txt
# The recipes set the mask of the loops themselves
MASK=7 make_fake measure-node NODE_SCRIPTS='constant stride' && fail "measure-node passes with a failing script"
holds results/node/constant.txt 'new constant, MASK 0'
holds results/node/stride.txt old
MASK=7 make_fake node-constant || fail "node-constant: $(cat make.log)"
grep -q '^new constant, MASK 0$' make.log || fail "node-constant passes another mask: $(cat make.log)"
# A partial measurement refuses a version of Node other than the recorded one and keeps the record
recorded=$(cat results/node/version.txt)
echo v0.0.1 > results/node/version.txt
echo kept > results/node/constant.txt
make_fake measure-node NODE_SCRIPTS=constant && fail "measure-node passes with another version of Node"
grep -qF "Версия Node изменилась: в results/node/version.txt записано «v0.0.1», сейчас «$(node --version)»" \
  make.log || fail "measure-node with another version of Node: $(cat make.log)"
holds results/node/version.txt v0.0.1
holds results/node/constant.txt kept
echo "$recorded" > results/node/version.txt

echo old > results/jmh/Good.json
echo old > results/jmh/Bad.json
make_fake measure-jmh BENCHES='Good Bad' && fail "measure-jmh passes with a failing benchmark"
holds results/jmh/Good.json '[ { "jvm" : "java", "new" : true } ]'
holds results/jmh/Bad.json old

echo old > results/live/toggle.txt
echo old > results/live/jit.txt
FAIL=1 make_fake measure-live && fail "measure-live passes with a failing demo"
holds results/live/toggle.txt old
holds results/live/jit.txt old
make_fake measure-live || fail "measure-live: $(cat make.log)"
holds results/live/toggle.txt 'new output'
holds results/live/jit.txt 'scoreDynamic new event'

echo old > results/extra/StrideVectorized.json
FAIL=1 make_fake measure-vectorized && fail "measure-vectorized passes with a failing benchmark"
holds results/extra/StrideVectorized.json old
make_fake measure-vectorized || fail "measure-vectorized: $(cat make.log)"
holds results/extra/StrideVectorized.json '[ { "jvm" : "java", "new" : true } ]'

echo old > results/extra/VectorSums.json
FAIL=1 make_fake measure-vector-sums && fail "measure-vector-sums passes with a failing benchmark"
holds results/extra/VectorSums.json old
make_fake measure-vector-sums || fail "measure-vector-sums: $(cat make.log)"
holds results/extra/VectorSums.json '[ { "jvm" : "java", "new" : true } ]'

echo old > results/extra/ToggleWeights.json
FAIL=1 make_fake measure-weights \
  && fail "Expected make measure-weights to fail after a benchmark error, but make exited with status 0"
holds results/extra/ToggleWeights.json old
make_fake measure-weights || fail "Expected make measure-weights to succeed, but it failed: $(cat make.log)"
holds results/extra/ToggleWeights.json '[ { "jvm" : "java", "new" : true } ]'

# The test skips demo-trace and probe-gc, so it creates the two files that measure-extra copies.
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
# Creates an executable file at the path that follows -o. When run, the file prints a line with its own name.
cat > fake-native-image <<'IMAGE'
#!/bin/sh
while [ $# -gt 0 ]; do
  [ "$1" = -o ] && image=$2
  shift
done
printf '#!/bin/sh\necho "new image of %s"\n' "$(basename "$image")" > "$image"
chmod +x "$image"
IMAGE
chmod +x fake-native-image
cat > tools/xctrace-counts.sh <<'COUNTS'
#!/bin/sh
echo "counts of $1"
[ "$1" != branches ] || [ -n "${BRANCHES_PASS:-}" ]
COUNTS
mkdir sysctl-stub
printf '#!/bin/sh\necho "$*"\n' > sysctl-stub/sysctl
chmod +x sysctl-stub/sysctl
echo old > results/extra/branch-misses.txt
echo old > results/extra/overlap-probe.txt
rm results/machine.txt
OVERLAP_FAILS=1 BRANCHES_PASS=1 PATH="$here/sysctl-stub:$PATH" make_fake -o check-tools -o demo-trace -o probe-gc \
  measure-extra NATIVE_IMAGE="$here/fake-native-image" && fail "measure-extra succeeded with OVERLAP_FAILS set"
grep -q 'fake-java fails' make.log || fail "make.log has no failure of fake-java: $(cat make.log)"
holds results/extra/overlap-probe.txt old
PATH="$here/sysctl-stub:$PATH" make_fake -o check-tools -o demo-trace -o probe-gc measure-extra \
  NATIVE_IMAGE="$here/fake-native-image" && fail "measure-extra passes with failing counters"
holds results/extra/overlap-probe.txt 'new passes'
holds results/extra/steady.txt 'new output'
holds results/extra/native.txt 'new image of toggles-native'
holds results/extra/native-baked.txt 'new image of toggles-native-baked'
holds results/extra/l1d-misses.txt 'counts of l1d'
holds results/extra/branch-misses.txt old
echo old > results/extra/StrideVectorized.json
echo old > results/extra/VectorSums.json
echo old > results/extra/ToggleWeights.json
BRANCHES_PASS=1 PATH="$here/sysctl-stub:$PATH" make_fake -o check-tools -o demo-trace -o probe-gc measure-extra \
  NATIVE_IMAGE="$here/fake-native-image" || fail "measure-extra with passing counters: $(cat make.log)"
holds results/extra/branch-misses.txt 'counts of branches'
holds results/extra/StrideVectorized.json '[ { "jvm" : "java", "new" : true } ]'
holds results/extra/VectorSums.json '[ { "jvm" : "java", "new" : true } ]'
holds results/extra/ToggleWeights.json '[ { "jvm" : "java", "new" : true } ]'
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

# The checks of the machine of a full measurement are left out
full() {
  make_fake -o check-full -o check-tools -o check-quiet measure "$@"
}
FAIL=1 full && fail "measure passes with a failing benchmark"
grep -q 'fake-java fails' make.log || fail "measure fails before its benchmarks: $(cat make.log)"
[ -e results/incomplete ] || fail "a failed measure leaves no results/incomplete: $(cat make.log)"
make -s charts > charts.log 2>&1 && fail "charts are drawn after a failed measure"
grep -q 'Полный замер не закончен' charts.log || fail "charts after a failed measure: $(head -c 300 charts.log)"
# The parts of the full measurement are replaced with a program that passes
full MAKE=true || fail "measure: $(cat make.log)"
[ ! -e results/incomplete ] || fail "a passed measure leaves results/incomplete"

echo "Замеры сохраняют прежние записи при отказе"
