#!/bin/bash
# Checks make qr: it must pass the HTTPS URL of the line «Код и слайды: …» to qrencode.
# make qr must fail and keep the earlier SVG when the slides have no such line, several of them,
# other text around the URL or a URL without https.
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

# The stub writes its arguments, one per line, to the file named after -o
cat > stub/qrencode <<'STUB'
#!/bin/bash
arguments=("$@")
while [ $# -gt 1 ]; do
  [ "$1" != -o ] || picture=$2
  shift
done
printf '%s\n' "${arguments[@]}" > "$picture"
STUB
chmod +x stub/qrencode

make_qr() {
  PATH="$here/stub:$PATH" make -s qr > make.log 2>&1
}

refused() {
  grep -q 'нужна одна строка «Код и слайды: https://адрес» без другого текста' make.log \
    || fail "make qr on $1 failed with «$(cat make.log)», expected the message about one URL line"
  [ "$(cat slides/qr.svg)" = kept ] || fail "make qr on $1 failed but overwrote slides/qr.svg"
}

printf '## Вопросы?\n\nКод и слайды: https://example.org/talk\n' > slides/slides.md
make_qr || fail "make qr fails on slides with one URL line: $(cat make.log)"
printf '%s\n' -t SVG --svg-path -m 2 -o slides/qr.svg https://example.org/talk > expected
diff expected slides/qr.svg > arguments.diff \
  || fail "Unexpected qrencode arguments (one per line): $(cat arguments.diff)"

echo kept > slides/qr.svg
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

printf 'Код и слайды: http://example.org/talk\n' > slides/slides.md
make_qr && fail 'make qr passes on a URL without https'
refused 'a URL without https'

echo "make qr передаёт qrencode адрес из строки «Код и слайды: …»"
