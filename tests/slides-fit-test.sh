#!/bin/bash
# Runs tools/slides-fit.sh on a copy of the theme.
# The first deck has one planted fault per slide, and the second deck has none.
# The other runs check how the script reads the answer of the browser
# and what it prints when the browser or marp fails.
# Needs marp, Chrome and timeout, as make slides-fit does.
set -u -o pipefail
cd "$(dirname "$0")/.." || exit 1
copy=$(mktemp -d "${TMPDIR:-/tmp}/slides-fit-test.XXXXXX") || exit 1
trap 'rm -rf "$copy"' EXIT
mkdir -p "$copy/tools" "$copy/slides/charts" || exit 1
cp tools/slides-fit.sh "$copy/tools/" || exit 1
cp slides/theme.css "$copy/slides/" || exit 1
cp .marprc.yml "$copy/" || exit 1

failed=0
fail() {
  echo "FAIL $1" >&2
  failed=1
}

# A chart 800 units wide and 400 units high with a text at the given x and y
chart() {
  printf '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400" viewBox="0 0 800 400">'
  printf '<rect width="800" height="400" fill="#eee"/>'
  printf '<text x="%s" y="%s" font-size="40">the label</text></svg>\n' "$1" "$2"
}

deck() {
  printf -- '---\nmarp: true\ntheme: meetup\n---\n\n'
  printf '%s\n' "$@"
}

lines() {
  for i in $(seq 1 "$1"); do
    printf -- '- line %s of a long list\n' "$i"
  done
}

chart 700 200 > "$copy/slides/charts/cut.svg"
chart 100 10 > "$copy/slides/charts/high.svg"
chart 100 200 > "$copy/slides/charts/whole.svg"
# A group moves its text: the first one out of the view box, the second one back into it
group() {
  chart "$1" 200 | sed -e "s|<text|<g transform=\"translate($2,0)\"><text|" -e 's|</text>|</text></g>|'
}
group 100 700 > "$copy/slides/charts/moved-out.svg"
group 700 -600 > "$copy/slides/charts/moved-in.svg"
: > "$copy/slides/charts/empty.svg"
printf '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400" viewBox="0 0 0 0"/>\n' \
  > "$copy/slides/charts/flat.svg"
deck "# Too tall" "" "$(lines 30)" "" "---" "" \
  "# Too wide" "" '```text' "$(printf 'wide %.0s' {1..60})" '```' "" "---" "" \
  "# Outside" "" '<div style="position:relative;left:-300px;width:200px">left of the slide</div>' "" "---" "" \
  "# Covered hint" "" \
  '<div style="position:absolute;bottom:0;left:0;width:900px;height:60px;background:#ddd">low</div>' "" \
  '<div class="run">make toggle</div>' "" "---" "" \
  "# No picture" "" "![](charts/none.svg)" "" "---" "" \
  "# Small picture" "" "![w:100](charts/whole.svg)" "" "---" "" \
  "# Clipped" "" '<div style="height:30px;overflow:hidden">one<br>two<br>three<br>four</div>' "" "---" "" \
  "<style scoped>section { display: none; }</style>" "" "# No layout" "" "---" "" \
  "# Cut aside" "" \
  '<span style="display:inline-block;width:60px;overflow:hidden;white-space:nowrap">a long label</span>' \
  "" "---" "" "# Above" "" '<div style="position:relative;top:-900px">above the slide</div>' "" "---" "" \
  "# Low" "" '<div style="position:absolute;top:670px;left:100px;height:40px">a low note</div>' \
  > "$copy/slides/slides.md"

