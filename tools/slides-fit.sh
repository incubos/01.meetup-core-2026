#!/bin/bash
# Renders the slides to HTML and runs a script in headless Chrome that finds slides whose content does not fit into
# the slide: it is higher than 720 px, wider than its box, or ends below 700 px. Prints the numbers of such slides
# and fails when there are any. The browser comes from CHROME, by default Google Chrome of macOS.
set -o pipefail
cd "$(dirname "$0")/.." || exit 1
chrome="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
mkdir -p build
page=build/slides-fit.html
marp --html --allow-local-files --theme-set slides/theme.css -o "$page" slides/slides.md > /dev/null 2>&1 || exit 1
# The page lies in build, the pictures are named relative to slides
sed -i.bak 's|<head>|<head><base href="../slides/">|' "$page" && rm -f "$page.bak"
cat >> "$page" << 'SCRIPT'
<script>
window.addEventListener('load', () => {
  setTimeout(() => {
    const found = [];
    const sections = document.querySelectorAll('section');
    if (sections.length === 0) found.push('no slides in the page');
    sections.forEach((section, index) => {
      const problems = [];
      if (section.getBoundingClientRect().height === 0) problems.push('no layout');
      section.querySelectorAll('img').forEach(image => {
        if (!image.complete || image.naturalWidth === 0) problems.push('picture not loaded');
      });
      if (section.scrollHeight > section.clientHeight + 1) problems.push(`height ${section.scrollHeight}`);
      section.querySelectorAll('pre, p, li, h1, h2, table, img, div').forEach(element => {
        if (element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).display !== 'inline') {
          problems.push(`width of ${element.tagName}`);
        }
      });
      const box = section.getBoundingClientRect();
      let lowest = 0;
      section.querySelectorAll('*').forEach(element => {
        const rect = element.getBoundingClientRect();
        const fixed = getComputedStyle(element).position === 'absolute';
        if (rect.height > 0 && !fixed) lowest = Math.max(lowest, rect.bottom - box.top);
      });
      if (lowest / (box.height / 720) > 700) problems.push(`bottom ${Math.round(lowest / (box.height / 720))}`);
      if (problems.length) found.push(`slide ${index + 1}: ${problems.join('; ')}`);
    });
    const result = document.createElement('pre');
    result.textContent = 'FIT-START\n' + found.join('\n') + '\nFIT-END';
    document.body.appendChild(result);
  }, 1500);
});
</script>
SCRIPT
timeout -k 10 150 "$chrome" --headless=new --disable-gpu --virtual-time-budget=6000 --dump-dom \
  "file://$PWD/$page" > build/slides-fit-dom.html 2> /dev/null
status=$?
if [ "$status" -ne 0 ]; then
  echo "Chrome завершился с кодом $status" >&2
  exit 2
fi
if ! grep -q 'FIT-END</pre>' build/slides-fit-dom.html; then
  echo 'Chrome не вернул результат проверки: build/slides-fit-dom.html' >&2
  exit 2
fi
report=$(awk '/^<pre>FIT-START/ { found = 1; next } /^FIT-END<\/pre>/ { found = 0 } found' \
  build/slides-fit-dom.html | sed 's/&gt;/>/g')
if [ -n "$report" ]; then
  echo "$report"
  exit 1
fi
echo "Все слайды помещаются"
