#!/bin/bash
# Prints the machine code of a method from the standard input.
# HotSpot printed it with PrintAssembly and the library hsdis. The listing is the last C2 version of the method.
# With FIRST=1 in the environment it is the first one.
# With ONLY=1 the script fails when the output has more than one C2 version of the method.
# Versions that the JIT compiled for an entry in the middle of a loop do not count: the script skips them.
# The listing starts at the verified entry point and ends before the exception handler.
# An address inside the code of the method becomes an offset from the entry point,
# and an address of a jump outside it becomes <outside>.
# So the listing does not depend on where HotSpot placed the method.
# The pieces of an address that the method loads as constants stay as they are and may differ between runs.
#
# Usage: tools/hsdis-listing.sh <method as the log names it> < output.txt
# For example: tools/hsdis-listing.sh Scoring::scoreStatic < build/asm/score-static.txt
# The script fails when it finds no decoded instructions of a C2 version of the method: hsdis may be missing.
# It also fails when the section of the method does not end and when hsdis left some of its instructions undecoded.
set -o pipefail
if [ -z "$1" ]; then
    echo "Usage: $0 <method as the log names it> < output.txt" >&2
    exit 2
fi
awk -v name="$1" -v first="${FIRST:-0}" -v only="${ONLY:-0}" '
  function hex(text,    value, i, digit) {
    value = 0
    for (i = 1; i <= length(text); i++) {
      digit = index("0123456789abcdef", substr(text, i, 1)) - 1
      value = value * 16 + digit
    }
    return value
  }
  function named(line,    position, before) {
    position = index(line, name " (")
    if (position == 0) return 0
    before = substr(line, position - 1, 1)
    return before == " " || before == "." || before == ":"
  }
  function offsets(line, mnemonic,    out, digits, value) {
    out = ""
    while (match(line, /0x[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]+/)) {
      digits = substr(line, RSTART + 2, RLENGTH - 2)
      value = hex(digits)
      if (value >= low && value < high) out = out substr(line, 1, RSTART - 1) sprintf("+0x%x", value - base)
      else if (mnemonic ~ /^(b|b\.[a-z]+|bl|cbz|cbnz|tbz|tbnz|adr)$/) out = out substr(line, 1, RSTART - 1) "<outside>"
      else out = out substr(line, 1, RSTART + RLENGTH - 1)
      line = substr(line, RSTART + RLENGTH)
    }
    return out line
  }
  /^Compiled method \(c2\)/ {
    if (named($0)) versions++
    inside = named($0) && !(first && taken)
    if (inside) { delete rows; delete kinds; n = 0; taken = 1; code = 0; ended = 0; instructions = 0; base = -1 }
    next
  }
  /^Compiled method/ { inside = 0 }
  inside && /^ main code +\[0x[0-9a-f]+,0x[0-9a-f]+\]/ {
    range = $0
    sub(/^ main code +\[0x/, "", range)
    low = hex(substr(range, 1, index(range, ",") - 1))
    sub(/^[0-9a-f]+,0x/, "", range)
    high = hex(substr(range, 1, index(range, "]") - 1))
  }
  inside && /^\[Verified Entry Point\]/ { code = 1; next }
  # The entry point is the address of the first line of code, also when hsdis could not decode its bytes
  inside && code && base < 0 && /^  0x[0-9a-f]+:/ { base = hex(substr($1, 3, length($1) - 3)) }
  inside && /^\[(Exception Handler|Stub Code|Deopt Handler Code|\/Disassembly)\]/ { if (code) ended = 1; code = 0 }
  inside && code && /^  0x[0-9a-f]+:[ \t]+[a-z][a-z0-9.]*\t/ {
    address = $1
    sub(/:$/, "", address)
    value = hex(substr(address, 3))
    line = $0
    sub(/^  0x[0-9a-f]+:[ \t]+/, "", line)
    mnemonic = line
    sub(/[ \t].*$/, "", mnemonic)
    gsub(/\t+/, " ", line)
    gsub(/ +;/, "  ;", line)
    rows[++n] = sprintf("+0x%x: ", value - base) offsets(line, mnemonic)
    instructions++
    next
  }
  inside && code && /^ +;[ *]/ {
    line = $0
    gsub(/^ +/, "    ", line)
    gsub(/\t+/, " ", line)
    rows[++n] = offsets(line, "")
  }
  END {
    if (instructions == 0) {
      print "Нет декодированных инструкций C2 для " name ": проверьте, что hsdis установлена" > "/dev/stderr"
      exit 1
    }
    if (!ended) { print "Секция метода " name " не закончилась: вывод оборван" > "/dev/stderr"; exit 1 }
    # An ARM64 instruction takes 4 bytes. For bytes that hsdis cannot decode it prints .byte, which is no instruction.
    if (instructions * 4 != high - base) {
      print "В листинге метода " name " есть пропуск: команды занимают " instructions * 4 " байт," \
        " а код от точки входа " high - base > "/dev/stderr"
      exit 1
    }
    if (only && versions > 1) {
      print "У метода " name " версий C2 в выводе: " versions ". Нужна одна" > "/dev/stderr"
      exit 1
    }
    for (i = 1; i <= n; i++) print rows[i]
  }'