report=$(bash "$copy/tools/slides-fit.sh")
status=$?
[ "$status" -eq 1 ] || fail "the faulty deck ends with the exit code $status"
for expected in '^slide 1: .*height' '^slide 1: .*bottom' '^slide 2: .*width of PRE' '^slide 3: .*outside DIV' \
  '^slide 4: .*hint overlaps DIV' '^slide 5: picture not loaded' '^slide 6: picture is [0-9]+ px high' \
  '^slide 7: .*clipped DIV' '^slide 8: no layout' \
  '^slide 9: .*clipped SPAN' '^slide 10: .*outside DIV' '^slide 11: bottom 710$' \
  '^chart cut.svg: text «the label» outside$' \
  '^chart high.svg: text «the label» outside$' '^chart moved-out.svg: text «the label» outside$' \
  '^chart empty.svg: no svg with a viewBox of a positive size$' \
  '^chart flat.svg: no svg with a viewBox of a positive size$'; do
  grep -Eq "$expected" <<< "$report" || fail "no line like $expected"
done
if grep -Eq '^chart (whole|moved-in).svg' <<< "$report"; then
  fail "a text inside the view box is reported"
fi

rm "$copy/slides/charts/cut.svg" "$copy/slides/charts/high.svg" "$copy/slides/charts/moved-out.svg" \
  "$copy/slides/charts/empty.svg" "$copy/slides/charts/flat.svg"
deck "# A slide that fits" "" "$(lines 3)" "" "---" "" "# A picture" "" "![](charts/whole.svg)" \
  > "$copy/slides/slides.md"
clean=$(bash "$copy/tools/slides-fit.sh")
status=$?
[ "$status" -eq 0 ] || fail "the deck without faults ends with the exit code $status: $clean"

# Browsers that print a result without its first mark, without its last mark and after another element
printf '#!/bin/bash\nprintf "slide 1: height 900\\nFIT-END</pre>\\n"\n' > "$copy/no-start-chrome"
printf '#!/bin/bash\nprintf "<pre>FIT-START\\nslide 1: height 900\\n"\n' > "$copy/no-end-chrome"
printf '#!/bin/bash\nprintf "<div></div><pre>FIT-START\\nslide 1: height 900\\nFIT-END</pre>\\n"\n' \
  > "$copy/inline-chrome"
printf '#!/bin/bash\necho "Chrome stub failed" >&2\nexit 3\n' > "$copy/failing-chrome"
mkdir "$copy/stub" || exit 1
printf '#!/bin/bash\necho "Marp stub printed"\necho "Marp stub failed" >&2\nexit 1\n' > "$copy/stub/marp"
chmod +x "$copy/no-start-chrome" "$copy/no-end-chrome" "$copy/inline-chrome" "$copy/failing-chrome" \
  "$copy/stub/marp" || exit 1
inline=$(CHROME="$copy/inline-chrome" bash "$copy/tools/slides-fit.sh" 2>&1)
status=$?
[ "$status" -eq 1 ] && [ "$inline" = 'slide 1: height 900' ] || fail "a result after another element: $status $inline"

# When the browser fails, the script shows the standard error of the browser and its exit code
output=$(CHROME="$copy/failing-chrome" bash "$copy/tools/slides-fit.sh" 2>&1)
status=$?
[ "$status" -eq 2 ] && grep -qF "Chrome stub failed" <<< "$output" && grep -qF "кодом 3" <<< "$output" \
  || fail "with a failing browser the script ends with $status and prints: $output"

# When the browser returns nothing or a result without one of its marks, the script names the file with the answer
for browser in true "$copy/no-start-chrome" "$copy/no-end-chrome"; do
  output=$(CHROME=$browser bash "$copy/tools/slides-fit.sh" 2>&1)
  status=$?
  [ "$status" -eq 2 ] && grep -qF build/slides-fit-dom.html <<< "$output" \
    || fail "with the browser $browser the script ends with $status and prints: $output"
done
# When marp fails, the script shows both streams of marp
output=$(PATH="$copy/stub:$PATH" bash "$copy/tools/slides-fit.sh" 2>&1 > /dev/null)
status=$?
[ "$status" -eq 1 ] && grep -qF "Marp stub failed" <<< "$output" && grep -qF "Marp stub printed" <<< "$output" \
  || fail "with a failing marp the script ends with $status and prints: $output"

if [ "$failed" -ne 0 ]; then
  printf '%s\n' "$report" >&2
  exit 1
fi
echo "slides-fit находит все подложенные ошибки"
