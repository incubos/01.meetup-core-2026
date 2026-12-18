#!/bin/bash
# Checks that tools/hsdis-listing.sh cuts the listing of a method out of a small output of PrintAssembly
# and fails when an instruction of the method is missing from the output.
# Of two regular C2 versions it takes the last one or, with FIRST=1, the first one. With ONLY=1 it refuses both.
# A version for an entry in the middle of a loop counts for none of these choices.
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

# Prints one C2 version of the method with 8 bytes of main code: the text after the name of the method,
# the address of the code without its last three digits and the first instruction. A version that the JIT compiled for
# an entry in the middle of a loop has the bytecode index after the name.
version() {
  printf '%s\n' \
    "Compiled method (c2) 58   95       4       meetup.jit.Scoring::scoreStatic$1 (44 bytes)" \
    " main code      [0x${2}000,0x${2}008] = 8" \
    '[Disassembly]' \
    '[Verified Entry Point]'
  printf '%b\n' "  0x${2}000:   $3" "  0x${2}004:   ret\t\t"
  printf '%s\n' '[Exception Handler]'
}
first='0000000100002'
osr='0000000100003'
last='0000000100004'
# Two regular versions with an entry version between them
versions() {
  version '' "$first" 'nop\t\t'
  version ' @ 12' "$osr" 'mov\t\tx0, xzr'
  version '' "$last" 'mov\t\tx1, xzr'
}
versions | extract || fail "Expected the listing of the last version. Got: $(cat "$here/errors.txt")"
printf '%s\n' '+0x0: mov x1, xzr' '+0x4: ret ' | diff -u - "$here/listing.s" \
  || fail "Expected the listing of the last regular version. See the differences above."
versions | FIRST=1 extract || fail "Expected the listing of the first version. Got: $(cat "$here/errors.txt")"
printf '%s\n' '+0x0: nop ' '+0x4: ret ' | diff -u - "$here/listing.s" \
  || fail "Expected the listing of the first regular version with FIRST=1. See the differences above."
versions | ONLY=1 extract \
  && fail "Expected a failure for two regular versions with ONLY=1. Got: $(cat "$here/listing.s")"
grep -qF 'версий C2 в выводе: 2' "$here/errors.txt" \
  || fail "Expected the message about two versions with ONLY=1. Got: $(cat "$here/errors.txt")"
# The entry version does not count as a second version
{ version '' "$first" 'nop\t\t'; version ' @ 12' "$osr" 'mov\t\tx0, xzr'; } | ONLY=1 extract \
  || fail "Expected the listing of the only regular version with ONLY=1. Got: $(cat "$here/errors.txt")"
printf '%s\n' '+0x0: nop ' '+0x4: ret ' | diff -u - "$here/listing.s" \
  || fail "Expected the listing of the only regular version. See the differences above."

echo "Листинги hsdis без пропусков"
