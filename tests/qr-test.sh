#!/bin/bash
# Checks make qr: it must pass the URL from the line «Код и слайды: …» to qrencode
# and write this URL into the description of the SVG.
# When make qr refuses the slides or qrencode fails, the earlier SVG must stay as it was.
# Without set -e the test would go on after a failed cd and overwrite slides/slides.md of the working tree.
set -eu -o pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
here=$(mktemp -d "${TMPDIR:-/tmp}/qr-test.XXXXXX")
trap 'rm -rf "$here"' EXIT
mkdir "$here/slides" "$here/stub"
cp "$root/Makefile" "$here/"
cd "$here"

fail() {
  echo "FAIL $1" >&2
  exit 1
}

# The stub prints an SVG even when it fails, so the test notices a recipe that writes the output of a failed run.
# The file qrencode.called shows that the stub ran.
cat > stub/qrencode <<'STUB'
#!/bin/bash
: > qrencode.called
printf '%s\n' "$@" '<svg stub="yes">' '<path/>' '</svg>'
[ -z "${QRENCODE_FAILS:-}" ]
STUB
chmod +x stub/qrencode

make_qr() {
  PATH="$here/stub:$PATH" make -s qr > make.log 2>&1
}

# The stub prints the arguments of its call before the SVG, so one comparison checks the arguments of qrencode
# and the description that the recipe adds
drawn() {
  printf '%s\n' -t SVG --svg-path -m 2 -o - "$1" '<svg stub="yes">' > expected
  printf '\t<desc>%s</desc>\n<path/>\n</svg>\n' "$1" >> expected
  diff expected slides/qr.svg > picture.diff || fail "slides/qr.svg differs from the expected file: $(cat picture.diff)"
}

refused() {
  grep -q 'нужна одна строка «Код и слайды: https://адрес» без другого текста' make.log \
    || fail "make qr on $1 failed with «$(cat make.log)», expected the message about one URL line"
  cmp -s kept slides/qr.svg || fail "make qr on $1 failed but changed slides/qr.svg"
}

url=https://example.org/talk
printf '## Вопросы?\n\nКод и слайды: %s\n' "$url" > slides/slides.md
make_qr || fail "make qr fails on slides with one URL line: $(cat make.log)"
drawn "$url"

url=https://example.org/other
printf 'Код и слайды: %s\n' "$url" > slides/slides.md
make_qr || fail "make qr fails to replace the earlier picture: $(cat make.log)"
drawn "$url"

echo kept > kept
cp kept slides/qr.svg
printf 'Код и слайды: https://example.org/title\n\nКод и слайды: https://example.org/talk\n' > slides/slides.md
make_qr && fail 'make qr passes on slides with two URL lines'
refused 'slides with two URL lines'

printf 'Код и слайды: https://example.org/old\n\nКод и слайды: https://example.org/talk  \n' > slides/slides.md
make_qr && fail 'make qr passes on slides with a URL line and a second one with spaces after the URL'
refused 'slides with a URL line and a second one with spaces after the URL'

printf '## Вопросы?\n' > slides/slides.md
make_qr && fail 'make qr passes on slides without a URL line'
refused 'slides without a URL line'

printf 'Код и слайды: https://example.org/talk  \n' > slides/slides.md
make_qr && fail 'make qr passes on a line with spaces after the URL'
refused 'a line with spaces after the URL'

printf 'Код и слайды: https://example.org/talk<br>\n' > slides/slides.md
make_qr && fail 'make qr passes on a line with a tag after the URL'
refused 'a line with a tag after the URL'

printf 'Код и слайды: https://example.org/talk<\n' > slides/slides.md
make_qr && fail 'make qr passes on a URL with <'
refused 'a URL with <'

printf 'Код и слайды: https://example.org/talk>\n' > slides/slides.md
make_qr && fail 'make qr passes on a URL with >'
refused 'a URL with >'

printf 'Код и слайды: https://example.org/talk?a=1&b=2\n' > slides/slides.md
make_qr && fail 'make qr passes on a URL with &'
refused 'a URL with &'

printf 'Код и слайды: http://example.org/talk\n' > slides/slides.md
make_qr && fail 'make qr passes on a URL without https'
refused 'a URL without https'

printf 'Код и слайды: https://\n' > slides/slides.md
make_qr && fail 'make qr passes on a line with nothing after https://'
refused 'a line with nothing after https://'

printf 'Код и слайды: https://example.org/talk\n' > slides/slides.md
rm qrencode.called
QRENCODE_FAILS=yes make_qr && fail 'make qr passes when qrencode fails'
[ -e qrencode.called ] || fail 'make qr failed before it ran qrencode'
cmp -s kept slides/qr.svg || fail 'make qr changed slides/qr.svg when qrencode failed'

echo "make qr passes the URL from the line «Код и слайды: …» to qrencode and writes it into the description of the SVG"
