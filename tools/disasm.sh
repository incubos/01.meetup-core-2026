#!/bin/bash
# Prints the instructions of the last C2 version of a method, from the output of HotSpot with PrintNMethods on the
# standard input. The JVM prints the code as hex words because it has no disassembler library. The script turns the
# words into bytes and disassembles them with llvm-mc. The listing ends at the first ret, or after the
# number of lines of the second argument that follow it.
#
# With FIRST=1 in the environment the script takes the first C2 version instead of the last one.
# Usage: tools/disasm.sh <method name as in the line "Compiled method (c2)"> [lines after ret] < output.txt
# For example: tools/disasm.sh Scoring::score < build/asm/scoring.txt
# The code is for ARM64. Without llvm-mc in LLVM_MC or in the Homebrew package llvm the script fails.
set -o pipefail
# Prints every line, then stops at the first ret or after the given number of lines that follow it
until_ret='{ print } done { if (++seen >= after) exit } /^\tret$/ { done = 1; if (after == 0) exit }'
llvm_mc="${LLVM_MC:-$(brew --prefix llvm 2> /dev/null)/bin/llvm-mc}"
if [ ! -x "$llvm_mc" ]; then
    echo "Нет llvm-mc: поставьте llvm (brew install llvm) или задайте LLVM_MC" >&2
    exit 1
fi
awk -v name="$1" -v first="${FIRST:-0}" '
  /^Compiled method \(c2\)/ {
    inside = index($0, name " (") > 0 && !(first && taken)
    if (inside) { delete lines; n = 0; taken = 1 }
    next
  }
  /^Compiled method/ { inside = 0 }
  inside && /^ +0x[0-9a-f]+: [0-9a-f][0-9a-f][0-9a-f][0-9a-f] / {
    sub(/^ +0x[0-9a-f]+: /, "")
    gsub(/ \|/, "")
    lines[++n] = $0
  }
  inside && /^\[Stub Code\]|^\[Deopt Handler Code\]/ { inside = 0 }
  END {
    if (n == 0) { print "Нет кода C2 для " name > "/dev/stderr"; exit 1 }
    for (i = 1; i <= n; i++) {
      count = split(lines[i], words, " ")
      for (j = 1; j <= count; j++) {
        printf "0x%s 0x%s ", substr(words[j], 1, 2), substr(words[j], 3, 2)
      }
      printf "\n"
    }
  }' | "$llvm_mc" --disassemble --triple=arm64 | awk -v after="${2:-0}" "$until_ret"
