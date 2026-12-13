#!/bin/bash
# Renders the slides to HTML and checks the layout and the pictures with a script in headless Chrome.
# The layout faults are content higher than 720 px, wider than its box or ending below 700 px,
# content outside the slide on the left, on the right or above it, content that a block clips
# and content under the command hint.
# The command hint itself may end below 700 px, because the theme places it at the bottom.
# A picture is faulty when it did not load or is less than 200 px tall.
# An SVG file of slides/charts is faulty when one of its texts lies outside its view box.
# Except for the limits of 700 px and 200 px, the checks allow a difference of one pixel.
# For the texts of an SVG file the allowed difference is one unit of its view box.
# The script reports a fault with the number of the slide or the name of the SVG file and the reason.
# Then it exits with a nonzero code.
#
# The browser comes from CHROME, by default Google Chrome on macOS.
set -o pipefail
cd "$(dirname "$0")/.." || exit 1
chrome="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
mkdir -p build
page=build/slides-fit.html
# Without --no-stdin marp waits for the standard input when it is not a terminal
if ! marp --no-stdin --html --allow-local-files --theme-set slides/theme.css -o "$page" slides/slides.md \
  > build/slides-fit-marp.log 2>&1; then
  cat build/slides-fit-marp.log >&2
  exit 1
fi
# The script sets the base path ../slides/, so the links to the pictures work from the page in build/
sed -i.bak 's|<head>|<head><base href="../slides/">|' "$page" && rm -f "$page.bak"
# The browser measures the texts of a chart only when the chart is a part of the page
for chart in slides/charts/*.svg; do
  [ -e "$chart" ] || continue
  printf '<div class="chart-check" data-chart="%s" style="position:absolute;left:-10000px;top:0">\n' \
    "${chart##*/}" >> "$page"
  cat "$chart" >> "$page"
  printf '</div>\n' >> "$page"
done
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
        if (!image.complete || image.naturalWidth === 0) {
          problems.push('picture not loaded');
          return;
        }
        // The picture keeps its proportions inside its box, and a squeezed box leaves almost nothing of it
        const scale = Math.min(image.clientWidth / image.naturalWidth, image.clientHeight / image.naturalHeight);
        const drawn = image.naturalHeight * scale;
        if (drawn < 200) problems.push(`picture is ${Math.floor(drawn)} px high`);
      });
      if (section.scrollHeight > section.clientHeight + 1) problems.push(`height ${section.scrollHeight}`);
      section.querySelectorAll('pre, p, li, h1, h2, table, img, div').forEach(element => {
        if (element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).display !== 'inline') {
          problems.push(`width of ${element.tagName}`);
        }
      });
      const elements = [...section.querySelectorAll('*')];
      const name = element => `${element.tagName} ${element.className} «${element.textContent.trim().slice(0, 30)}»`;

      // A block that hides or clips its overflow can be squeezed, and then a part of its content is not visible
      elements.forEach(element => {
        const { overflowX, overflowY } = getComputedStyle(element);
        const cuts = (overflow, content, box) => ['hidden', 'clip'].includes(overflow) && content > box + 1;
        if (cuts(overflowY, element.scrollHeight, element.clientHeight)
            || cuts(overflowX, element.scrollWidth, element.clientWidth)) {
          problems.push(`clipped ${name(element)}`);
        }
      });

      // A hint is out of the flow, so nothing keeps the content away from it
      section.querySelectorAll('.run').forEach(hint => {
        const place = hint.getBoundingClientRect();
        const covered = elements.find(element => {
          if (hint.contains(element) || element.contains(hint)) return false;
          const rect = element.getBoundingClientRect();
          return rect.height > 0 && rect.bottom > place.top + 1 && rect.top < place.bottom - 1
            && rect.right > place.left + 1 && rect.left < place.right - 1;
        });
        if (covered) problems.push(`hint overlaps ${name(covered)}`);
      });

      const box = section.getBoundingClientRect();
      const outside = elements.find(element => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0
          && (rect.left < box.left - 1 || rect.right > box.right + 1 || rect.top < box.top - 1);
      });
      if (outside) problems.push(`outside ${name(outside)}`);

      let lowest = 0;
      elements.forEach(element => {
        const rect = element.getBoundingClientRect();
        // The theme places the hint at the bottom on purpose
        const fixed = element.closest('.run') !== null;
        if (rect.height > 0 && !fixed) lowest = Math.max(lowest, rect.bottom - box.top);
      });
      if (lowest / (box.height / 720) > 700) problems.push(`bottom ${Math.round(lowest / (box.height / 720))}`);
      if (problems.length) found.push(`slide ${index + 1}: ${problems.join('; ')}`);
    });
    document.querySelectorAll('.chart-check').forEach(chart => {
      const svg = chart.querySelector('svg');
      const view = svg?.viewBox.baseVal;
      if (!view || !(view.width > 0 && view.height > 0)) {
        found.push(`chart ${chart.dataset.chart}: no svg with a viewBox of a positive size`);
        return;
      }
      chart.querySelectorAll('text').forEach(label => {
        // The box of a text is in its own coordinates, and the transforms of the text and its groups move it
        const box = label.getBBox();
        const toView = svg.getScreenCTM().inverse().multiply(label.getScreenCTM());
        const corners = [[box.x, box.y], [box.x + box.width, box.y], [box.x, box.y + box.height],
          [box.x + box.width, box.y + box.height]].map(([x, y]) => new DOMPoint(x, y).matrixTransform(toView));
        if (corners.some(point => point.x < view.x - 1 || point.x > view.x + view.width + 1
            || point.y < view.y - 1 || point.y > view.y + view.height + 1)) {
          found.push(`chart ${chart.dataset.chart}: text «${label.textContent.slice(0, 40)}» outside`);
        }
      });
    });
    const result = document.createElement('pre');
    result.textContent = 'FIT-START\n' + found.join('\n') + '\nFIT-END';
    document.body.appendChild(result);
  }, 1500);
});
</script>
SCRIPT
timeout -k 10 150 "$chrome" --headless=new --disable-gpu --virtual-time-budget=6000 --dump-dom \
  "file://$PWD/$page" > build/slides-fit-dom.html 2> build/slides-fit-chrome.log
status=$?
if [ "$status" -ne 0 ]; then
  cat build/slides-fit-chrome.log >&2
  echo "Запуск Chrome через timeout завершился с кодом $status" >&2
  exit 2
fi
# The result of the check is the text between the two marks, and without either mark there is no result
if ! grep -q '<pre>FIT-START$' build/slides-fit-dom.html || ! grep -q '^FIT-END</pre>' build/slides-fit-dom.html; then
  echo 'Chrome не вернул результат проверки: build/slides-fit-dom.html' >&2
  exit 2
fi
report=$(awk '/<pre>FIT-START$/ { found = 1; next } /^FIT-END<\/pre>/ { found = 0 } found' \
  build/slides-fit-dom.html | sed 's/&gt;/>/g') || exit 2
if [ -n "$report" ]; then
  echo "$report"
  exit 1
fi
echo "Все слайды помещаются"
