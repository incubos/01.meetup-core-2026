#!/bin/bash
# Prints what the logs of make demo-trace show about the slow window of the demo: the calls of scoreDynamic that
# start in the interpreter and the versions of the loop of main around them.
#
# The first lines name every version of scoreDynamic that C2 compiled for an entry in the middle of the loop:
# when HotSpot installed it, how many times HotSpot made it not entrant
# and how many dependencies on the target of a call site it has.
# The next line gives the same count of dependencies for the versions that C2 compiled for a regular call.
# HotSpot logs a dependency when the compiler declares it and once more in the list of the compilation, so the
# script counts the different lines.
#
# Then the script prints a table with a row for a second of the JVM.
# The row gives the number of the events of the back branch counter of the interpreter in scoreDynamic in that second
# and the number of the lines "Running osr nmethod entry barrier" of the OSR versions listed above.
# A second without such events and lines has no row.
# When the logs have no line that sets the call of scoreDynamic to the interpreter, the script says so after the table
# and ends.
#
# The timeline has the moments when HotSpot installed a version of the loop of main or a C2 version of scoreDynamic
# for a regular call.
# It has the moments when HotSpot made such a version not entrant and when the call of scoreDynamic was set to the
# interpreter.
# The row of such a call names the compiled version that holds the call: the one whose code range in the compilation
# log has the address of the call.
# Around the last of them it has the notifications of the back branch counter of main and the first and the last
# event of the interpreter in scoreDynamic.
#
# The last lines are counts around the binding: the last line "set to interpreter" of the call of scoreDynamic.
# The events of the window are the events of the interpreter in scoreDynamic that are not earlier
# than 2 ms before the binding. When the logs have no such event, the script ends without the last lines.
# First the script counts the events of the window and the barrier lines from the first of these events
# to the last one, with a millisecond added on each side for the barrier lines.
# Then it counts the events of the interpreter in scoreDynamic before the window.
# Then it counts the events of the window between the first two notifications that the C1 code of main
# sent in the two seconds after the binding. When the log has fewer than two such notifications, it says so instead.
# Finally it counts the lines of the inline cache log about scoreDynamic that follow the line of the binding.
#
# Usage: tools/demo-trace-summary.sh <directory with the logs>
set -euo pipefail
export LC_ALL=C
if [ $# -ne 1 ]; then
    echo "Usage: $0 <directory with the logs>" >&2
    exit 2
fi
dir=$1
for log in compilation.log tiered.log osr.log inlinecache.log; do
    if [ ! -s "$dir/$log" ]; then
        echo "Журнала $log нет или он пуст" >&2
        exit 1
    fi
done
method="method='meetup.jit.Scoring scoreDynamic ([J)J'"
attribute() {
    sed -E "s/.* $1='([^']*)'.*/\1/"
}
# The number of dependencies on the target of a call site that the log lists inside the task of a compilation.
# The function fails when the log does not hold exactly one complete task of this compilation.
targets() {
    awk -v id="$1" '
      index($0, "<task compile_id=\x27" id "\x27 ") == 1 { inside = 1; opened++ }
      inside && /<dependency type=\x27call_site_target_value\x27/ && !seen[$0]++ { count++ }
      inside && /<\/task>/ { inside = 0; closed++ }
      END {
        if (opened != 1 || closed != 1) {
          print "В compilation.log элементов task с compile_id " id ": открыто " opened + 0 ", закрыто " closed + 0 \
            ". Нужен ровно один полностью записанный элемент task" > "/dev/stderr"
          exit 1
        }
        print count + 0
      }' "$dir/compilation.log"
}

compiled=$(grep "<nmethod " "$dir/compilation.log" | grep "compiler='c2'" | grep -F "$method" || true)
entered=$(grep "compile_kind='osr'" <<< "$compiled" || true)
if [ -z "$entered" ]; then
    echo "В журнале компиляции нет OSR-версии scoreDynamic от C2" >&2
    exit 1
fi
addresses=""
while IFS= read -r version; do
    id=$(attribute compile_id <<< "$version")
    dropped=$(grep "<make_not_entrant " "$dir/compilation.log" | grep -c "compile_id='$id' compile_kind='osr'" || true)
    count=$(targets "$id")
    echo "OSR-версия scoreDynamic от C2: компиляция $id, установлена на $(attribute stamp <<< "$version") с," \
        "сбросов: $dropped, зависимостей call_site_target_value: $count"
    addresses="$addresses $(attribute address <<< "$version")"
done <<< "$entered"
regular=""
while IFS= read -r version; do
    if [ -n "$version" ]; then
        count=$(targets "$(attribute compile_id <<< "$version")")
        regular="$regular $count"
    fi
done <<< "$(grep -v "compile_kind='osr'" <<< "$compiled" || true)"
echo "Обычные версии scoreDynamic от C2, зависимостей call_site_target_value у каждой:${regular:- нет версий}"

awk -v addresses="$addresses" '
  BEGIN { count = split(addresses, list, " "); for (i = 1; i <= count; i++) wanted[list[i]] = 1 }
  FNR == 1 { file++ }
  file == 1 && /Running osr nmethod entry barrier: / && ($NF in wanted) {
    time = $1
    gsub(/[^0-9.]/, "", time)
    barrier[int(time)]++
    seen[int(time)] = 1
  }
  file == 2 && /loop level=0 \[meetup\.jit\.Scoring\.scoreDynamic\(/ {
    time = $1
    sub(/:$/, "", time)
    events[int(time)]++
    seen[int(time)] = 1
  }
  END {
    print "секунда JVM   событий интерпретатора   строк барьера входа"
    for (second = 0; second <= 86400; second++) {
      if (second in seen) printf "%11d   %22d   %19d\n", second, events[second], barrier[second]
    }
  }' "$dir/osr.log" "$dir/tiered.log"

# The moments when a call of scoreDynamic was set to the interpreter, each with the address of the call.
# The summary takes the last one as the start of the slow window.
bounds=$({ grep "'scoreDynamic'" "$dir/inlinecache.log" || true; } | { grep 'set to interpreter' || true; } \
    | sed -E 's/^\[([0-9.]+)s\] DC@0x([0-9a-f]+):.*/\1=\2/' | tr '\n' ' ')
if [ -z "$bounds" ]; then
    echo "Вызов scoreDynamic не привязывался к интерпретатору"
    exit 0
fi
bound=${bounds% }
bound=${bound##* }
bound=${bound%%=*}
echo "хронология, время по часам JVM"
awk -v bounds="$bounds" -v bound="$bound" -v window="$dir/window.txt" '
  function field(name,    rest) {
    rest = $0
    if (!sub(".* " name "=\x27", "", rest)) return ""
    sub("\x27.*", "", rest)
    return rest
  }
  function compiler(    name) {
    name = field("compiler")
    return name == "c2" ? "C2" : "C1"
  }
  function row(time, text) {
    printf "%.3f\t%s\n", time, text
  }
  function hex(text,    number, i) {
    number = 0
    for (i = 1; i <= length(text); i++) number = number * 16 + index("0123456789abcdef", substr(text, i, 1)) - 1
    return number
  }
  FNR == 1 { file++ }
  file == 1 && /^<nmethod / {
    id = field("compile_id")
    # The code range of every compiled version, to find the one that holds a call
    versions++
    low[versions] = hex(substr(field("address"), 3))
    high[versions] = low[versions] + field("size")
    born[versions] = field("stamp") + 0
    name = field("method")
    sub(/ \(.*/, "", name)
    sub(/.* /, "", name)
    label[versions] = (field("compile_kind") == "osr" ? "OSR-версии " : "обычной версии ") name " от " compiler() \
      ", компиляция " id
    if (index($0, "method=\x27meetup.jit.ToggleLiveDemo main ") && field("compile_kind") == "osr") {
      owner[id] = "main: OSR-версия от " compiler()
      row(field("stamp"), "main: установлена OSR-версия от " compiler() ", компиляция " id)
    }
    if (index($0, "method=\x27meetup.jit.Scoring scoreDynamic ") && field("compiler") == "c2") {
      owner[id] = "scoreDynamic: " (field("compile_kind") == "osr" ? "OSR-версия" : "обычная версия") " от C2"
      if (field("compile_kind") != "osr") {
        row(field("stamp"), "scoreDynamic: установлена обычная версия от C2, компиляция " id)
      }
    }
  }
  file == 1 && /^<make_not_entrant / {
    id = field("compile_id")
    if (id in owner) row(field("stamp"), owner[id] ", компиляция " id ", сброшена: " field("reason"))
  }
  file == 2 && / \[loop level=[0-9] \[/ {
    # The time ends with a colon. The addition turns the text into a number.
    time = $1 + 0
    if (index($0, "[loop level=0 [meetup.jit.Scoring.scoreDynamic(")) {
      # The log of the inline cache rounds its time to a millisecond, so the first event may stand just before it
      if (time < bound - 0.002) {
        before++
      } else {
        if (!first) first = time
        last = time
        if (notices == 1) between++
      }
    } else if (time >= bound - 1 && time <= bound + 2) {
      if (index($0, "[loop level=3 [meetup.jit.ToggleLiveDemo.main(")) {
        edges = $0
        sub(/.* total=[0-9]+,/, "", edges)
        sub(/ .*/, "", edges)
        row(time, "main: уведомление счётчика цикла из кода C1, обратных переходов " edges)
        if (time > bound) notices++
      } else if (index($0, "[loop level=0 [meetup.jit.ToggleLiveDemo.main(")) {
        row(time, "main: событие счётчика цикла в интерпретаторе")
      }
    }
  }
  END {
    count = split(bounds, list, " ")
    for (i = 1; i <= count; i++) {
      split(list[i], call, "=")
      holder = "неизвестного кода"
      # A later version can take the place of an earlier one, so the last version installed before the call wins
      for (version = 1; version <= versions; version++) {
        inside = hex(call[2]) >= low[version] && hex(call[2]) < high[version]
        if (inside && born[version] <= call[1] + 0.001) holder = label[version]
      }
      row(call[1], "scoreDynamic: вызов из " holder ", привязан к интерпретатору")
    }
    if (first) {
      row(first, "scoreDynamic: первое событие интерпретатора, не раньше чем за 2 мс до привязки")
      row(last, "scoreDynamic: последнее событие интерпретатора")
    }
    printf "%.6f %.6f %d %d\n", first, last, before, (notices >= 2 ? between : -1) > window
  }' "$dir/compilation.log" "$dir/tiered.log" | sort -s -n -k1,1 | awk -F'\t' '{ printf "%8s с  %s\n", $1, $2 }'

read -r first last before between < "$dir/window.txt"
if [ "$first" = "0.000000" ]; then
    exit 0
fi
# The events and the barrier lines from the first event after the call was set to the interpreter to the last one.
# The first event may stand up to 2 ms before the binding, because the log of the inline cache rounds its time to a
# millisecond. The log of the barrier does the same, so its lines are taken a millisecond wider.
awk -v addresses="$addresses" -v first="$first" -v last="$last" -v before="$before" -v between="$between" '
  BEGIN { count = split(addresses, list, " "); for (i = 1; i <= count; i++) wanted[list[i]] = 1 }
  FNR == 1 { file++ }
  file == 1 && /Running osr nmethod entry barrier: / && ($NF in wanted) {
    time = $1
    gsub(/[^0-9.]/, "", time)
    if (time + 0 >= first - 0.001 && time + 0 <= last + 0.001) barrier++
  }
  file == 2 && /loop level=0 \[meetup\.jit\.Scoring\.scoreDynamic\(/ {
    time = $1 + 0
    if (time >= first && time <= last) events++
  }
  END {
    print "от первого события после привязки до последнего: событий интерпретатора " events + 0 \
      ", строк барьера входа " barrier + 0
    print "событий интерпретатора до привязки: " before
    if (between >= 0) {
      print "событий интерпретатора между первыми двумя уведомлениями main после привязки: " between
    } else {
      print "за две секунды после привязки в журнале меньше двух уведомлений main из кода C1:" \
        " события между ними не посчитаны"
    }
  }' "$dir/osr.log" "$dir/tiered.log"
# The lines after the line of the last binding, by the order of the file: the log has a millisecond for its clock
after=$({ grep "'scoreDynamic'" "$dir/inlinecache.log" || true; } \
    | awk '/set to interpreter/ { count = 0; next } { count++ } END { print count + 0 }')
echo "строк журнала inline cache о scoreDynamic после привязки: $after"
