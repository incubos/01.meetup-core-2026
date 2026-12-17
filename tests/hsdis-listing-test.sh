#!/bin/bash
# Checks that tools/hsdis-listing.sh cuts the listing of a method out of a small output of PrintAssembly
# and fails when an instruction of the method is missing from the output
set -u -o pipefail
root=$(cd "$(dirname "$0")/.." && pwd) || exit 1
here=$(mktemp -d "${TMPDIR:-/tmp}/hsdis-listing-test.XXXXXX") || exit 1
trap 'rm -rf "$here"' EXIT

fail() {
  echo "FAIL $1" >&2
  exit 1
}

# Prints an output of PrintAssembly for a method with 16 bytes of main code. The arguments are the lines of its code.
output() {
  printf '%s\n' \
    'Compiled method (c2) 58   95       4       meetup.jit.Scoring::scoreStatic (44 bytes)' \
    ' main code      [0x0000000100001000,0x0000000100001010] = 16' \
    '[Disassembly]' \
    '[Verified Entry Point]'
  printf '%b\n' "$@"
  printf '%s\n' '[Exception Handler]'
}
nop='  0x0000000100001000:   nop\t\t'
cbz='  0x0000000100001004:   cbz\t\tw10, #0x10000100c'
mov='  0x0000000100001008:   mov\t\tx0, xzr'
ret='  0x000000010000100c:   ret\t\t'
extract() {
  "$root/tools/hsdis-listing.sh" Scoring::scoreStatic > "$here/listing.s" 2> "$here/errors.txt"
}

output "$nop" "$cbz" "$mov" "$ret" | extract \
  || fail "Expected the listing of an intact method. Got: $(cat "$here/errors.txt")"
printf '%s\n' '+0x0: nop ' '+0x4: cbz w10, #+0xc' '+0x8: mov x0, xzr' '+0xc: ret ' | diff -u - "$here/listing.s" \
  || fail "Expected another listing of the intact method. See the differences above."

# Fails unless the script refused the listing because its instructions take 12 of the 16 bytes of code
gap() {
  grep -qF 'есть пропуск: команды занимают 12 байт, а код от точки входа 16' "$here/errors.txt" \
    || fail "Expected the message about the gap for $1. Got: $(cat "$here/errors.txt")"
}

# hsdis prints .byte for the bytes of an instruction that it cannot decode
byte='.byte\t\t0x00, 0x7a, 0xb7, 0x23'
output "$nop" "$cbz" "  0x0000000100001008:   $byte" "$ret" | extract \
  && fail "Expected a failure for an undecoded third instruction. Got: $(cat "$here/listing.s")"
gap 'an undecoded third instruction'
output "  0x0000000100001000:   $byte" "$cbz" "$mov" "$ret" | extract \
  && fail "Expected a failure for an undecoded first instruction. Got: $(cat "$here/listing.s")"
gap 'an undecoded first instruction'

# The last instruction of the main code is missing
output "$nop" "$cbz" "$mov" | extract \
  && fail "Expected a failure for a missing last instruction. Got: $(cat "$here/listing.s")"
gap 'a missing last instruction'

echo "Листинги hsdis без пропусков"
