#!/bin/bash
# Reads the output of Node with --print-opt-code from the standard input.
# Prints the machine code of the function that the argument names.
# The output must hold one version of that function made by TurboFan, so run Node with --no-use-osr.
# The listing is complete: its last instruction ends at the size that V8 gives for the code.
# The address of an instruction becomes an offset from the start of the code, as in the listings of HotSpot.
# A jump out of the code gets <outside>.
# The comments of V8 are dropped: they hold addresses of objects, which change between runs.
#
# Usage: tools/v8-listing.sh <function> < output.txt
# For example: tools/v8-listing.sh literalZero < build/v8/literal-zero.txt
set -o pipefail
if [ -z "$1" ]; then
    echo "Usage: $0 <function> < output.txt" >&2
    exit 2
fi
awk -v name="$1" '
  function hex(text,    value, i) {
    value = 0
    for (i = 1; i <= length(text); i++) value = value * 16 + index("0123456789abcdef", substr(text, i, 1)) - 1
    return value
  }
  /^--- Optimized code ---/ { header = 1; inside = 0; kind = ""; compiler = ""; found = ""; next }
  header && /^kind = / { kind = $3 }
  header && /^name = / { found = substr($0, 8) }
  header && /^compiler = / { compiler = $3 }
  header && /^Instructions \(size = [0-9]+\)/ {
    header = 0
    inside = found == name
    if (inside) {
      versions++
      turbofan = kind == "TURBOFAN_JS" && compiler == "turbofan"
      size = $4
      sub(/\)/, "", size)
      base = -1
      count = 0
    }
    next
  }
  # The comments of V8 stand on lines of their own, indented, and the section ends at the next heading
  inside && /^0x[0-9a-f]+ +[0-9a-f]+ +[0-9a-f]+ +[a-z]/ {
    address = hex(substr($1, 3))
    if (base < 0) base = address
    line = $0
    sub(/^0x[0-9a-f]+ +[0-9a-f]+ +[0-9a-f]+ +/, "", line)
    sub(/ *;;.*$/, "", line)
    # A jump names its target twice: as a distance and as an address. The listing keeps the offset of the target.
    if (match(line, /#[+-]0x[0-9a-f]+ \(addr 0x[0-9a-f]+\)/)) {
      target = substr(line, RSTART, RLENGTH)
      sub(/^.*\(addr 0x/, "", target)
      sub(/\)$/, "", target)
      if (hex(target) >= base && hex(target) < base + size) {
        line = substr(line, 1, RSTART - 1) sprintf("#+0x%x", hex(target) - base) substr(line, RSTART + RLENGTH)
      } else {
        line = substr(line, 1, RSTART - 1) "<outside>" substr(line, RSTART + RLENGTH)
      }
    }
    sub(/ \(addr 0x[0-9a-f]+\)/, "", line)
    sub(/ +$/, "", line)
    rows[++count] = sprintf("+0x%x: %s", address - base, line)
    last = address - base
    next
  }
  inside && /^[A-Za-z-]/ { inside = 0 }
  END {
    if (versions != 1) {
      print "Оптимизированных версий функции " name " в выводе: " versions + 0 ", нужна одна" > "/dev/stderr"
      exit 1
    }
    if (!turbofan) {
      print "Функцию " name " скомпилировал не TurboFan" > "/dev/stderr"
      exit 1
    }
    if (count == 0 || last + 4 != size) {
      print "Листинг функции " name " не полный: кончается на " last + 4 ", размер " size > "/dev/stderr"
      exit 1
    }
    for (i = 1; i <= count; i++) print rows[i]
  }'
