// Builds the slide charts from the measurement results: results/ -> slides/charts/*.svg
//
// Run from the project root: node charts/build.mjs
//
// Chart titles and captions depend on the numbers. When a measurement stops confirming what a chart says,
// the generator fails: the chart has to be rewritten, not just redrawn.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const RESULTS = 'results';
const OUT = 'slides/charts';
const W = 1600;
const FONT = "-apple-system, 'Helvetica Neue', Arial, sans-serif";
const MONO = "Menlo, 'DejaVu Sans Mono', monospace";
const C = {
  ink: '#1f2933',
  muted: '#64748b',
  grid: '#d8dde3',
  bar: '#b8c2cc',
  dark: '#64707d',
  blue: '#2563d9',
  red: '#d64545',
  green: '#1f9458',
  panel: '#eef1f6',
  blueBg: '#d6e4fb',
  greenBg: '#d6efe1',
  redBg: '#fad9d7',
};

// ---------- Measurement results ----------

const NS_PER_UNIT = { 'ns/op': 1, 'us/op': 1e3, 'ms/op': 1e6, 's/op': 1e9 };
const jmhFiles = new Map();

// Text of a results file. An empty file is left by an interrupted measurement.
function result(path) {
  let content = '';
  try {
    content = readFileSync(`${RESULTS}/${path}`, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (!content.trim()) throw new Error(`Нет результатов в ${RESULTS}/${path}: сначала нужен замер, make measure`);
  return content;
}

// Rows of a JMH result file, for example jmh/TogglesBench.json
function jmhRows(path) {
  if (!jmhFiles.has(path)) jmhFiles.set(path, JSON.parse(result(path)));
  return jmhFiles.get(path);
}

// The largest acceptable measurement error as a share of the result.
// JMH computes the error as half of the 99.9% confidence interval.
const NOISE_LIMIT = 0.15;

// For a result of about a nanosecond the relative error says nothing: jitter of a fraction of a clock cycle
// is already tens of percent. A cycle of a 4 GHz core is 0.25 ns, so below a nanosecond the absolute error decides.
const ABSOLUTE_NOISE_NS = 0.15;

// Time of one benchmark call in nanoseconds from the given result file. A noisy measurement never reaches a chart.
function jmhIn(path, bench, method, params = {}) {
  const name = `${bench}.${method} ${JSON.stringify(params)}`;
  const rows = jmhRows(path).filter(
    row => row.benchmark.endsWith(`.${bench}.${method}`)
      && Object.entries(params).every(([param, value]) => row.params?.[param] === String(value)),
  );
  if (rows.length !== 1) throw new Error(`${name}: найдено результатов: ${rows.length}, нужен один`);
  const { score, scoreError, scoreUnit } = rows[0].primaryMetric;
  const nsPerUnit = NS_PER_UNIT[scoreUnit];
  if (!nsPerUnit) throw new Error(`${name}: неизвестная единица ${scoreUnit}`);
  if (!(scoreError * nsPerUnit <= Math.max(score * nsPerUnit * NOISE_LIMIT, ABSOLUTE_NOISE_NS))) {
    const percent = Math.round(100 * scoreError / score);
    const again = path.startsWith('extra/') ? 'make measure-extra' : `make measure-jmh BENCHES=${bench}`;
    throw new Error(`${name}: шумный замер, погрешность ${percent}%. Перемерьте: ${again}`);
  }
  return score * nsPerUnit;
}

// Time of one call in nanoseconds from the main measurement of the benchmark
function jmh(bench, method, params = {}) {
  return jmhIn(`jmh/${bench}.json`, bench, method, params);
}

// JDK version the benchmark ran on, for example "OpenJDK 25"
function jdk(bench) {
  return `OpenJDK ${jmhRows(`jmh/${bench}.json`)[0].jdkVersion.split('.')[0]}`;
}

function lines(path) {
  return result(path).split('\n');
}

const NS_PER_WORD = { 'нс': 1, 'мкс': 1e3, 'мс': 1e6 };

// Time in nanoseconds from the output line of a Node script that starts with a label.
// With a section given, only the lines from the one that starts with the section name to the next empty line count.
// The label must be found exactly once.
function node(script, label, section) {
  const all = lines(`node/${script}.txt`);
  let rows = all;
  if (section !== undefined) {
    const start = all.findIndex(line => line.startsWith(section));
    if (start < 0) throw new Error(`${script}: нет раздела «${section}»`);
    const end = all.findIndex((line, index) => index > start && !line.trim());
    rows = all.slice(start, end < 0 ? all.length : end);
  }
  const found = rows.flatMap(row => {
    const text = row.trim();
    const match = text.startsWith(label) ? text.slice(label.length).match(/^\s+([\d.]+)\s+(нс|мкс|мс)$/) : null;
    return match ? [Number(match[1]) * NS_PER_WORD[match[2]]] : [];
  });
  if (found.length !== 1) {
    const where = section === undefined ? '' : ` в разделе «${section}»`;
    throw new Error(`${script}: строк «${label}»${where}: ${found.length}, нужна одна`);
  }
  return found[0];
}

// Pass time for the given steps from the act3-stride.js output, in nanoseconds, in the order of the steps.
// The line is picked by its beginning. Every step must be found exactly once.
function nodeStrides(prefix, steps) {
  const line = lines('node/act3-stride.txt').find(candidate => candidate.startsWith(prefix));
  const unit = line?.match(/, (мкс|мс):/);
  if (!unit) throw new Error(`act3-stride: нет строки «${prefix}»`);
  const found = [...line.matchAll(/шаг (\d+): ([\d.]+)/g)].map(
    step => [Number(step[1]), Number(step[2]) * NS_PER_WORD[unit[1]]],
  );
  return steps.map(step => {
    const values = found.filter(([candidate]) => candidate === step).map(([, ns]) => ns);
    if (values.length !== 1 || !Number.isFinite(values[0])) {
      throw new Error(`act3-stride: в строке «${prefix}» значений «шаг ${step}»: ${values.length}, нужно одно число`);
    }
    return values[0];
  });
}

// A run of ToggleSteadyMain in a Native Image: the two weights and the time of one call in nanoseconds by array size.
// The time has one decimal digit. Digit grouping depends on the locale, so only digits are taken.
function nativeRun(name) {
  const rows = lines(`extra/${name}.txt`);
  const weights = rows.map(row => row.match(/static final=(\d+), параметр=(\d+)/)).find(Boolean);
  if (!weights) throw new Error(`extra/${name}.txt: нет строки с весами. Перемерьте: make measure-extra`);
  const bySize = new Map();
  for (const row of rows) {
    const match = row.match(/^size=\s*(.+?)\s+static final:\s*(.+?) нс\/вызов\s+параметр:\s*(.+?) нс\/вызов/);
    if (match) {
      const [size, staticFinal, parameter] = match.slice(1).map(value => Number(value.replace(/\D/g, '')));
      bySize.set(size, { staticFinal: staticFinal / 10, parameter: parameter / 10 });
    }
  }
  const big = bySize.get(10000000);
  if (!big) throw new Error(`extra/${name}.txt: нет строки для массива на 10 млн. Перемерьте: make measure-extra`);
  return { staticWeight: Number(weights[1]), parameterWeight: Number(weights[2]), big };
}

// CPU model and Node version are read only when a chart needs them
const machine = () => lines('machine.txt')[0];

// Cache line size reported by the OS, in bytes
function cacheLineBytes() {
  const value = lines('machine.txt')[1];
  if (!/^\d+$/.test(value ?? '')) throw new Error(`В results/machine.txt нет размера кэш-линии: «${value}»`);
  return value;
}
const nodeVersion = () => `Node ${lines('node/version.txt')[0].replace(/^v/, '').split('.')[0]}`;

// ---------- Numbers and words ----------

const ru = (value, digits) => value.toFixed(digits).replace('.', ',');

// Two significant digits below 10 and a whole number from 10 up: 0,47  5,4  61  287
function short(value) {
  if (value >= 9.95) return String(Math.round(value));
  return ru(value, value >= 0.995 ? 1 : 2);
}

// Time with the unit in which the number falls between 0.1 and 100. Milliseconds stay milliseconds above 100.
// A result below a nanosecond keeps one digit because the second one is below the measurement jitter.
function time(ns) {
  if (ns < 1) return `${ru(ns, 1)} нс`;
  if (ns < 100) return `${short(ns)} нс`;
  if (ns < 100e3) return `${short(ns / 1e3)} мкс`;
  return `${short(ns / 1e6)} мс`;
}

function plural(n, one, few, many) {
  const tail = n % 100;
  if (tail >= 11 && tail <= 14) return many;
  return [many, one, few, few, few][n % 10] ?? many;
}

// A ratio in Russian words: "в 13 раз", "в 2,1 раза", "в 10 миллионов раз".
// Millions keep one significant digit: the divisor is a result of about a nanosecond, so more digits would be noise.
function times(ratio) {
  // The thresholds are the points where the rounded number reaches the next unit: 999.5 thousands round to a million
  if (ratio >= 999500) {
    // The ratio is rounded once, from its own value. Rounding a rounded number can move it to another digit.
    const exact = Math.max(ratio / 1e6, 1);
    const unit = 10 ** Math.floor(Math.log10(exact));
    const millions = Math.round(exact / unit) * unit;
    return `в ${millions} ${plural(millions, 'миллион', 'миллиона', 'миллионов')} раз`;
  }
  if (ratio >= 999.5) {
    const thousands = Math.round(ratio / 1e3);
    return `в ${thousands} ${plural(thousands, 'тысячу', 'тысячи', 'тысяч')} раз`;
  }
  const whole = Math.round(ratio);
  if (ratio >= 2.95 || Math.abs(ratio - whole) < 0.1) return `в ${whole} ${plural(whole, 'раз', 'раза', 'раз')}`;
  return `в ${ru(ratio, 1)} раза`;
}

// Fails the build when the measurement does not confirm a claim on a chart
function expect(chart, holds, claim, ...values) {
  if (!holds) throw new Error(`${chart}: замер не подтверждает «${claim}». Числа: ${values.map(short).join(', ')}`);
}

// ---------- SVG ----------

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The lowest point of everything drawn. The chart is cropped there so no empty space is left below it.
let drawnBottom = 0;

function text(x, y, content, { size = 26, weight = 400, fill = C.ink, anchor = 'start', mono = false } = {}) {
  drawnBottom = Math.max(drawnBottom, y);
  const family = mono ? ` font-family="${MONO}"` : '';
  const look = `font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${family}`;
  return `<text x="${x}" y="${y}" ${look}>${esc(content)}</text>`;
}

function rect(x, y, width, height, fill, { radius = 0, stroke } = {}) {
  drawnBottom = Math.max(drawnBottom, y + height);
  const border = stroke ? ` stroke="${stroke}" stroke-width="2"` : '';
  const size = `width="${width}" height="${Math.max(height, 0)}"`;
  return `<rect x="${x}" y="${y}" ${size} rx="${radius}" fill="${fill}"${border}/>`;
}

function line(x1, y1, x2, y2, stroke, { width = 2, dash } = {}) {
  drawnBottom = Math.max(drawnBottom, y1, y2);
  const dashes = dash ? ` stroke-dasharray="${dash}"` : '';
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${width}"${dashes}`
    + ' stroke-linecap="round"/>';
}

// A title longer than this does not fit into the chart width
const TITLE_LIMIT = 72;

// Assembles a chart from the drawn parts. An empty title means the slide title is used instead,
// so the chart starts right with the subtitle.
function frame(title, subtitle, ...body) {
  if (title.length > TITLE_LIMIT) throw new Error(`Заголовок длиннее ${TITLE_LIMIT} знаков: «${title}»`);
  const top = title ? 0 : 76;
  const height = Math.ceil(drawnBottom) + 40 - top;
  const heading = [
    title ? text(50, 68, title, { size: 40, weight: 700 }) : '',
    text(50, 114, subtitle, { size: 25, fill: C.muted }),
  ];
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}" viewBox="0 ${top} ${W} ${height}"`
      + ` font-family="${FONT}">`,
    `<rect x="0" y="${top}" width="${W}" height="${height}" fill="#fff"/>`,
    ...heading,
    ...body.flat(Infinity),
    '</svg>',
    '',
  ].join('\n');
}

// Color keys: a square and a label, left to right or top to bottom
function legend(x, y, items, { step = 0, size = 24 } = {}) {
  return items.map(([color, label], i) => [
    rect(x + (step ? i * step : 0), y + (step ? 0 : i * 36) - 18, 28, 18, color),
    text(x + (step ? i * step : 0) + 40, y + (step ? 0 : i * 36), label, { size }),
  ]);
}

// Forecast key: a red bar and a label
function forecastLegend(x, y) {
  return [
    line(x, y - 8, x + 56, y - 8, C.red, { width: 6 }),
    text(x + 76, y, 'прогноз: время шага 1, делённое на шаг', { size: 26 }),
  ];
}

// Vertical bars with a number above each one. A bar label is a string or a list of lines.
// The mark field draws the red forecast bar.
function vbars({ bars, digits, x0 = 100, x1 = 1540, base = 765, top = 300, share = 0.55, valueAtBar = false }) {
  const max = Math.max(...bars.flatMap(bar => [bar.value, bar.mark ?? 0]));
  const slot = (x1 - x0) / bars.length;
  const width = slot * share;
  const height = value => (base - top) * value / max;
  // The number stands above the bar and the mark. With valueAtBar it stays at the bar when the mark is far above it.
  const valueTop = (barTop, markY) => (valueAtBar && barTop - markY > 50 ? barTop : Math.min(barTop, markY));
  return [
    line(x0 - 4, base, x1 + 4, base, C.grid),
    bars.map((bar, i) => {
      const center = x0 + slot * (i + 0.5);
      const barTop = base - height(bar.value);
      const markY = bar.mark === undefined ? barTop : base - height(bar.mark);
      const reach = width * 0.62;
      return [
        rect(center - width / 2, barTop, width, height(bar.value), bar.color ?? C.bar),
        bar.mark === undefined ? [] : line(center - reach, markY, center + reach, markY, C.red, { width: 6 }),
        text(center, valueTop(barTop, markY) - 16, ru(bar.value, digits), { size: 32, weight: 700, anchor: 'middle' }),
        [bar.label].flat().map((part, n) => text(center, base + 36 + n * 34, part, { size: 28, anchor: 'middle' })),
      ];
    }),
  ];
}

// Groups of vertical bars with a label under every group
function groupedBars({ groups, digits, x0 = 100, x1 = 1540, base = 690, top = 290, width = 110 }) {
  const max = Math.max(...groups.flatMap(group => group.bars.map(bar => bar.value)));
  const slot = (x1 - x0) / groups.length;
  const height = value => (base - top) * value / max;
  return [
    line(x0 - 4, base, x1 + 4, base, C.grid),
    groups.map((group, g) => {
      const center = x0 + slot * (g + 0.5);
      const left = center - (group.bars.length * (width + 10) - 10) / 2;
      return [
        group.bars.map((bar, i) => {
          const x = left + i * (width + 10);
          const barTop = base - height(bar.value);
          const look = { size: 30, weight: 700, anchor: 'middle', fill: bar.color };
          return [
            rect(x, barTop, width, height(bar.value), bar.color),
            text(x + width / 2, barTop - 14, ru(bar.value, digits), look),
          ];
        }),
        text(center, base + 38, group.label, { size: 26, anchor: 'middle' }),
        text(center, base + 74, group.note ?? '', { size: 22, anchor: 'middle', fill: C.muted }),
      ];
    }),
  ];
}

// Horizontal bars: a label on the left in one or several lines, a number to the right of the bar
function hbars({ rows, digits, x0 = 560, x1 = 1420, y0 = 260, step = 150, thick = 64 }) {
  const max = Math.max(...rows.map(row => row.value));
  return rows.map((row, i) => {
    const y = y0 + i * step;
    const width = (x1 - x0) * row.value / max;
    const labelTop = y + thick / 2 + 9 - (row.label.length - 1) * 17;
    return [
      row.label.map((part, n) => text(x0 - 20, labelTop + n * 34, part, { size: 26, anchor: 'end' })),
      rect(x0, y, width, thick, row.color),
      text(x0 + width + 16, y + thick / 2 + 12, ru(row.value, digits), { size: 34, weight: 700 }),
    ];
  });
}

// A table of three columns: what, explanation, time. Green rows mark loops that disappeared.
// Red rows mark loops that still run.
function table({ head, rows, y0 = 210, step = 118, x2 = 590 }) {
  return [
    text(60, 176, head[0], { size: 26, fill: C.muted }),
    text(x2, 176, head[1], { size: 26, fill: C.muted }),
    text(1540, 176, head[2], { size: 26, fill: C.muted, anchor: 'end' }),
    line(50, 195, 1550, 195, C.grid, { width: 3 }),
    rows.map((row, i) => {
      const y = y0 + i * step;
      return [
        rect(50, y, 1500, step - 18, row.gone ? C.greenBg : C.redBg, { radius: 12 }),
        text(76, y + 59, row.what, { size: 25, weight: 700, mono: true }),
        text(x2, y + 59, row.why, { size: 26 }),
        text(1524, y + 62, time(row.ns), { size: 34, weight: 700, anchor: 'end', fill: row.gone ? C.green : C.red }),
      ];
    }),
  ];
}

// Lines of explanatory text under a chart
function notes(y, ...items) {
  return items.map(([content, options], i) => text(50, y + i * 44, content, { size: 26, ...options }));
}

// An arrow from (x1, y1) to (x2, y2) with a triangular head at the end
function arrow(x1, y1, x2, y2, color, width = 4) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const size = 16;
  const corner = turn => [x2 - size * Math.cos(angle + turn), y2 - size * Math.sin(angle + turn)];
  const [ax, ay] = corner(0.4);
  const [bx, by] = corner(-0.4);
  const stopX = x2 - size * 0.7 * Math.cos(angle);
  const stopY = y2 - size * 0.7 * Math.sin(angle);
  return [
    line(x1, y1, stopX, stopY, color, { width }),
    `<path d="M${x2} ${y2} L${ax.toFixed(1)} ${ay.toFixed(1)} L${bx.toFixed(1)} ${by.toFixed(1)} z" fill="${color}"/>`,
  ];
}

// Values of the Long objects in the order they were allocated
const LONG_VALUES = [57, 12, 93, 34, 71, 8, 66, 25];

// Index of the object that every reference of the sorted list points to
const SORTED_TARGETS = [5, 1, 7, 3, 0, 6, 4, 2];

// Heading, a row of references above a row of Long objects, arrows between them and a message under the panel.
// Reference i points to the object targets[i].
function memoryPanel({ x, top, heading, values, targets, color, message }) {
  const pitch = 80;
  const refTop = top + 80;
  const objectTop = refTop + 220;
  const center = index => x + index * pitch + 35;
  const middle = x + (values.length * pitch - 10) / 2;
  return [
    text(middle, top + 20, heading, { size: 36, weight: 700, anchor: 'middle' }),
    text(x, top + 62, 'массив ссылок в ArrayList', { size: 24, fill: C.muted }),
    values.map((_, index) => [
      rect(x + index * pitch, refTop, 70, 58, '#fff', { stroke: C.ink }),
      `<circle cx="${center(index)}" cy="${refTop + 29}" r="6" fill="${C.ink}"/>`,
    ]),
    values.map((value, index) => [
      rect(x + index * pitch, objectTop, 70, 76, C.blueBg, { radius: 10, stroke: C.blue }),
      text(center(index), objectTop + 50, value, { size: 34, weight: 700, anchor: 'middle' }),
    ]),
    targets.map((target, index) => arrow(center(index), refTop + 29, center(target), objectTop - 4, color, 4)),
    text(x, objectTop + 116, 'объекты Long в хипе, адреса растут слева направо', { size: 24, fill: C.muted }),
    text(middle, objectTop + 178, message, { size: 30, weight: 700, anchor: 'middle', fill: color }),
  ];
}

// Two panels of the young collection: references sorted but objects scattered, then objects laid out in array order
function youngGcDiagram(top) {
  const sorted = [...LONG_VALUES].sort((a, b) => a - b);
  return [
    memoryPanel({
      x: 60,
      top,
      heading: 'До сборки: объекты в eden',
      values: LONG_VALUES,
      targets: SORTED_TARGETS,
      color: C.red,
      message: 'Ссылки ведут вразнобой',
    }),
    rect(725, top + 195, 110, 70, C.ink, { radius: 12 }),
    text(780, top + 245, 'GC', { size: 38, weight: 700, anchor: 'middle', fill: '#fff' }),
    arrow(840, top + 230, 892, top + 230, C.ink, 5),
    memoryPanel({
      x: 900,
      top,
      heading: 'После сборки: объекты в survivor',
      values: sorted,
      targets: sorted.map((_, index) => index),
      color: C.green,
      message: 'GC разложил объекты в порядке массива',
    }),
  ];
}

// How step 16 compares with step 8 on the large array, as the end of a sentence for chart and slide text
function stepSixteen(ratio) {
  return ratio > 1.15 ? 'даже медленнее шага 8' : 'не быстрее шага 8';
}

// ---------- Charts ----------

const charts = {};

// The three floors diagram of the opening slide. It is a chart so its labels can be edited as text.
charts['01-three-floors'] = () => {
  const floors = [
    { title: 'Рантайм', act: 'Акт 1', fill: C.blueBg, accent: C.blue },
    { title: 'Память', act: 'Акт 2', fill: C.greenBg, accent: C.green },
    { title: 'Процессор', act: 'Акты 2 и 3', fill: '#fdeec4', accent: '#c78a00' },
  ];
  const floorTop = (index) => 250 + index * 190;
  return frame(
    '',
    '',
    rect(130, 110, 1420, 96, '#fff', { radius: 12, stroke: C.ink }),
    text(160, 168, 'ваш код', { size: 26, fill: C.muted }),
    text(850, 170, 's += a[i];', { size: 44, weight: 700, anchor: 'middle', mono: true }),
    line(70, 160, 70, floorTop(2) + 60, C.bar, { width: 5 }),
    floors.map((floor, index) => [
      rect(130, floorTop(index), 1420, 150, floor.fill, { radius: 12 }),
      rect(130, floorTop(index), 10, 150, floor.accent),
      text(172, floorTop(index) + 92, floor.title, { size: 52, weight: 700 }),
      text(1516, floorTop(index) + 92, floor.act, { size: 36, weight: 700, anchor: 'end', fill: floor.accent }),
      `<path d="M70 ${floorTop(index) + 72} l-12 -22 h24 z" fill="${C.bar}"/>`,
    ]),
  );
};

// The five steps in which C2 turns the loop into a return. The steps are the logic of the optimization.
// That the loop is gone shows in the call time, not in this picture.
charts['03-c2-folding'] = () => {
  const steps = [
    ['static final: подставляем значение', 'for (long v : data)  s += mix(v) * 0;'],
    ['умножение на ноль даёт ноль', 'for (long v : data)  s += 0;'],
    ['s + 0 = s: сумма не зависит от цикла', 'for (long v : data)  mix(v);'],
    ['результат mix(v) не нужен: мёртвый код', 'for (long v : data)  { }'],
    ['пустой цикл удаляется целиком', 'return 0;'],
  ];
  const rowTop = index => 250 + index * 104;
  return frame(
    '',
    'Вес лежит в static final и равен 0',
    text(60, 205, 'Исходный код', { size: 30, weight: 700 }),
    rect(820, 165, 730, 64, C.panel, { radius: 10 }),
    text(840, 207, 'for (long v : data)  s += mix(v) * WEIGHT;', { size: 26, mono: true }),
    steps.map(([explanation, code], index) => [
      `<circle cx="86" cy="${rowTop(index) + 32}" r="24" fill="${C.blue}"/>`,
      text(86, rowTop(index) + 42, index + 1, { size: 26, weight: 700, anchor: 'middle', fill: '#fff' }),
      text(135, rowTop(index) + 42, explanation, { size: 30 }),
      rect(820, rowTop(index), 730, 64, index === steps.length - 1 ? C.greenBg : C.panel, { radius: 10 }),
      text(840, rowTop(index) + 42, code, { size: 26, mono: true, weight: index === steps.length - 1 ? 700 : 400 }),
      `<path d="M1185 ${rowTop(index) - 6} l-10 -12 h20 z" fill="${C.bar}"/>`,
    ]),
    notes(
      810,
      ['Шаги показывают логику оптимизации. Что цикл исчез, видно по времени вызова'],
      ['(оно не зависит от размера массива) и по машинному коду на следующих слайдах.'],
    ),
  );
};

// Who knows the value of the toggle at which moment, for ahead-of-time and just-in-time compilation
charts['06-jit-vs-aot'] = () => {
  // The weight 0 is passed at start: static final is initialized at run time and the loop stays
  const started = nativeRun('native');
  expect('06', started.staticWeight === 0 && started.parameterWeight === 0, 'native: вес 0 при запуске');
  expect('06', started.big.staticFinal > 1e6, 'Native Image: цикл со static final остаётся', started.big.staticFinal);
  // The weight 0 is baked at build time and the weight 3 passed at start does not reach static final
  const baked = nativeRun('native-baked');
  expect('06', baked.staticWeight === 0 && baked.parameterWeight === 3, 'native-baked: зашит 0, при запуске 3');
  expect('06', baked.big.staticFinal < 100, 'Native Image: зашитый вес убирает цикл', baked.big.staticFinal);
  expect('06', baked.big.parameter > 1e6, 'Native Image: цикл с параметром остаётся', baked.big.parameter);
  const columns = [300, 700, 1100];
  const cell = (column, top, fill, color, first, second) => [
    rect(columns[column], top, 380, 110, fill, { radius: 12 }),
    text(columns[column] + 190, top + 50, first, { size: 28, weight: 700, anchor: 'middle', fill: color }),
    text(columns[column] + 190, top + 88, second, { size: 24, anchor: 'middle', fill: C.muted }),
  ];
  return frame(
    '',
    'Кто знает вес в момент компиляции',
    ['Сборка', 'Запуск с -Dfeature.weight=0', 'Работа'].map(
      (label, index) => text(columns[index] + 190, 175, label, { size: 28, weight: 700, anchor: 'middle' }),
    ),
    arrow(300, 200, 1500, 200, C.bar, 3),
    text(60, 300, 'AOT', { size: 36, weight: 700 }),
    text(60, 338, 'Native Image', { size: 24, fill: C.muted }),
    cell(0, 245, C.redBg, C.red, 'компилирует код', 'значение ещё неизвестно'),
    cell(1, 245, C.panel, C.ink, 'читает значение', 'код уже готов'),
    cell(2, 245, C.redBg, C.red, 'цикл крутится', 'на каждом вызове'),
    text(300, 395, 'Или зашить значение при сборке: цикл исчезнет, но менять значение при запуске уже нельзя', {
      size: 24,
      fill: C.muted,
    }),
    line(60, 430, 1500, 430, C.grid, { width: 3 }),
    text(60, 530, 'JIT', { size: 36, weight: 700 }),
    text(60, 568, 'HotSpot C2', { size: 24, fill: C.muted }),
    cell(0, 475, C.panel, C.ink, 'только байткод', 'машинного кода ещё нет'),
    cell(1, 475, C.panel, C.ink, 'читает значение', 'в static final'),
    cell(2, 475, C.greenBg, C.green, 'компилирует, зная вес', 'цикла нет'),
    arrow(1290, 590, 1290, 650, C.green, 4),
    rect(700, 660, 780, 100, '#fff', { radius: 12, stroke: C.green }),
    text(1090, 706, 'значение в MutableCallSite изменилось', { size: 28, weight: 700, anchor: 'middle' }),
    text(1090, 742, 'деоптимизация → новая компиляция с новым значением', {
      size: 24,
      anchor: 'middle',
      fill: C.muted,
    }),
    text(60, 700, 'страховка JIT:', { size: 24, fill: C.muted }),
    text(60, 732, 'ошибся — откатился', { size: 24, fill: C.muted }),
  );
};

// Why traversing a sorted ArrayList is slow: the references are permuted but the objects stay where they were
charts['10-memory-layout'] = () => {
  const lineBytes = Number(cacheLineBytes());
  return frame(
    'Сортировка переставила ссылки, а объекты остались на местах',
    '',
    memoryPanel({
      x: 60,
      top: 150,
      heading: 'В порядке добавления',
      values: LONG_VALUES,
      targets: LONG_VALUES.map((_, index) => index),
      color: C.green,
      message: 'Обход идёт по памяти подряд',
    }),
    line(795, 150, 795, 650, C.grid, { width: 3 }),
    memoryPanel({
      x: 900,
      top: 150,
      heading: 'После сортировки',
      values: LONG_VALUES,
      targets: SORTED_TARGETS,
      color: C.red,
      message: 'Каждый шаг ведёт в новое место',
    }),
    rect(50, 700, 1500, 130, C.panel, { radius: 12 }),
    text(80, 748, 'Long занимает 24 байта: заголовок 12, выравнивание 4, значение 8. Плюс ссылка, ещё 4 байта.'),
    text(
      80,
      796,
      `В long[] то же число занимает 8 байт. В кэш-линию в ${lineBytes} байт входит ${lineBytes / 8} чисел long`
        + ` или не больше ${Math.floor(lineBytes / 24)} объектов Long.`,
      { size: 26 },
    ),
  );
};

charts['02-toggle-time-vs-size'] = () => {
  const sizes = [1000, 100000, 10000000];
  const field = sizes.map(size => jmh('TogglesBench', 'beanField', { weight: 0, size }));
  const constant = sizes.map(size => jmh('TogglesBench', 'staticFinal', { weight: 0, size }));
  const flat = Math.max(...constant) < 10 && Math.max(...constant) < Math.min(...constant) * 2;
  expect('02', flat, 'со static final время не зависит от размера массива', ...constant);
  const growing = field[1] > field[0] * 10 && field[2] > field[1] * 10;
  expect('02', growing, 'с весом в поле время растёт вместе с массивом', ...field);
  const xs = [243, 691, 1139];
  const y = ns => 717 - 69 * Math.log10(ns);
  const path = values => values.map((ns, i) => `${i ? 'L' : 'M'}${xs[i]} ${y(ns).toFixed(1)}`).join(' ');
  const series = (values, color, width) => [
    `<path d="${path(values)}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round"/>`,
    values.map((ns, i) => `<circle cx="${xs[i]}" cy="${y(ns).toFixed(1)}" r="10" fill="${color}"/>`),
  ];
  const top = y(field[2]);
  const bottom = y(constant[2]);
  return frame(
    'Вес равен 0: со static final время не зависит от размера массива',
    `Время одного вызова, логарифмические оси. JMH, ${jdk('TogglesBench')}, ${machine()}`,
    line(177, 180, 177, 773, C.grid),
    line(177, 773, 1520, 773, C.grid),
    [['1 нс', 1], ['1 мкс', 1e3], ['1 мс', 1e6]].map(([label, ns]) => [
      line(177, y(ns), 1520, y(ns), C.grid),
      text(165, y(ns) + 9, label, { size: 24, fill: C.muted, anchor: 'end' }),
    ]),
    ['1 тыс.', '100 тыс.', '10 млн', 'элементов в массиве'].map(
      (label, i) => text(xs[i] ?? 848, i < 3 ? 808 : 852, label, { size: 24, fill: C.muted, anchor: 'middle' }),
    ),
    series(field, C.dark, 5),
    series(constant, C.blue, 7),
    text(xs[1] - 170, y(field[1]) - 40, 'вес в поле объекта', { size: 28, weight: 700, anchor: 'middle' }),
    text(xs[1], y(constant[1]) - 30, 'вес в static final', { size: 28, weight: 700, anchor: 'middle', fill: C.blue }),
    text(1185, top + 12, time(field[2]), { size: 34, weight: 700 }),
    text(1185, bottom + 12, time(constant[2]), { size: 34, weight: 700, fill: C.blue }),
    line(1139, top + 38, 1139, bottom - 38, C.red, { width: 4 }),
    `<path d="M1139 ${top + 28} l-9 18 h18 z M1139 ${bottom - 28} l-9 -18 h18 z" fill="${C.red}"/>`,
    text(1185, (top + bottom) / 2 + 10, times(field[2] / constant[2]), { size: 32, weight: 700, fill: C.red }),
  );
};

charts['04-what-c2-trusts'] = () => {
  const row = (method, what, why, gone) => {
    const ns = jmh('TrustBench', method, { size: 1000000 });
    expect('04', (ns < 100) === gone, `${what}: ${gone ? 'цикл исчез' : 'цикл выполняется'}`, ns);
    return { what, why, gone, ns };
  };
  return frame(
    '',
    `Цикл на 1 млн элементов, вес равен 0. JMH, ${jdk('TrustBench')}, ${machine()}`,
    table({
      head: ['Где лежит вес', 'Для C2 это', 'Время вызова'],
      x2: 630,
      rows: [
        row('staticFinalLong', 'static final long WEIGHT', 'константа', true),
        row('recordInStaticFinal', 'record в static final', 'константа: поля record доверенные', true),
        row('finalFieldOfObject', 'final-поле обычного объекта', 'не константа: его можно изменить рефлексией', false),
        row('plainField', 'обычное поле (Spring-бин)', 'не константа: значение читается из объекта', false),
        row(
          'staticFinalDouble',
          'static final double, mix(v) * 0.0',
          'константа, но C2 не свернул умножение на 0.0',
          false,
        ),
      ],
    }),
    notes(846, ['Зелёные строки: цикл исчез. Красные: цикл выполняется на каждом вызове.', { fill: C.muted }]),
  );
};

charts['23-java-flags'] = () => {
  const row = (method, what, why, gone) => {
    const ns = jmh('FlagsBench', method, { size: 1000000 });
    expect('23', (ns < 100) === gone, `${what}: ${gone ? 'цикл исчез' : 'цикл выполняется'}`, ns);
    return { what, why, gone, ns };
  };
  return frame(
    'Флаг выключен, цикл на 1 млн элементов',
    `Время одного вызова. JMH, ${jdk('FlagsBench')}, ${machine()}`,
    table({
      head: ['Где лежит флаг', 'Что делает JIT', 'Время'],
      step: 104,
      rows: [
        row('staticFinalFlag', 'static final boolean', 'знает значение: цикл исчез', true),
        row('plainField', 'boolean-поле объекта', 'читает один раз до цикла: цикл исчез', true),
        row('volatileField', 'volatile boolean', 'обязан перечитывать на каждом шаге', false),
        row('mapLookup', 'FLAGS.get("feature.on") в цикле', 'ищет в таблице на каждом шаге', false),
        row('numericField', 'числовое поле: mix(v) * weight', 'значения не знает, считает всё', false),
      ],
    }),
    notes(
      778,
      ['Булев флаг в обычном поле JIT убирает сам: цикл исчезает.', { weight: 700 }],
      ['Числовое поле так не убирается: умножение остаётся на каждом шаге.'],
      ['Volatile-флаг и поиск в таблице выносите из цикла вручную.', { weight: 700 }],
    ),
  );
};

// The lines, the windows and the weight switches from the output of ToggleLiveDemo.
// The demo prints the call time for every half second and every weight switch on its own line.
// A window report comes before the switch, so the weight in a report line is the weight of the whole window.
function demoRun(path) {
  const rows = lines(path);
  const size = Number(rows[0].match(/^size=(.+), feature\.weight/)?.[1].replace(/\D/g, ''));
  const windows = [];
  const switches = [];
  for (const row of rows) {
    const report = row.match(/^t=\s*([\d.,]+) с\s+weight=(\d+)\s+(.+?) нс\/вызов/);
    if (report) {
      windows.push({
        end: Number(report[1].replace(',', '.')),
        weight: Number(report[2]),
        // The number has one decimal digit. Digit grouping depends on the JVM locale, so only digits are taken.
        ns: Number(report[3].replace(/\D/g, '')) / 10,
      });
    }
    const change = row.match(/^>>> feature\.weight -> (\d+)/);
    if (change) switches.push({ at: windows.at(-1).end, weight: Number(change[1]) });
  }
  if (!size || !windows.length || !switches.length) {
    throw new Error(`${path}: вывод демо не разобран. Перемерьте: make measure-live`);
  }
  return { rows, size, windows, switches };
}

const median = values => {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const GC_RUNS = {
  g1: '-XX:+UseG1GC -Xms3g -Xmx3g',
  g1Large: '-XX:+UseG1GC -Xms3g -Xmx3g -Xmn2g',
  // The flags of LocalityBench
  serialLarge: '-XX:+UseSerialGC -Xms3g -Xmx3g -Xmn2g -XX:SurvivorRatio=2 -XX:+AlwaysPreTouch',
  serialSmall: '-XX:+UseSerialGC -Xms3g -Xmx3g -Xmn256m',
};

// Reads the runs of the probe of the layout of the sorted list, by the arguments of the JVM.
// A run is the shift of compressed references as the JVM logs it and as JOL reports it, the number of objects, the
// collections around the fill of the list and three rows: after the fill, after the sort and after the forced young
// collection. A row that the function does not know and a run with a missing or a repeated row are errors.
function gcLayoutRuns() {
  const file = 'extra/gc-layout.txt';
  const stages = ['after the fill', 'after the sort', 'after the forced young collection'];
  const runs = new Map();
  let run = null;
  let logged = null;
  const fail = reason => new Error(`${file}: ${reason}. Перемерьте: make probe-gc > results/${file}`);
  for (const row of lines(file)) {
    const shift = row.match(/^\[[^\]]*\]\[debug\]\[gc,heap,coops *\] Heap address: .* Oop shift amount: (\d+)$/);
    const header = row.match(/^JVM arguments: (.+)$/);
    const guessed = row.match(/^# Compressed references \(oops\): (\d+)-bit shift(?: and .+ base)?$/);
    const fill = row.match(/^objects (\d+), collections before the fill of the list (\d+), after it (\d+)$/);
    const stage = row.match(new RegExp('^ {2}(after .+?) +collections +(\\d+) +moved +(-|\\d+)'
      + ' +next after +(\\d+) +next before +(\\d+) +pass +(\\d+[.,]\\d+) ms$'));
    if (shift) {
      logged = Number(shift[1]);
    } else if (header) {
      // The argument that makes the JVM log the shift is not a part of the setting of the run
      const flags = header[1].replace(/ -Xlog:\S+/, '');
      if (runs.has(flags)) throw fail(`запуск «${flags}» повторяется`);
      run = { jvmShift: logged, rows: [] };
      logged = null;
      runs.set(flags, run);
    } else if (guessed && run) {
      if (run.jolShift !== undefined) throw fail('строка сдвига JOL повторяется');
      run.jolShift = Number(guessed[1]);
    } else if (fill && run) {
      if (run.objects !== undefined) throw fail('строка с числом объектов повторяется');
      Object.assign(run, { objects: Number(fill[1]), beforeFill: Number(fill[2]), afterFill: Number(fill[3]) });
    } else if (stage && run) {
      if (stage[1] !== stages[run.rows.length]) throw fail(`строка «${stage[1]}» стоит не на своём месте`);
      run.rows.push({
        collections: Number(stage[2]),
        moved: stage[3] === '-' ? null : Number(stage[3]),
        after: Number(stage[4]),
        ahead: Number(stage[5]),
        pass: Number(stage[6].replace(',', '.')),
      });
    } else if (row.trim() && !/^\[[^\]]*\]\[debug\]\[gc,heap,coops *\] /.test(row)) {
      throw fail(`строка «${row.trim()}» не разобрана`);
    }
  }
  for (const [flags, found] of runs) {
    const whole = found.rows.length === stages.length && found.objects > 0 && found.rows[2].moved !== null
      && found.rows[0].moved === null && found.rows[1].moved === null
      && found.jvmShift !== null && found.jolShift !== undefined;
    if (!whole) throw fail(`запуск «${flags}» записан не целиком`);
    const possible = found.rows.every(row => row.after + row.ahead <= found.objects - 1
      && (row.moved ?? 0) <= found.objects);
    if (!possible) throw fail(`в запуске «${flags}» число объектов не сходится с долями`);
  }
  return runs;
}

// One run of the probe of the layout: the rows by their stage
function gcLayout(name) {
  const run = gcLayoutRuns().get(GC_RUNS[name]);
  if (!run) throw new Error(`extra/gc-layout.txt: нет запуска с аргументами ${GC_RUNS[name]}`);
  const [fill, sort, collected] = run.rows;
  return { ...run, fill, sort, collected, pairs: run.objects - 1 };
}

// Claims of the slides and of RESEARCH.md about the young collection that returns only a part of the speed
function gcLayoutClaims() {
  const runs = Object.fromEntries(Object.keys(GC_RUNS).map(name => [name, gcLayout(name)]));
  const all = Object.values(runs);
  const large = [runs.g1Large, runs.serialLarge];
  const small = [runs.g1, runs.serialSmall];
  expect('gc', all.every(run => run.jvmShift === run.jolShift),
    'сдвиг сжатых ссылок, который берёт JOL, совпадает со сдвигом в журнале JVM',
    ...all.flatMap(run => [run.jvmShift, run.jolShift]));
  expect('gc', all.every(run => run.sort.collections === run.fill.collections
      && run.collected.collections === run.sort.collections + 1),
    'между снимками после заполнения и после сортировки сборок нет, а принудительная сборка одна',
    ...all.flatMap(run => run.rows.map(row => row.collections)));
  expect('gc', large.every(run => run.beforeFill === 0 && run.afterFill === 0 && run.fill.collections === 0
      && run.collected.moved === run.objects),
    'с молодым поколением 2 ГБ до принудительной сборки сборок нет, и она переносит все объекты',
    ...large.flatMap(run => [run.afterFill, run.fill.collections, run.collected.moved]));
  expect('gc', small.every(run => run.afterFill - run.beforeFill === 1 && run.collected.moved < run.objects * 0.6),
    'с молодым поколением по умолчанию у G1 и 256 МБ у Serial при заполнении списка проходит одна сборка,'
      + ' и принудительная переносит меньше 60 % объектов',
    ...small.flatMap(run => [run.beforeFill, run.afterFill, run.collected.moved]));
  expect('gc', runs.g1.fill.collections === runs.g1.afterFill
      && runs.serialSmall.fill.collections === runs.serialSmall.afterFill + 1,
    'к первому снимку адресов у G1 по умолчанию сборок не больше, чем при заполнении списка,'
      + ' а у Serial с 256 МБ проходит ещё одна',
    runs.g1.fill.collections, runs.g1.afterFill, runs.serialSmall.fill.collections, runs.serialSmall.afterFill);
  const { serialLarge, g1Large } = runs;
  expect('gc', serialLarge.collected.after === serialLarge.pairs && serialLarge.collected.ahead === 0,
    'после сборки Serial с молодым поколением 2 ГБ объект следующего элемента лежит сразу за предыдущим у всех пар',
    serialLarge.collected.after, serialLarge.pairs, serialLarge.collected.ahead);
  expect('gc', g1Large.collected.after === 0,
    'после сборки G1 с молодым поколением 2 ГБ объект следующего элемента ни у одной пары не лежит сразу за предыдущим',
    g1Large.collected.after);
  expect('gc', large.every(run => run.collected.pass < run.fill.pass * 1.25),
    'когда сборка переносит все объекты, обход не больше чем на 25 % дольше обхода в порядке добавления',
    ...large.flatMap(run => [run.fill.pass, run.collected.pass]));
  // The times of the pass before and after the sort, weighted by the share of the moved objects
  const weighted = run => (run.collected.moved * run.fill.pass + (run.objects - run.collected.moved) * run.sort.pass)
    / run.objects;
  expect('gc', all.every(run => Math.abs(run.collected.pass - weighted(run)) < run.sort.pass * 0.03),
    'время обхода после сборки отличается от суммы времён до и после сортировки, взвешенной по доле перенесённых'
      + ' объектов, меньше чем на 3 % времени после сортировки',
    ...all.flatMap(run => [weighted(run), run.collected.pass]));
  const collected = { size: 10000000, order: 'SORTED_THEN_YOUNG_GC' };
  // The table of RESEARCH.md repeats the record of every configuration, and the text quotes two exact counts
  const grouped = number => String(number).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const docRows = readFileSync('RESEARCH.md', 'utf8').split('\n');
  const configurations = [
    ['| G1 | по умолчанию |', runs.g1],
    ['| G1 | 2 ГБ |', runs.g1Large],
    ['| Serial | 2 ГБ |', runs.serialLarge],
    ['| Serial | 256 МБ |', runs.serialSmall],
  ];
  const repeated = configurations.map(([prefix, run]) => {
    const row = docRows.find(line => line.startsWith(prefix)) ?? '';
    const moved = run.collected.moved === run.objects ? `все ${grouped(run.objects)}` : grouped(run.collected.moved);
    // The third cell is the number of collections while the list is filled
    return row.split('|')[3]?.trim() === String(run.afterFill - run.beforeFill) && row.includes(moved)
      && [run.collected.pass, run.sort.pass, run.fill.pass].every(pass => row.includes(`${ru(pass, 2)} мс`));
  });
  expect('gc', repeated.every(Boolean), 'строки таблицы RESEARCH.md повторяют запись пробы GC по каждой конфигурации',
    ...repeated.map(Number));
  const doc = docRows.join(' ').replace(/\s+/g, ' ');
  const shiftTexts = [`${runs.g1.jvmShift} бита`, `Oop shift amount: ${runs.g1.jvmShift}`];
  expect('gc', shiftTexts.every(text => phrase('RESEARCH.md', text) === ''),
    'RESEARCH.md называет сдвиг сжатых ссылок, как в журнале JVM', runs.g1.jvmShift);
  const quoted = [g1Large.collected.ahead, serialLarge.collected.after];
  expect('gc', quoted.every(number => doc.includes(grouped(number))),
    'RESEARCH.md приводит точные числа соседства из записи пробы GC', ...quoted);
  // The share of the pairs of G1 where the object lies right before the previous one
  const share = Math.round(100 * g1Large.collected.ahead / g1Large.pairs);
  const glossary = readFileSync('GLOSSARY.md', 'utf8').replace(/\s+/g, ' ');
  expect('gc', doc.includes(`у ${grouped(g1Large.collected.ahead)} пар, это ${share} %, он лежит прямо перед ним`)
      && glossary.includes(`После сборки G1 у ${share} % пар он лежит прямо перед ним`),
    'RESEARCH.md и GLOSSARY.md называют долю пар G1, у которых объект лежит прямо перед предыдущим, как в записи',
    share);
  const jmhAfter = jmhIn('extra/GcDefault.json', 'LocalityBench', 'sum', collected) / 1e6;
  expect('gc', Math.abs(runs.g1.collected.pass / jmhAfter - 1) < 0.15,
    'время обхода после сборки с G1 по умолчанию в пробе и в JMH различается меньше чем на 15 %',
    runs.g1.collected.pass, jmhAfter);
  const jmhSerial = jmh('LocalityBench', 'sum', collected) / 1e6;
  expect('gc', Math.abs(serialLarge.collected.pass / jmhSerial - 1) < 0.15,
    'время обхода после сборки с Serial и флагами LocalityBench в пробе и в JMH различается меньше чем на 15 %',
    serialLarge.collected.pass, jmhSerial);
}

// Reads the summary of the demo with the logs of HotSpot that tools/demo-trace-summary.sh printed
function demoTrace() {
  const file = 'extra/demo-trace.txt';
  const rows = lines(file);
  const find = pattern => rows.map(row => row.match(pattern)).filter(match => match);
  const one = (pattern, what) => {
    const found = find(pattern);
    if (found.length !== 1) {
      throw new Error(`${file}: строк «${what}»: ${found.length}. Перемерьте: make demo-trace > results/${file}`);
    }
    return found[0];
  };
  const entered = find(new RegExp('^OSR-версия scoreDynamic от C2: компиляция (\\d+), установлена на ([\\d.]+) с,'
    + ' сбросов: (\\d+), зависимостей call_site_target_value: (\\d+)$'));
  const regular = one(new RegExp('^Обычные версии scoreDynamic от C2, зависимостей call_site_target_value у каждой:'
    + '((?: \\d+)+)$'), 'обычные версии');
  const counts = one(new RegExp('^от первого события после привязки до последнего: событий интерпретатора (\\d+),'
    + ' строк барьера входа (\\d+)$'), 'события и строки барьера');
  const timeline = find(/^ +([\d.]+) с {2}(.+)$/).map(match => ({ at: Number(match[1]), text: match[2] }));
  if (!entered.length || !timeline.length) throw new Error(`${file}: итог не разобран`);
  return {
    // The demo prints the time of a call in the windows that end at 9.5 and at 10 seconds
    windows: find(/^t=\s*([\d.,]+) с\s+weight=(\d+)\s+(.+?) нс\/вызов/).map(match => ({
      end: Number(match[1].replace(',', '.')),
      weight: Number(match[2]),
      ns: Number(match[3].replace(/\D/g, '')) / 10,
    })),
    entered: entered.map(match => ({ at: Number(match[2]), dropped: Number(match[3]), targets: Number(match[4]) })),
    regular: regular[1].trim().split(' ').map(Number),
    timeline,
    seconds: find(/^ +(\d+) +(\d+) +(\d+)$/).map(match => ({
      second: Number(match[1]), events: Number(match[2]), barrier: Number(match[3]),
    })),
    events: Number(counts[1]),
    barrier: Number(counts[2]),
    eventsBefore: Number(one(/^событий интерпретатора до привязки: (\d+)$/, 'события до привязки')[1]),
    between: Number(one(/^событий интерпретатора между первыми двумя уведомлениями main после привязки: (\d+)$/,
      'события между уведомлениями')[1]),
    cacheLines: Number(one(/^строк журнала inline cache о scoreDynamic после привязки: (\d+)$/,
      'строки inline cache')[1]),
  };
}

// The moments of the slow window from the timeline of the summary of the demo with the logs
function slowWindowTrace() {
  const trace = demoTrace();
  const at = start => trace.timeline.filter(row => row.text.startsWith(start));
  const bounds = at('scoreDynamic: вызов из ').filter(row => row.text.endsWith(', привязан к интерпретатору'));
  if (bounds.length === 0) throw new Error('extra/demo-trace.txt: вызов не привязывался к интерпретатору');
  // The summary starts the window at the last binding
  const last = bounds.at(-1);
  const bound = last.at;
  // The compiled version that holds the call, as the summary names it
  const holder = last.text.replace(/^scoreDynamic: вызов из (.+), привязан к интерпретатору$/, '$1');
  const notices = at('main: уведомление счётчика цикла из кода C1')
    .map(row => ({ at: row.at, edges: Number(row.text.match(/обратных переходов (\d+)$/)[1]) }));
  // The first regular C2 version of scoreDynamic that HotSpot installed after the call was set to the interpreter
  const fresh = at('scoreDynamic: установлена обычная версия от C2').find(row => row.at >= bound - 0.002)?.at;
  const resets = trace.timeline.flatMap(row => {
    const pattern = new RegExp('^(main|scoreDynamic): (OSR-версия|обычная версия) от C2, компиляция (\\d+),'
      + ' сброшена: marked for deoptimization$');
    const match = row.text.match(pattern);
    return match && Math.abs(row.at - bound) < 0.003
      ? [{ method: match[1], kind: match[2], id: match[3], at: row.at }] : [];
  });
  return {
    trace,
    bound,
    holder,
    // When HotSpot made the version that holds the call not entrant because a higher version of the loop came
    holderLeft: trace.timeline.find(row => row.text === `main: ${holder.replace('OSR-версии main', 'OSR-версия')}`
      + ', сброшена: OSR invalidation of lower level')?.at,
    notices,
    firstEvent: at('scoreDynamic: первое событие интерпретатора')[0]?.at,
    lastEvent: at('scoreDynamic: последнее событие интерпретатора')[0]?.at,
    fresh,
    // The version that the fresh one replaced was made not entrant at the switch
    dropped: resets.find(reset => reset.method === 'scoreDynamic')?.at,
    mainInstalls: at('main: установлена OSR-версия от C2').map(row => row.at),
    mainLeft: at('main: OSR-версия от C1').filter(row => row.text.endsWith('OSR invalidation of lower level'))
      .map(row => row.at),
    mainInterpreted: at('main: событие счётчика цикла в интерпретаторе').map(row => row.at),
    // The versions that HotSpot made not entrant at the moment of the switch, and whether each one was installed before
    switched: resets.map(reset => `${reset.method}: ${reset.kind}`).sort(),
    resetsLinked: resets.every(reset => trace.timeline.some(row => row.at < reset.at
      && new RegExp(`^${reset.method}: установлена ${reset.kind} от C2, компиляция ${reset.id}$`).test(row.text))
      && !trace.timeline.some(row => row.at < reset.at
        && new RegExp(`^${reset.method}: .* от C2, компиляция ${reset.id}, сброшена`).test(row.text))),
    // The iterations of the loop of main between the two notices after the binding
    iterations: notices.filter(notice => notice.at > bound).length === 2
      ? notices.filter(notice => notice.at > bound)[1].edges - notices.filter(notice => notice.at > bound)[0].edges
      : undefined,
  };
}

// Claims of the slides and of the README about the slow window that rest on the summary of the demo with the logs
function slowWindowClaims() {
  const window = slowWindowTrace();
  const { trace, notices, bound } = window;
  const [version] = trace.entered;
  const slow = trace.windows.find(row => row.end === 9.5 && row.weight === 0);
  expect('demo', slow !== undefined && slow.ns > 10000, 'в прогоне с журналами вызов в окне 9,5 с дороже 10 мкс',
    slow?.ns ?? 0);
  expect('demo', trace.entered.length === 1 && version.at < 1 && version.dropped === 0 && version.targets === 0,
    'у scoreDynamic одна OSR-версия от C2: установлена в первую секунду, не сброшена, от цели call site не зависит',
    trace.entered.length, version.at, version.dropped, version.targets);
  expect('demo', trace.regular.length === 4 && trace.regular.every(count => count === 1),
    'у scoreDynamic четыре обычные версии от C2, у каждой одна зависимость от цели call site', ...trace.regular);
  expect('demo', /^OSR-версии main от C1, компиляция \d+$/.test(window.holder) && window.holderLeft < bound,
    'вызов, привязанный к интерпретатору, лежит в OSR-версии main от C1, которую HotSpot сбросил раньше',
    window.holderLeft ?? 0, bound);
  expect('demo', trace.barrier === 2 * trace.events && trace.events > 8192,
    'в сводке окна строк барьера входа вдвое больше, чем событий интерпретатора. Событий больше 8192',
    trace.events, trace.barrier);
  expect('demo', trace.eventsBefore < 200, 'до привязки событий интерпретатора для scoreDynamic меньше 200',
    trace.eventsBefore);
  expect('demo', trace.cacheLines === 0, 'после привязки в журнале inline cache нет строк о scoreDynamic',
    trace.cacheLines);
  expect('demo', window.switched.join() === 'main: OSR-версия,scoreDynamic: обычная версия' && window.resetsLinked,
    'при переключении помечены made not entrant с причиной marked for deoptimization обычная версия scoreDynamic'
      + ' от C2 и OSR-версия main от C2, обе установлены раньше', window.switched.length);
  // The table by seconds must agree with the totals of the summary
  const inWindow = trace.seconds.filter(row => row.second >= Math.floor(bound));
  const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
  expect('demo', sum(inWindow, 'events') === trace.events && sum(inWindow, 'barrier') === trace.barrier
      && sum(trace.seconds, 'events') === trace.eventsBefore + trace.events
      && new Set(trace.seconds.map(row => row.second)).size === trace.seconds.length
      && trace.seconds.at(-1).second === Math.floor(window.lastEvent),
    'посекундная таблица сходится с итогами: события и строки барьера в секундах окна, события за весь прогон,'
      + ' секунды не повторяются и последняя совпадает с секундой последнего события',
    sum(inWindow, 'events'), trace.events, sum(inWindow, 'barrier'), trace.barrier);
  const even = notices.slice(1).every((notice, i) => notice.edges - notices[i].edges === 8192);
  expect('demo', notices.length >= 3 && even, 'уведомления main из кода C1 идут через 8192 обратных перехода',
    ...notices.map(notice => notice.edges));
  const later = notices.filter(notice => notice.at > bound);
  expect('demo', later.length === 2 && trace.between === 8192 && window.iterations === trace.between,
    'между двумя уведомлениями main после привязки 8192 итерации цикла и столько же событий интерпретатора'
      + ' для scoreDynamic', later.length, trace.between, window.iterations ?? 0);
  const installed = window.mainInstalls.findLast(time => time < bound);
  expect('demo', installed !== undefined && window.mainLeft.some(time => Math.abs(time - installed) < 0.002),
    'OSR-версия main от C2 установлена до привязки, и в пределах 2 мс от этого сброшена OSR-версия от C1',
    installed ?? 0);
  const reinstalled = window.mainInstalls.find(time => time > bound);
  expect('demo', later.length === 2 && reinstalled > later[0].at && reinstalled < later[1].at,
    'после привязки main дважды уведомляет из кода C1, и между уведомлениями установлена новая OSR-версия от C2',
    ...later.map(notice => notice.at), reinstalled ?? 0);
  const end = later.at(-1)?.at ?? 0;
  expect('demo', Math.abs(window.firstEvent - bound) < 0.0025 && Math.abs(window.lastEvent - end) < 0.0005,
    'Первое событие интерпретатора для scoreDynamic записано в пределах 2,5 мс от привязки. Последнее записано в'
      + ' пределах 0,5 мс от второго уведомления main',
    window.firstEvent ?? 0, bound, window.lastEvent ?? 0, end);
  expect('demo', window.mainInterpreted.some(time => Math.abs(time - end) < 0.0005),
    'сразу за вторым уведомлением main записано событие счётчика цикла main в интерпретаторе', end);
  const gap = window.fresh - window.dropped;
  expect('demo', gap >= 0 && gap < 0.01,
    'новая обычная версия scoreDynamic от C2 установлена меньше чем через 10 мс после сброса прежней',
    window.dropped ?? 0, window.fresh ?? 0);
}

// The time of a call in the slow window for three values of Tier0BackedgeNotifyFreqLog.
// The function also gives the time that the runs with the values 10 and 12 predict for the value 11 when the time is
// a straight line of 2^N.
// The window is the one that ends at 9.5 seconds in all three runs.
function slowCallModel() {
  const cost = file => {
    const run = demoRun(file);
    const slow = slowWindows(run.windows).find(window => window.end === 9.5);
    if (!slow) throw new Error(`${file}: окно 9,5 с не медленное`);
    // The window must follow the second switch to 0: the weight goes 3, 0, 3, 0
    if (run.switches.slice(0, 3).map(change => `${change.at}:${change.weight}`).join() !== '3:0,6:3,9:0') {
      throw new Error(`${file}: переключения веса не те, что в основном демо`);
    }
    return { ns: slow.ns, size: run.size, jdk: run.rows.find(row => row.startsWith('JDK:')) };
  };
  const [ten, eleven, twelve] = ['live/toggle.txt', 'extra/demo-interp-notify11.txt', 'extra/demo-interp-notify12.txt']
    .map(cost);
  const sameSize = eleven.size === ten.size && twelve.size === ten.size;
  if (!sameSize) throw new Error('Демо записаны на массивах разного размера');
  if (eleven.jdk !== ten.jdk || twelve.jdk !== ten.jdk) throw new Error('Демо записаны на разных версиях JDK');
  const slope = (twelve.ns - ten.ns) / (4096 - 1024);
  return { measured: [ten.ns, eleven.ns, twelve.ns], predicted: ten.ns + (2048 - 1024) * slope };
}

// Windows where the weight is already 0 but a call still costs more than half of a call with the loop
function slowWindows(windows) {
  const loop = median(windows.filter(window => window.weight !== 0).map(window => window.ns));
  return windows.filter(window => window.weight === 0 && window.ns > loop / 2);
}

charts['05-live-toggle'] = () => {
  const { rows, size, windows, switches } = demoRun('live/toggle.txt');
  const jdkLine = rows.find(row => row.startsWith('JDK: '))?.match(/^JDK: (\d+)/);
  const nanoTimeLine = rows
    .find(row => row.startsWith('System.nanoTime(): '))
    ?.match(/^System\.nanoTime\(\): (.+) нс\/вызов/);
  if (!jdkLine || !nanoTimeLine) {
    throw new Error('05: в выводе демо нет строк JDK и nanoTime. Перемерьте: make measure-live');
  }
  const nanoTime = Number(nanoTimeLine[1].replace(/\D/g, '')) / 10;
  const loop = median(windows.filter(window => window.weight !== 0).map(window => window.ns));
  const noLoop = median(windows.filter(window => window.weight === 0).map(window => window.ns));
  expect('05', noLoop < loop / 100, 'с весом 0 вызов на порядки быстрее', noLoop, loop);
  const onlyNanoTime = noLoop > nanoTime * 0.7 && noLoop < nanoTime * 1.3;
  expect('05', onlyNanoTime, 'с весом 0 остаётся один вызов nanoTime', noLoop, nanoTime);
  // The chart does not say why the call is slow. The README explains it.
  const lagging = slowWindows(windows);
  const seconds = Math.ceil(windows.at(-1).end);
  const left = 190;
  const right = 1530;
  const bottom = 780;
  const top = 190;
  const x = t => left + (right - left) * t / seconds;
  const y = ns => bottom - Math.log10(Math.max(ns, 1)) * 100;
  // Periods of a constant weight: from the start to the first switch, then from switch to switch
  const periods = [{ at: 0, weight: windows[0].weight }, ...switches]
    .map((change, i, all) => ({ from: change.at, to: all[i + 1]?.at ?? seconds, weight: change.weight }))
    .filter(period => period.to > period.from);
  const firstFast = periods.find(period => period.weight === 0);
  const middle = (x(firstFast.from) + x(firstFast.to)) / 2;
  const axis = { size: 24, fill: C.muted, anchor: 'middle' };
  const blue = { size: 24, fill: C.blue, anchor: 'middle' };
  return frame(
    'Вес меняется на ходу: код компилируется заново под новое значение',
    `Время одного вызова scoreDynamic на ${size / 1000} тыс. элементов, окна по 0,5 с.`
      + ` OpenJDK ${jdkLine[1]}, ${machine()}`,
    periods.map(period => [
      rect(x(period.from), top, x(period.to) - x(period.from), bottom - top, period.weight === 0 ? C.blueBg : C.panel),
      text((x(period.from) + x(period.to)) / 2, top + 42, `вес = ${period.weight}`, {
        size: 28,
        weight: 700,
        anchor: 'middle',
        fill: period.weight === 0 ? C.blue : C.ink,
      }),
    ]),
    [['1 нс', 1], ['10 нс', 10], ['100 нс', 100], ['1 мкс', 1e3], ['10 мкс', 1e4], ['100 мкс', 1e5]].map(
      ([label, ns]) => text(left - 12, y(ns) + 8, label, { size: 24, fill: C.muted, anchor: 'end' }),
    ),
    windows.map(window => rect(
      x(window.end - 0.5) + 5,
      y(window.ns),
      x(window.end) - x(window.end - 0.5) - 10,
      bottom - y(window.ns),
      window.weight === 0 ? C.blue : C.dark,
    )),
    switches.filter(change => change.at < seconds).map(
      change => line(x(change.at), top, x(change.at), bottom, C.red, { width: 3, dash: '10 8' }),
    ),
    Array.from({ length: seconds + 1 }, (_, t) => text(x(t), bottom + 34, t, axis)),
    text((left + right) / 2, bottom + 76, 'секунды от старта', axis),
    text(middle, y(noLoop) - 96, `≈ ${short(noLoop)} нс: цикла нет,`, blue),
    text(middle, y(noLoop) - 62, 'остался вызов nanoTime', blue),
    text(middle, y(noLoop) - 28, `(он сам стоит ${short(nanoTime)} нс)`, blue),
    lagging.map(window => [
      text(x(window.end) + 12, y(window.ns) + 60, 'вес уже 0,', { size: 24, fill: C.red }),
      text(x(window.end) + 12, y(window.ns) + 94, 'а вызов ещё дорогой', { size: 24, fill: C.red }),
    ]),
  );
};

// A pair of bars: random order and sorted order
function orderPair(values) {
  return [{ value: values[0], color: C.dark }, { value: values[1], color: C.blue }];
}

const ORDER_LEGEND = [[C.dark, 'случайный порядок'], [C.blue, 'отсортированный']];

// Time of one BranchBench call in nanoseconds on an array of 1 million elements, the size that the captions state
function branchBench(method, sorted) {
  return jmh('BranchBench', method, { size: 1000000, sorted });
}

charts['07-branch-vs-cmov-times'] = () => {
  const ms = (method, sorted) => branchBench(method, sorted) / 1e6;
  const plain = [ms('sumIfLarge', false), ms('sumIfLarge', true)];
  const branchy = [ms('sumIfLargeBranchy', false), ms('sumIfLargeBranchy', true)];
  const mixed = [ms('sumIfLargeMixed', false), ms('sumIfLargeMixed', true)];
  const plainRatio = Math.max(...plain) / Math.min(...plain);
  expect('07', plainRatio < 1.25, 'по умолчанию порядок данных не важен', ...plain);
  expect('07', branchy[0] > branchy[1] * 2, 'с if сортировка ускоряет', ...branchy);
  expect('07', mixed[0] > mixed[1] * 2, 'если в теле if больше работы, сортировка ускоряет и без запрета', ...mixed);
  const group = (label, values, note) => ({ label, note, bars: orderPair(values) });
  return frame(
    'long[] на 1 млн: сортировка помогает, только если в коде остался if',
    `1 млн элементов, время прохода, мс. JMH, ${jdk('BranchBench')}, ${machine()}`,
    legend(100, 230, ORDER_LEGEND),
    groupedBars({
      digits: 2,
      top: 340,
      x0: 100,
      x1: 1500,
      width: 130,
      groups: [
        group('по умолчанию', plain, 'прибавляем v, C2 выбирает cmov'),
        group('if: cmov запрещён', branchy, 'прибавляем v, cmov запрещён'),
        group('тело if тяжелее', mixed, 'прибавляем halfMix(v), без запрета'),
      ],
    }),
    text(333, 300, 'разницы нет', { size: 30, weight: 700, anchor: 'middle', fill: C.red }),
    text(800, 300, times(branchy[0] / branchy[1]), { size: 30, weight: 700, anchor: 'middle', fill: C.red }),
    text(1267, 300, times(mixed[0] / mixed[1]), { size: 30, weight: 700, anchor: 'middle', fill: C.red }),
    notes(
      820,
      ['cmov — инструкция, которая выбирает значение по условию без перехода: предсказывать нечего.'],
      ['Запрет cmov: -XX:ConditionalMoveLimit=0.'],
    ),
  );
};

charts['08-branch-predictor'] = () => {
  const ns = branchBench;
  const random = ns('sumIfLargeBranchy', false);
  const sorted = ns('sumIfLargeBranchy', true);
  const cmov = ns('sumIfLarge', false);
  const cmovSorted = ns('sumIfLarge', true);
  const same = Math.max(cmov, cmovSorted) < Math.min(cmov, cmovSorted) * 1.25;
  expect('08', same, 'без запрета cmov порядок данных не важен', cmov, cmovSorted);
  expect('08', random > sorted * 2, 'if на случайных данных медленнее, чем на отсортированных', random, sorted);
  // The pattern is a fixed list so the picture does not change between builds
  const taken = [1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 0, 0, 0, 1, 0, 1, 0, 1].map(Boolean);
  const missed = [0, 2, 3, 4, 5, 7, 8, 13, 14, 16, 19, 20, 21, 22, 23];
  const x = i => 300 + i * 34;
  const squares = (y, colors) => colors.map((color, i) => rect(x(i), y, 29, 40, color));
  const cross = (i, y) => text(x(i) + 14, y, '✗', { size: 24, fill: C.red, anchor: 'middle' });
  const row = (y, name, order, value, color, note) => [
    text(50, y + 8, name, { size: 30, weight: 700 }),
    text(50, y + 44, order, { size: 24, fill: C.muted }),
    text(1150, y + 12, time(value), { size: 38, weight: 700, fill: color }),
    text(1150, y + 48, note, { size: 24, fill: C.muted }),
  ];
  return frame(
    'Цикл с переходом зависит от порядка данных, цикл с cmov нет',
    'Схема, не замер: квадрат — один элемент, условие v >= порог истинно (синий) или ложно (серый)',
    row(236, 'Переход,', 'случайный порядок', random, C.red, 'ошибок много'),
    squares(236, taken.map(yes => (yes ? C.blue : C.bar))),
    missed.map(i => cross(i, 308)),
    row(406, 'Переход,', 'отсортировано', sorted, C.green, 'ошибка на границе'),
    squares(406, taken.map((_, i) => (i < 12 ? C.bar : C.blue))),
    cross(12, 478),
    row(576, 'cmov (по умолчанию),', 'любой порядок', cmov, C.blue, 'порядок не важен'),
    squares(576, taken.map(yes => (yes ? C.blueBg : C.panel))),
    line(50, 700, 1550, 700, C.grid, { width: 3 }),
    notes(
      756,
      ['✗ — ошибка предсказателя переходов: процессор выбрасывает начатую работу.'],
      [`Случайный порядок против отсортированного: около ${time((random - sorted) / 1e6)} на элемент разницы.`],
      [`Без запрета cmov порядок данных не влияет: ${time(cmov)} на случайных`
        + ` и ${time(cmovSorted)} на отсортированных.`],
      ['Без запрета в машинном коде цикла вместо перехода стоит csel: make asm.'],
    ),
  );
};

charts['09-list-sum-times'] = () => {
  const ms = (method, order) => jmh('LocalityBench', method, { size: 10000000, order }) / 1e6;
  const array = ms('primitiveSum', 'ALLOCATION');
  const inOrder = ms('sum', 'ALLOCATION');
  const sorted = ms('sum', 'SORTED');
  expect('09', sorted > inOrder * 2, 'отсортированный список медленнее', sorted, inOrder);
  return frame(
    `Сумма 10 млн чисел: отсортированный список ${times(sorted / inOrder)} медленнее`,
    `Время одного прохода, мс. JMH, ${jdk('LocalityBench')}, Serial GC, ${machine()}`,
    hbars({
      digits: 1,
      y0: 250,
      step: 190,
      thick: 90,
      rows: [
        { label: ['long[]'], value: array, color: C.bar },
        { label: ['ArrayList<Long>', 'в порядке добавления'], value: inOrder, color: C.dark },
        { label: ['ArrayList<Long>', 'после сортировки'], value: sorted, color: C.red },
      ],
    }),
  );
};

charts['11-predictor-vs-memory'] = () => {
  const ms = (method, order) => jmh('LocalityBench', method, { size: 10000000, order }) / 1e6;
  const inOrder = ms('sumIfLargeBranchy', 'ALLOCATION');
  const sorted = ms('sumIfLargeBranchy', 'SORTED');
  // The baseline is a traversal without a condition: in some runs the time of sumIfLarge changes from fork to fork
  const baseline = ms('sum', 'ALLOCATION');
  expect('11', sorted > inOrder, 'разброс по памяти обходится дороже непредсказуемого if', sorted, inOrder);
  return frame(
    'Разброс по памяти дороже непредсказуемого if',
    'ArrayList<Long> на 10 млн, сумма элементов больше порога, cmov запрещён, мс.'
      + ` JMH, ${jdk('LocalityBench')}, ${machine()}`,
    hbars({
      digits: 1,
      y0: 290,
      step: 190,
      thick: 80,
      rows: [
        { label: ['В порядке добавления:', 'if непредсказуем,', 'объекты подряд'], value: inOrder, color: C.dark },
        { label: ['После сортировки:', 'if предсказуем,', 'объекты по всей памяти'], value: sorted, color: C.red },
      ],
    }),
    notes(
      730,
      [`Тот же обход без условия, объекты лежат подряд: ${short(baseline)} мс.`],
      [`С условием: ${short(inOrder)} мс в порядке добавления, ${short(sorted)} мс после сортировки.`,
        { weight: 700, fill: C.red }],
    ),
  );
};

charts['12-young-gc'] = () => {
  const ms = (method, order) => jmh('LocalityBench', method, { size: 10000000, order }) / 1e6;
  const sum = [ms('sum', 'SORTED'), ms('sum', 'SORTED_THEN_YOUNG_GC')];
  const branchy = [ms('sumIfLargeBranchy', 'SORTED'), ms('sumIfLargeBranchy', 'SORTED_THEN_YOUNG_GC')];
  expect('12', sum[1] < sum[0] / 2, 'сборка вернула скорость обхода', ...sum);
  const branchyAlloc = ms('sumIfLargeBranchy', 'ALLOCATION');
  expect(
    '12',
    branchy[1] < Math.min(branchy[0], branchyAlloc),
    'с условием и if без cmov после сборки быстрее, чем после сортировки и чем в порядке добавления',
    ...branchy,
    branchyAlloc,
  );
  return frame(
    'Одна сборка молодого поколения вернула скорость',
    `ArrayList<Long> на 10 млн, время одного прохода. JMH, ${jdk('LocalityBench')}, Serial GC, ${machine()}`,
    youngGcDiagram(150),
    rect(50, 700, 1500, 130, C.greenBg, { radius: 12 }),
    text(80, 748, 'Копирующая сборка обходит массив ссылок по порядку и кладёт каждый Long следом за предыдущим.'),
    text(
      80,
      796,
      `Обход: ${short(sum[0])} мс → ${short(sum[1])} мс.  С условием (cmov запрещён): ${short(branchy[0])} мс`
        + ` → ${short(branchy[1])} мс; в порядке добавления ${short(branchyAlloc)} мс.`,
      { size: 27, weight: 700 },
    ),
  );
};

const STRIDES = [1, 2, 4, 8, 16, 32, 64];

function javaStrides(size) {
  return STRIDES.map(step => jmh('StrideBench', `stride${step}`, { size }));
}

charts['13-stride-32kb'] = () => {
  const us = javaStrides(4096).map(ns => ns / 1e3);
  const ratio = us[0] / us[3];
  expect('13', ratio > 6, 'в кэше шаг 8 быстрее шага 1 примерно во столько раз, во сколько меньше работы', ratio);
  const followsWork = STRIDES.slice(0, 4).every((step, i) => Math.abs(us[i] * step / us[0] - 1) < 0.3);
  expect('13', followsWork, 'до шага 8 время идёт за работой', ...us.slice(0, 4));
  const faster = us.every((value, i) => i === 0 || value < us[i - 1]);
  expect('13', faster, 'с каждым шагом проход быстрее', ...us);
  return frame(
    '32 КБ: меньше работы, меньше времени',
    `Время одного прохода по long[], мкс. JMH, ${jdk('StrideBench')}, ${machine()}`,
    forecastLegend(830, 270),
    vbars({
      digits: 2,
      top: 330,
      bars: STRIDES.map((step, i) => ({
        label: `шаг ${step}`,
        value: us[i],
        mark: us[0] / step,
        color: step === 8 ? C.blue : C.bar,
      })),
    }),
    text(816, 560, 'шаг 8 быстрее', { size: 30, weight: 700, anchor: 'middle', fill: C.blue }),
    text(816, 598, `шага 1 ${times(ratio)}`, { size: 30, weight: 700, anchor: 'middle', fill: C.blue }),
  );
};

charts['14-stride-512mb'] = () => {
  const ms = javaStrides(67108864).map(ns => ns / 1e6);
  const ratio = ms[0] / ms[3];
  expect('14', ratio < 4, 'на большом массиве шаг 8 быстрее шага 1 гораздо меньше чем в 8 раз', ratio);
  expect('14', ms[4] > ms[3] * 0.9, 'шаг 16 не быстрее шага 8', ms[4], ms[3]);
  return frame(
    `512 МБ: шаг 8 лишь ${times(ratio)} быстрее шага 1`,
    `Время одного прохода по long[], мс. JMH, ${jdk('StrideBench')}, ${machine()}`,
    forecastLegend(830, 230),
    vbars({
      digits: 1,
      top: 330,
      bars: STRIDES.map((step, i) => ({
        label: `шаг ${step}`,
        value: ms[i],
        mark: ms[0] / step,
        color: step === 8 || step === 16 ? C.blue : C.bar,
      })),
    }),
    notes(
      870,
      [`Шаг 16 ${stepSixteen(ms[4] / ms[3])}: ${short(ms[4])} мс против ${short(ms[3])} мс.`, { weight: 700 }],
    ),
  );
};

// Which of 64 longs the loop reads at the steps 1, 8, 16 and 32 and which cache lines the memory sends.
// The size of a line is the one that the OS reports. The picture shows geometry only.
charts['15-cache-lines'] = () => {
  const lineBytes = Number(cacheLineBytes());
  const perLine = lineBytes / 8;
  const numbers = 64;
  const x = index => 330 + index * 18 + Math.floor(index / perLine) * 14;
  const top = row => 190 + row * 150;
  const fetchedLines = step => new Set(Array.from({ length: numbers }, (_, index) => index)
    .filter(index => index % step === 0)
    .map(index => Math.floor(index / perLine)));
  const steps = [1, 8, 16, 32];
  const withStep8 = fetchedLines(8).size;
  return frame(
    '',
    `Схема. Линия кэша L2 ${lineBytes} байт: столько показывает sysctl hw.cachelinesize. Число long занимает 8 байт`,
    steps.map((step, row) => {
      const lines = fetchedLines(step);
      const reads = Math.ceil(numbers / step);
      const same = step > 8 && lines.size === withStep8 ? `, те же линии, что при шаге 8` : '';
      const lineWord = plural(lines.size, 'линия', 'линии', 'линий');
      return [
        text(50, top(row) + 34, `шаг ${step}`, { size: 34, weight: 700 }),
        Array.from({ length: numbers }, (_, index) => {
          const read = index % step === 0;
          const fetched = lines.has(Math.floor(index / perLine));
          return rect(x(index), top(row), 17, 46, read ? C.blue : fetched ? C.blueBg : C.grid);
        }),
        text(
          330,
          top(row) + 88,
          `читаем ${reads} ${plural(reads, 'число', 'числа', 'чисел')}, затронуто `
            + `${lines.size} ${lineWord}${same}`,
          { size: 26 },
        ),
      ];
    }),
    line(50, top(4) - 40, 1550, top(4) - 40, C.grid, { width: 3 }),
    legend(50, top(4) + 10, [
      [C.blue, 'прочитанный long'],
      [C.blueBg, 'другие long той же линии'],
      [C.grid, 'линия без чтений'],
    ], { step: 450 }),
  );
};

// The time per read or per block of a probe row, computed from the time of the pass.
// The row must be given in the expected unit and its two columns must agree: the time of the pass divided by the number
// of reads of the pass is the printed time per read, up to the rounding of both columns.
function perRead(row, reads, name, unit = 'read') {
  if (row.unit !== unit) throw new Error(`${name}: время дано не на ${unit === 'read' ? 'чтение' : 'блок'}`);
  const fromPass = row.ms * 1e6 / reads;
  const rounding = row.nsStep / 2 + row.msStep / 2 * 1e6 / reads;
  if (!(row.ms > 0 && row.ns > 0) || Math.abs(fromPass - row.ns) > rounding + 1e-9) {
    throw new Error(`${name}: время прохода ${row.ms} мс и время чтения ${row.ns} нс не сходятся`);
  }
  return fromPass;
}

const SUM_LOOPS = {
  one: '1 sum',
  pair: '1 sum, two longs per iteration',
  xorOutside: '1 sum, xor outside the sum',
  xorInside: '1 sum, xor inside the sum',
  two: '2 sums',
  four: '4 sums',
  eight: '8 sums',
};

// The time per long of every loop of the sums on the small and on the large array.
// The file is the recorded output of the probe or the output of the run that printed the machine code of the loops.
// The small array has 8192 longs and a pass over it is repeated 1024 times. The large array has 67,108,864 longs.
function sums(path = 'extra/cache-probe.txt') {
  const row = probeLookup(path);
  const title = 'sums of all longs of an array of 64 KB and of an array of 512 MB';
  const read = (size, reads) => Object.fromEntries(Object.entries(SUM_LOOPS).map(([key, loop]) => {
    const name = `${size}, ${loop}`;
    return [key, perRead(row(title, name), reads, name)];
  }));
  return { small: read('64 KB', 8192 * 1024), large: read('512 MB', 67108864) };
}

// The relations between the loops of the sums that the slides and RESEARCH.md state.
// They must hold in the recorded output of the probe and in the run that printed the machine code of the loops.
function sumClaims() {
  const runs = [['extra/cache-probe.txt', 'в записи пробы'], ['extra/asm-sums-log.txt', 'в запуске с листингами']];
  const within = (a, b, share) => Math.abs(a / b - 1) < share;
  for (const [path, run] of runs) {
    const sum = sums(path);
    const places = [sum.small, sum.large];
    expect('sums', places.every(place => within(place.pair, place.one, 0.1)),
      `${run} одна сумма с одним и с двумя элементами за итерацию различается меньше чем на 10 %`,
      ...places.flatMap(place => [place.one, place.pair]));
    expect('sums', places.every(place => within(place.xorOutside, place.pair, 0.1)),
      `${run} xor вне суммы меняет время на элемент меньше чем на 10 %`,
      ...places.flatMap(place => [place.pair, place.xorOutside]));
    const longer = places.map(place => place.xorInside / place.pair);
    expect('sums', longer.every(value => value > 1.8 && value < 2.2),
      `${run} с xor внутри суммы проход в 1,8–2,2 раза дольше`, ...longer);
    const gain = places.map(place => place.pair / place.two);
    expect('sums', gain.every(value => value > 1.7 && value < 2.2),
      `${run} две независимые суммы при тех же чтениях идут в 1,7–2,2 раза быстрее одной`, ...gain);
    const { two, four, eight } = sum.large;
    expect('sums', four <= two && eight <= two, `${run} на 512 МБ четыре и восемь сумм не медленнее двух`,
      two, four, eight);
    expect('sums', within(eight, four, 0.05),
      `${run} на 512 МБ времена четырёх и восьми сумм различаются меньше чем на 5 %`, four, eight);
    expect('sums', sum.small.four < sum.small.two && sum.small.eight < sum.small.two,
      `${run} на 64 КБ четыре и восемь сумм быстрее двух`, sum.small.two, sum.small.four, sum.small.eight);
    expect('sums', sum.small.four < four && sum.small.eight < eight,
      `${run} четыре и восемь сумм на 64 КБ быстрее, чем на 512 МБ`, sum.small.four, four, sum.small.eight, eight);
    const single = ['one', 'pair', 'xorOutside', 'xorInside'];
    expect('sums', single.every(loop => within(sum.large[loop], sum.small[loop], 0.1)),
      `${run} у циклов с одной суммой время на 64 КБ и на 512 МБ различается меньше чем на 10 %`,
      ...single.flatMap(loop => [sum.small[loop], sum.large[loop]]));
  }
}

const CHAIN_COUNTS = [1, 4, 8, 16, 32, 48];

// The time per read when several chains of dependent reads go at once, by the number of chains.
// All the chains together make 6 million reads per pass.
function parallelChains() {
  const row = probeLookup('extra/cache-probe.txt');
  const title = 'chains of dependent reads at once over a random cycle of 128-byte blocks of 512 MB';
  return CHAIN_COUNTS.map(count => {
    const name = `${count} chains`;
    return perRead(row(title, name), Math.floor(6e6 / count) * count, name);
  });
}

charts['17-parallel-chains'] = () => {
  const ns = parallelChains();
  const [one, four, , sixteen, thirtyTwo, fortyEight] = ns;
  expect('17', Math.abs(four * 4 / one - 1) < 0.05, 'четыре цепочки читают вчетверо быстрее одной, в пределах 5 %',
    one, four);
  const faster = ns.slice(1, 5).every((value, i) => value < ns[i]);
  expect('17', faster, 'до 32 цепочек каждая следующая точка быстрее предыдущей', ...ns.slice(0, 5));
  const level = Math.abs(fortyEight / thirtyTwo - 1) < 0.01;
  expect('17', level, 'лучшие времена 32 и 48 цепочек различаются меньше чем на 1 %', thirtyTwo, fortyEight);
  const independentName = 'independent reads';
  const independent = perRead(
    probeLookup('extra/cache-probe.txt')(
      'one read of every 128-byte block in random order, no read waits for another', independentName),
    // One read of every 128-byte block of 512 MB
    4194304,
    independentName,
    'block',
  );
  // Reads per microsecond
  const rate = ns.map(value => 1000 / value);
  return frame(
    `32 цепочки читают ${times(one / thirtyTwo)} быстрее одной, 48 цепочек — как 32 (±1 %)`,
    `Чтений в микросекунду в цикле с несколькими цепочками зависимых чтений. Массив 512 МБ, ${machine()}`,
    line(830, 262, 886, 262, C.red, { width: 6 }),
    text(906, 270, 'прогноз: темп одной цепочки, умноженный на их число', { size: 26 }),
    vbars({
      digits: 0,
      top: 330,
      base: 700,
      valueAtBar: true,
      bars: CHAIN_COUNTS.map((count, i) => ({
        label: `${count} ${plural(count, 'цепочка', 'цепочки', 'цепочек')}`,
        value: rate[i],
        mark: rate[0] * count,
        color: count === 32 ? C.blue : C.bar,
      })),
    }),
    notes(
      790,
      [`Одна цепочка: ${short(one)} нс на чтение. 16 цепочек: ${short(sixteen)} нс.`
        + ` 32 и 48 цепочек: ${short(thirtyTwo)} и ${short(fortyEight)} нс.`],
      [`Обход, где адрес блока берётся из таблицы, а не из прочитанного блока: ${short(independent)} нс на блок.`],
    ),
  );
};

charts['16-what-limits-the-step'] = () => {
  const cacheLongs = 4096;
  const memoryLongs = 67108864;
  const steps = [1, 2, 4, 8];
  // The time of a pass divided by the number of lines of 128 bytes in the array: 16 longs per line
  const perLine = (size, step) => jmh('StrideBench', `stride${step}`, { size }) / (size / 16);
  const cache = steps.map(step => perLine(cacheLongs, step));
  const memory = steps.map(step => perLine(memoryLongs, step));
  const ratio = steps.map((_, i) => memory[i] / cache[i]);
  const close = value => value > 0.8 && value < 1.2;
  expect('16', close(ratio[0]) && close(ratio[1]),
    'на шагах 1 и 2 время на 128 байт на 512 МБ и на 32 КБ различается меньше чем на 20 %', ...ratio);
  expect('16', ratio[2] > 1 && ratio[3] > 1, 'на шагах 4 и 8 время на 128 байт на 512 МБ больше, чем на 32 КБ',
    ...ratio);
  sumClaims();
  const sum = sums();
  // A line of 128 bytes is 16 longs
  const stepOne = [cache[0] / 16, memory[0] / 16];
  const probeOne = [sum.small.one, sum.large.one];
  expect('16', stepOne.every((value, i) => Math.abs(value / probeOne[i] - 1) < 0.1),
    'время на элемент у шага 1 в JMH и у одной суммы в пробе различается меньше чем на 10 %', ...stepOne, ...probeOne);
  const lineClaim = 'на 512 МБ четыре суммы и шаги 4 и 8 различаются по времени на 128 байт меньше чем на 10 %';
  const sumLine = sum.large.four * 16;
  expect('16', [memory[2], memory[3]].every(step => Math.abs(sumLine / step - 1) < 0.1), lineClaim,
    sumLine, memory[2], memory[3]);
  const gbPerSecond = [memory[2], memory[3]].map(ns => 128 / ns);
  return frame(
    `Шаг 1: ${ru(cache[0], 2)} и ${ru(memory[0], 2)} нс на 128 байт, у шагов 4 и 8 на 512 МБ больше`,
    `Время на 128 байт массива, нс. JMH, ${jdk('StrideBench')}, ${machine()}`,
    legend(100, 230, [[C.blue, 'массив 32 КБ'], [C.dark, 'массив 512 МБ']]),
    groupedBars({
      digits: 2,
      top: 330,
      x0: 100,
      x1: 1500,
      width: 130,
      groups: steps.map((step, i) => ({
        label: `шаг ${step}`,
        bars: [{ value: cache[i], color: C.blue }, { value: memory[i], color: C.dark }],
      })),
    }),
    notes(
      800,
      [`Одна сумма, нс на элемент: ${ru(sum.small.pair, 2)} на 64 КБ и ${ru(sum.large.pair, 2)} на 512 МБ.`],
      [`С лишней операцией в цепочке: ${ru(sum.small.xorInside, 2)} и ${ru(sum.large.xorInside, 2)}.`
        + ` С двумя независимыми суммами: ${ru(sum.small.two, 2)} и ${ru(sum.large.two, 2)}.`],
      ['Время шага 1 задаёт цепочка сложений: каждое ждёт результат предыдущего.',
        { weight: 700, fill: C.blue }],
      [`Шаги 4 и 8 на 512 МБ: объём массива, делённый на время прохода, ${gbPerSecond.map(short).join(' и ')} ГБ/с.`],
    ),
  );
};

charts['18-node-constant'] = () => {
  expect('18', lines('node/act1-constant.txt')[0].startsWith('MASK=0,'), 'в замере фича выключена: MASK=0');
  const ms = label => node('act1-constant', label) / 1e6;
  const param = ms('значение из параметра');
  const constant = ms('значение из const');
  const literal = ms('литерал 0 в коде');
  const empty = ms('пустой цикл');
  expect('18', literal > empty * 1.3, 'с нулём в коде проход заметно дольше пустого цикла', literal, empty);
  expect('18', literal > param * 0.6, 'с нулём в коде проход немногим быстрее, чем с параметром', literal, param);
  const field = jmh('TogglesBench', 'beanField', { weight: 0, size: 10000000 });
  const folded = jmh('TogglesBench', 'staticFinal', { weight: 0, size: 10000000 });
  return frame(
    'Node.js: даже с нулём прямо в коде цикл остаётся',
    `1 млн элементов, фича выключена, время одного прохода, мс. ${nodeVersion()}, ${machine()}`,
    hbars({
      digits: 2,
      x0: 480,
      y0: 180,
      step: 100,
      thick: 56,
      rows: [
        { label: ['значение из параметра'], value: param, color: C.dark },
        { label: ['значение из const'], value: constant, color: C.blue },
        { label: ['литерал 0 в коде'], value: literal, color: C.blue },
        { label: ['пустой цикл, для сравнения'], value: empty, color: C.bar },
      ],
    }),
    notes(
      660,
      [`С нулём в коде проход занимает ${short(literal)} мс: ${times(literal / empty)} дольше пустого цикла.`],
      [`В Java тот же приём на массиве в 10 млн убрал цикл целиком: ${time(field)} превратились в ${time(folded)}.`,
        { weight: 700, fill: C.red }],
    ),
  );
};

charts['19-node-shapes'] = () => {
  const ns = kinds => node('act1-shapes', `форм объектов: ${kinds}`);
  const values = [ns(1), ns(4), ns(8)];
  const slower = values[0] < values[1] && values[1] < values[2] && values[2] > values[0] * 1.5;
  expect('19', slower, 'чем больше форм, тем медленнее чтение поля', ...values);
  return frame(
    'Node.js: чем больше разных форм объектов, тем медленнее чтение поля',
    `Чтение arr[i].x, нс на объект. ${nodeVersion()}, ${machine()}`,
    vbars({
      digits: 2,
      x0: 80,
      x1: 860,
      top: 280,
      base: 690,
      share: 0.45,
      bars: [
        { label: '1 форма', value: values[0], color: C.blue },
        { label: '4 формы', value: values[1], color: C.dark },
        { label: '8 форм', value: values[2], color: C.red },
      ],
    }),
    text(980, 330, 'Те же поля, другой порядок:', { size: 26, fill: C.muted }),
    text(980, 390, '{ x: 1, y: 2 }', { size: 30, weight: 700, mono: true }),
    text(980, 440, '{ y: 2, x: 1 }', { size: 30, weight: 700, mono: true }),
    text(980, 500, 'Для V8 это две разные формы.', { size: 26 }),
    notes(
      790,
      [`Восемь форм вместо одной: чтение поля ${times(values[2] / values[0])} медленнее.`],
      ['Создавайте объекты одинаково: те же поля в том же порядке.', { weight: 700, fill: C.blue }],
    ),
  );
};

charts['24-node-shapes-real'] = () => {
  const ns = label => node('act1-shapes-real', label);
  const values = [ns('все поля заданы сразу'), ns('поле добавлено позже'), ns('поле удалено через delete')];
  expect('24', values[2] > values[0] * 1.5, 'delete замедляет чтение соседнего поля', values[2], values[0]);
  return frame(
    `Node.js: delete замедляет чтение соседнего поля ${times(values[2] / values[0])}`,
    `Чтение arr[i].x, нс на объект. ${nodeVersion()}, ${machine()}`,
    vbars({
      digits: 2,
      x0: 80,
      x1: 860,
      top: 280,
      base: 690,
      share: 0.45,
      bars: [
        { label: ['все поля', 'заданы сразу'], value: values[0], color: C.blue },
        { label: ['поле добавлено', 'позже'], value: values[1], color: C.dark },
        { label: ['поле удалено', 'через delete'], value: values[2], color: C.red },
      ],
    }),
    text(980, 300, '{ x, y, z: undefined }', { size: 28, weight: 700, mono: true }),
    text(980, 338, 'одна форма у всех', { size: 24, fill: C.muted }),
    text(980, 420, 'if (cond) o.z = 0', { size: 28, weight: 700, mono: true }),
    text(980, 458, 'у части объектов форма другая', { size: 24, fill: C.muted }),
    text(980, 540, 'delete o.y', { size: 28, weight: 700, mono: true }),
    text(980, 578, 'объект становится «словарём»', { size: 24, fill: C.muted }),
    notes(
      826,
      ['Задавайте все поля при создании, даже пустые.', { weight: 700, fill: C.blue }],
      ['Если поле можно оставить, не удаляйте его через delete: чтение соседнего поля станет медленнее.'],
    ),
  );
};

charts['20-node-branch'] = () => {
  const java = [false, true].map(sorted => branchBench('sumIfLarge', sorted) / 1e6);
  const ms = label => node('act2-branch', label) / 1e6;
  const branch = [ms('случайный, с if'), ms('отсортированный, с if')];
  const branchless = [ms('случайный, без if'), ms('отсортированный, без if')];
  expect('20', branch[0] > branch[1] * 2, 'в Node сортировка ускоряет цикл с условием', ...branch);
  const unaffected = Math.max(...branchless) < Math.min(...branchless) * 1.25;
  expect('20', unaffected, 'в Node без if порядок данных не влияет', ...branchless);
  expect('20', Math.max(...java) < Math.min(...java) * 1.25, 'в Java сортировка цикл не ускоряет', ...java);
  const group = (label, values) => ({ label, bars: orderPair(values) });
  return frame(
    `В Node.js цикл с if на отсортированном массиве быстрее ${times(branch[0] / branch[1])}`,
    `1 млн чисел, мс. ${jdk('BranchBench')}: JMH. ${nodeVersion()}: лучший из 15 прогонов.`
      + ' Сравнивайте соотношение столбцов, а не миллисекунды',
    legend(100, 230, ORDER_LEGEND),
    groupedBars({
      digits: 2,
      top: 300,
      base: 660,
      groups: [group('Java', java), group('Node.js', branch), group('Node.js, условие без if', branchless)],
    }),
    notes(
      790,
      ['Java: C2 выбрал cmov, порядок данных не важен. Node: у цикла с if сортировка ускоряет проход.'],
      ['В Node if можно убрать вручную, и порядок данных перестаёт влиять.', { weight: 700, fill: C.blue }],
    ),
  );
};

charts['21-node-gc'] = () => {
  const defaults = 'Настройки по умолчанию';
  const young = 'Молодое поколение увеличено';
  const ms = (label, section) => node('act2-locality', label, section) / 1e6;
  const group = (label, note, section) => ({
    label,
    note,
    bars: [
      { value: ms('объекты в порядке создания', section), color: C.dark },
      { value: ms('объекты после сортировки', section), color: C.red },
      { value: ms('после сборки мусора', section), color: C.green },
    ],
  });
  const groups = [
    group('по умолчанию', 'молодое поколение маленькое', defaults),
    group('с флагами semi-space-size=512 (min и max)', 'молодое поколение увеличено', young),
  ];
  const [oldBefore, oldAfter] = [groups[0].bars[1].value, groups[0].bars[2].value];
  const [youngBefore, youngAfter] = [groups[1].bars[1].value, groups[1].bars[2].value];
  expect('21', youngAfter < youngBefore / 2, 'молодые объекты сборка раскладывает по порядку', youngBefore, youngAfter);
  const colors = [[C.dark, 'в порядке создания'], [C.red, 'после сортировки'], [C.green, 'после сборки мусора']];
  expect('21', oldAfter > oldBefore / 2, 'по умолчанию сборка скорость не возвращает', oldBefore, oldAfter);
  return frame(
    'Node.js: сборка мусора возвращает скорость, пока объекты молодые',
    `5 млн объектов, время одного прохода, мс. ${nodeVersion()}, ${machine()}`,
    legend(100, 200, colors, { step: 330 }),
    groupedBars({ digits: 1, top: 300, base: 640, width: 120, groups }),
    notes(
      790,
      ['По умолчанию объекты успевают уйти в старое поколение, и сборка их не двигает.'],
      ['Пока объекты молодые, V8 раскладывает их по порядку, как Java.'],
    ),
  );
};

charts['22-node-stride'] = () => {
  const steps = [1, 2, 4, 8, 16, 32, 64, 128];
  const ms = nodeStrides('524288 КБ', steps).map(ns => ns / 1e6);
  const ratio = ms[0] / ms[4];
  expect('22', ratio < 12, 'шаг 16 быстрее шага 1 заметно меньше чем в 16 раз', ratio);
  return frame(
    `Node.js, 512 МБ: шаг 16 лишь ${times(ratio)} быстрее шага 1`,
    `Int32Array, время одного прохода, мс. В int 4 байта: в 64 байтах 16 чисел. ${nodeVersion()}, ${machine()}`,
    forecastLegend(830, 230),
    vbars({
      digits: 1,
      top: 330,
      bars: steps.map((step, i) => ({
        label: `шаг ${step}`,
        value: ms[i],
        mark: ms[0] / step,
        color: step === 16 ? C.blue : C.bar,
      })),
    }),
  );
};

// ---------- Numbers in the slide text ----------

// Lines of slides.md with hand-written numbers.
// The generator does not rewrite them. It checks them against the measurement.
function slideLines() {
  const list = (method, order, size) => jmh('LocalityBench', method, { size, order });
  const big = 10000000;
  const toggle = method => jmh('TogglesBench', method, { weight: 0, size: big });
  const q1 = toggle('beanField') / toggle('staticFinal');
  const q3 = list('sum', 'SORTED', big) / list('sum', 'ALLOCATION', big);
  const q4 = ['SORTED', 'ALLOCATION'].map(order => short(list('sumIfLargeBranchy', order, big) / 1e6));
  const small = [list('sum', 'ALLOCATION', 10000), list('sum', 'SORTED', 10000)];
  const inCache = javaStrides(4096);
  const inMemory = javaStrides(67108864);
  const q5 = times(inCache[0] / inCache[3]);
  const q6 = times(inMemory[0] / inMemory[3]);
  const sixteen = stepSixteen(inMemory[4] / inMemory[3]);
  const share = inMemory[3] / inMemory[0];
  const half = 'на большом массиве одно число из восьми стоит около половины времени';
  const shapes = [1, 4, 8].map(kinds => node('act1-shapes', `форм объектов: ${kinds}`));
  const deleteTip = ['все поля заданы сразу', 'поле удалено через delete']
    .map(label => node('act1-shapes-real', label));
  const serialGc = ['SORTED', 'SORTED_THEN_YOUNG_GC'].map(order => list('sum', order, big) / 1e6);
  const periodRow = probeLookup('extra/cache-probe.txt');
  const periodTitle = 'step of 128 bytes and one read at +64 B every `period` iterations';
  const probe = ['never', 'period 16384', 'period 64'].map(name => periodRow(periodTitle, name).ms);
  // The fifth row uses fresh random values
  const fills = ['random', 'zeros', 'small numbers', 'address-like', 'random again']
    .map(kind => periodRow('content of the array', `${kind}, 128 B`).ms);
  const otherArray = ['extra read at +64 B of the other array', 'no extra read']
    .map(name => periodRow('step of 128 bytes and one read every 64 iterations from another array', name).ms);
  const mixedGain = times(branchBench('sumIfLargeMixed', false) / branchBench('sumIfLargeMixed', true));
  const gcRun = order => jmhIn('extra/GcDefault.json', 'LocalityBench', 'sum', { size: big, order }) / 1e6;
  const g = {
    allocation: short(gcRun('ALLOCATION')),
    sorted: short(gcRun('SORTED')),
    afterGc: short(gcRun('SORTED_THEN_YOUNG_GC')),
  };
  const afterGc = gcRun('SORTED_THEN_YOUNG_GC');
  const layout = [gcLayout('g1'), gcLayout('g1Large')];
  const movedShare = Math.round(100 * layout[0].collected.moved / layout[0].objects);
  const events = traced => ru(traced.trace.events / 1000, 1);
  expect('slides', afterGc < gcRun('SORTED') && afterGc > gcRun('ALLOCATION') * 2,
    'с G1 после сборки обход быстрее, чем после сортировки, но медленнее, чем в порядке добавления',
    gcRun('ALLOCATION'), gcRun('SORTED'), gcRun('SORTED_THEN_YOUNG_GC'));
  const demo = demoRun('live/toggle.txt');
  const lagging = slowWindows(demo.windows)[0];
  const noLoop = median(demo.windows
    .filter(window => window.weight === 0 && window !== lagging)
    .map(window => window.ns));
  const traced = slowWindowTrace();
  const slowEnd = lagging?.end ?? 0;
  expect('slides', slowEnd === 9.5, 'в демо медленное окно заканчивается на отметке 9,5 с', slowEnd);
  const chains = parallelChains();
  const sumRows = [sums().small, sums().large];
  const perLong = loop => sumRows.map(place => ru(place[loop], 2)).join(' и ');
  const stepCost = [4, 8].map(step => jmh('StrideBench', `stride${step}`, { size: 67108864 }) * 4096
    / (jmh('StrideBench', `stride${step}`, { size: 4096 }) * 67108864));
  const lineBytes = Number(cacheLineBytes());
  expect('slides', lineBytes >= 128, 'шаг 16 не пропускает линии, которые читает шаг 8', lineBytes);
  expect('slides', share > 0.35 && share < 0.65, half, share);
  return [
    `## Ответ: ${times(q1)}`,
    `## Ответ: ${times(q3)} медленнее`,
    `## Массив на 32 КБ: ${q5}`,
    `## Массив на 512 МБ: ${q6}`,
    `| \`static final\` быстрее, чем число в поле (вес 0, 10 млн элементов) | ${times(q1)} |`,
    `| Сортировка и обход списка | обход ${times(q3)} медленнее |`,
    `| Предсказуемый \`if\` или порядок в памяти | память сильнее: ${q4[0]} мс после сортировки`
      + ` против ${q4[1]} мс в порядке добавления |`,
    `| Шаг 8 на массиве в кэше | быстрее шага 1 ${q5} |`,
    `| Шаг 8 на большом массиве | быстрее шага 1 ${q6}, а шаг 16 ${sixteen} |`,
    '- **На массиве 512 МБ обход каждого восьмого элемента занял около половины времени полного обхода,** а не'
      + ' восьмую часть',
    `- Без флага то же самое, когда в теле \`if\` больше работы (у нас вместо \`v\` прибавляется результат функции от`
      + ` \`v\`):`
      + ` C2 сам оставляет условный переход, и сортировка ускоряет цикл ${mixedGain}`,
    `| Сортировка массива и цикл с \`if\` | для \`s += v\` сортировка не ускорила цикл, с более тяжёлым телом \`if\``
      + ` быстрее ${mixedGain} |`,
    `- **Node:** чтение поля замедлялось вместе с числом форм объектов: ${shapes.map(short).join(' → ')} нс при`
      + ` одной, четырёх`
      + ' и восьми формах',
    `**Совет.** Если на весь проход хватает одного снимка настройки, прочитайте \`volatile\`-флаг или значение из`
      + ` таблицы`
      + ` до цикла. В Node держите объекты одной формы: когда у половины объектов удалили поле через \`delete\`,`
      + ` обход с чтением соседнего поля занял ${short(deleteTip[1])} нс на объект вместо ${short(deleteTip[0])}.`,
    `- **После молодой сборки время обхода отсортированного списка снизилось:** в Java`
      + ` ${serialGc.map(short).join(' → ')} мс при Serial GC и молодом`
      + ' поколении 2 ГБ',
    `- Если изредка читать ещё и пропущенный соседний блок, проход ускоряется: с ${ru(probe[0], 1)} до`
      + ` ${ru(probe[1], 1)} мс`
      + ` при одном таком чтении на 16 тысяч итераций и до ${ru(probe[2], 1)} мс при чтении раз в 64 итерации`,
    `- На четырёх проверенных заполнениях массива проход с шагом 128 байт занял ${ru(Math.min(...fills), 1)}–`
      + `${ru(Math.max(...fills), 1)} мс. Чтение из другого массива проход не ускорило: ${ru(otherArray[0], 1)} мс`
      + ` против ${ru(otherArray[1], 1)} мс без него`,
    `Условия лабораторные: Serial GC и молодое поколение 2 ГБ. С G1 и молодым поколением по умолчанию (куча 3 ГБ)`
      + ` обход после сборки занял ${g.afterGc} мс при ${g.sorted} мс после сортировки и ${g.allocation} мс в порядке`
      + ` добавления. В пробе такая сборка перенесла ${movedShare} % объектов. Ещё одна сборка прошла раньше, при`
      + ` заполнении списка. С молодым поколением 2 ГБ G1 перенёс все объекты, и обход занял`
      + ` ${short(layout[1].collected.pass)} мс.`,
    `В записанном демо с ${ru(lagging.end - 0.5, 1)} до ${ru(lagging.end, 1)} с один вызов занимал в среднем`
      + ` ${time(lagging.ns)}.`
      + ` Медиана по остальным полусекундным окнам с нулевым весом: ${short(noLoop)} нс на вызов.`,
    '- **Новый код готов сразу:** в прогоне с журналами (`make demo-trace`) новая версия `scoreDynamic` установлена'
      + ` через ${Math.round((traced.fresh - traced.dropped) * 1000)} мс после сброса прежней`,
    `- На ${ru(traced.bound, 2)} с по часам JVM вызов из цикла \`main\` перепривязан к интерпретатору`,
    `- Между двумя уведомлениями цикла \`main\` прошло ${traced.iterations} итерации, в каждой один вызов`
      + ` \`scoreDynamic\`. За это время для \`scoreDynamic\` записано ${traced.trace.between} события`
      + ' интерпретатора, в среднем одно на вызов. Событие значит, что счётчик цикла в интерпретаторе дошёл до'
      + ' порога и сообщил об этом JVM',
    `- В прогоне с журналами между первым и последним событием`
      + ` (${ru(traced.firstEvent, 3)}–${ru(traced.lastEvent, 3)} с`
      + ` по часам JVM) записано ${events(traced)} тыс. таких событий и вдвое больше строк журнала о входе в`
      + ` версию цикла \`scoreDynamic\`, которую C2 собрал на ${ru(traced.trace.entered[0].at, 1)} с, до первого`
      + ' переключения.'
      + ` До привязки за прогон таких событий ${traced.trace.eventsBefore}`,
    'В каждом прочитанном элементе лежит индекс следующего, поэтому цепочка ждёт каждое чтение.'
      + ` Одна цепочка: одно чтение за ${short(chains[0])} нс. 16 цепочек в одном цикле, у каждой свой индекс:`
      + ` итерация, где каждая делает по чтению, занимает ${short(chains[3] * 16)} нс, а не`
      + ` 16 × ${short(chains[0])} нс. В среднем одно чтение каждые ${short(chains[3])} нс.`,
    `- **Время шага 1 задаёт цепочка сложений, где каждое ждёт результат предыдущего:** одна сумма стоит`
      + ` ${perLong('pair')} нс на элемент на 64 КБ и на 512 МБ, с лишней операцией в цепочке`
      + ` ${perLong('xorInside')}, с двумя независимыми суммами ${perLong('two')}`,
    `- **На шагах 4 и 8 время на 128 байт массива на 512 МБ больше, чем на 32 КБ:** в ${ru(stepCost[0], 1)} и`
      + ` ${ru(stepCost[1], 1)} раза`,
    `Линия на схеме такого размера, как показывает \`sysctl hw.cachelinesize\` на этом ноутбуке: ${lineBytes} байт.`
      + ` В XNU, ядре macOS, это размер линии кэша L2. На каждые 128 байт массива шаг 8 берёт два \`long\`,`
      + ` шаг 16 — один: он ${sixteen}.`,
    `- На 10 тыс. объектов сортировка замедлила обход ${times(small[1] / small[0])}`
      + ` (${short(small[0] / 1e3)} и ${short(small[1] / 1e3)} мкс), на 10 млн ${times(q3)}`,
  ];
}

// Results from the output of a probe in results: group title -> name of the loop -> time of a pass in milliseconds
// and the time of a block or of a read in nanoseconds
function probeGroups(path) {
  const groups = new Map();
  let group = null;
  for (const row of lines(path)) {
    const match = row.match(/^ {2}(.+?)\s+(\d+(?:[.,]\d+)?) ms\s+(\d+(?:[.,]\d+)?) ns per (block|read)$/);
    if (match && group) {
      if (group.has(match[1])) throw new Error(`${path}: строка «${match[1]}» повторяется в группе`);
      const [ms, ns] = [match[2], match[3]].map(number => Number(number.replace(',', '.')));
      // The step of the last printed digit of each column
      const [msStep, nsStep] = [match[2], match[3]].map(number => 10 ** -(number.split(/[.,]/)[1]?.length ?? 0));
      group.set(match[1], { ms, ns, unit: match[4], msStep, nsStep });
    } else if (/ ns per (block|read)$/.test(row)) {
      throw new Error(`${path}: строка «${row.trim()}» не разобрана`);
    } else if (row.trim() && !row.startsWith(' ') && !/^(Array of|Best of) /.test(row)) {
      if (groups.has(row)) throw new Error(`${path}: группа «${row}» повторяется`);
      group = new Map();
      groups.set(row, group);
    }
  }
  return groups;
}

// The lookup of one result of a probe by the title of the group and the name of the loop. A missing row throws.
function probeLookup(path) {
  const groups = probeGroups(path);
  return (title, name) => {
    const value = groups.get(title)?.get(name);
    if (value === undefined) throw new Error(`${path}: нет строки «${name}» в группе «${title}»`);
    return value;
  };
}

// Claims of RESEARCH.md about the step of 16 that rest on the output of StrideProbe
function probeClaims() {
  const result = probeLookup('extra/stride-probe.txt');
  const time = (title, name) => result(title, name).ms;
  const nearlyEqual = (a, b) => a < b * 1.1 && b < a * 1.1;

  const bytes = name => time('step in bytes, one read per step', name);
  const fast = ['72 B', '80 B', '96 B', '112 B', '120 B'].map(bytes);
  const slow = ['128 B', '136 B', '160 B'].map(bytes);
  const base = bytes('64 B');
  const same = fast.every(ms => ms < base * 1.15 && ms > base / 1.15);
  expect('probe', same, 'шаги 64–120 байт одинаково быстрые', base, ...fast);
  expect('probe', slow.every(ms => ms > bytes('64 B') * 1.3), 'шаги 128–160 байт заметно медленнее', ...slow);
  expect('probe', bytes('192 B') < Math.min(...slow), 'шаг 192 байта снова быстрее', bytes('192 B'));

  const coded = name => time('the same step as a literal and as a variable', name);
  const literal = [coded('64 B literal'), coded('128 B literal')];
  const claim = 'с шагом-литералом шаг 128 байт тоже медленнее шага 64 байта';
  expect('probe', literal[1] > literal[0] * 1.2, claim, ...literal);

  const block = name => time('step of 128 bytes, which longs of the block are read', name);
  const both = block('128 B, both halves');
  const oneHalf = block('128 B literal');
  expect('probe', both < oneHalf * 0.9, 'обе половины блока читаются быстрее одной', both, oneHalf);
  const second = block('128 B, second half only');
  expect('probe', nearlyEqual(second, literal[1]), 'вторая половина блока стоит как первая', second, literal[1]);

  const streams = name => time('one stream and two independent streams', name);
  const [wide, wideTwo] = [streams('128 B'), streams('128 B, two streams')];
  expect('probe', wideTwo < wide * 0.9, 'два потока ускоряют шаг 128 байт', wideTwo, wide);
  const [narrow, narrowTwo] = [streams('64 B'), streams('64 B, two streams')];
  expect('probe', nearlyEqual(narrowTwo, narrow), 'два потока не меняют шаг 64 байта', narrowTwo, narrow);

  const direction = name => time('forward and backward', name);
  const [forward, backward] = [direction('128 B'), direction('128 B, backward')];
  expect('probe', nearlyEqual(forward, backward), 'обход назад не меняет шаг 128 байт', forward, backward);

  const extra = name => time('step of 128 bytes and one extra read every 64 iterations', name);
  const alone = extra('128 B, no extra read');
  const odd = ['64 B', '-64 B', '192 B', '320 B', '8256 B'].map(offset => extra(`128 B, extra read at ${offset}`));
  const even = ['32 B', '128 B', '256 B', '8192 B'].map(offset => extra(`128 B, extra read at ${offset}`));
  const slower = 'цикл с условным чтением без лишнего чтения медленнее простого цикла с шагом 128 байт';
  expect('probe', alone > bytes('128 B') * 1.3, slower, alone, bytes('128 B'));
  // The first four offsets of the odd blocks reach the full speed. The fifth one reaches only part of it.
  const twice = 'чтение чётного блока оставляет шаг 128 байт вдвое медленнее быстрого режима';
  expect('probe', even.every(ms => ms > Math.max(...odd.slice(0, 4)) * 1.8), twice, ...even, ...odd);
  const evenClaim = 'чтение того же или чётного блока даёт шаг 128 байт на 10–20 % быстрее цикла без чтения';
  expect('probe', even.every(ms => ms > alone * 0.8 && ms < alone * 0.9), evenClaim, alone, ...even);
  const oddClaim = 'одно чтение нечётного 64-байтного блока раз в 64 итерации ускоряет шаг 128 байт';
  expect('probe', odd.every(ms => ms < alone * 0.7), oddClaim, alone, ...odd);

  const chase = bytes => result('dependent reads, every read waits for the previous one', `step ${bytes} B`).ns;
  const dense = [chase(64), chase(120)];
  const sparse = [chase(128), chase(136), chase(192)];
  expect('probe', dense[1] < dense[0] * 2, 'зависимое чтение при шаге 120 байт стоит как при шаге 64 байта', ...dense);
  const costly = 'при шагах от 128 байт зависимое чтение более чем вчетверо дороже';
  expect('probe', sparse.every(ns => ns > dense[0] * 4), costly, ...sparse);

  const size = (megabytes, name) => time(`array of ${megabytes} MB`, name);
  const small = [size(8, '128 B'), size(8, '64 B')];
  expect('probe', small[0] < small[1] * 0.6, 'на массиве 8 МБ шаг 128 байт вдвое быстрее шага 64 байта', ...small);
  const edge = [size(16, '128 B'), size(16, '64 B')];
  expect('probe', edge[0] < edge[1], 'на массиве 16 МБ шаг 128 байт быстрее шага 64 байта', ...edge);
  for (const megabytes of [32, 64, 128, 256]) {
    const large = [size(megabytes, '128 B'), size(megabytes, '64 B')];
    const text = `на массиве ${megabytes} МБ шаг 128 байт медленнее шага 64 байта в 1,4–1,8 раза`;
    expect('probe', large[0] > large[1] * 1.4 && large[0] < large[1] * 1.8, text, ...large);
  }
}

// Claims of RESEARCH.md about the step of 16 that rest on the output of CacheProbe
function cacheClaims() {
  const result = probeLookup('extra/cache-probe.txt');
  const time = (title, name) => result(title, name).ms;
  const nearlyEqual = (a, b) => a < b * 1.1 && b < a * 1.1;

  const latencyTitle = 'dependent reads over a random cycle of 128-byte blocks, by the size of the array';
  const latency = size => result(latencyTitle, size).ns;
  const first = ['16 KB', '32 KB', '64 KB', '128 KB'].map(latency);
  expect('probe', first.every(ns => ns < 2.5), 'на массивах до 128 КБ зависимое чтение стоит меньше 2,5 нс', ...first);
  const second = ['256 KB', '512 KB', '1 MB', '2 MB', '4 MB', '8 MB'].map(latency);
  const secondClaim = 'на массивах от 256 КБ до 8 МБ зависимое чтение стоит от 4 до 9 нс';
  expect('probe', second.every(ns => ns > 4 && ns < 9), secondClaim, ...second);
  const memory = ['128 MB', '512 MB'].map(latency);
  const memoryClaim = 'на массивах от 128 МБ зависимое чтение стоит от 90 до 115 нс';
  expect('probe', memory.every(ns => ns > 90 && ns < 115), memoryClaim, ...memory);
  const edge = [latency('8 MB'), latency('16 MB'), latency('24 MB'), latency('32 MB')];
  expect('probe', edge[1] > edge[0] && edge[1] < edge[0] * 2.5,
    'на 16 МБ зависимое чтение дороже, чем на 8 МБ, меньше чем в 2,5 раза', edge[0], edge[1]);
  expect('probe', edge[2] > edge[0] * 3 && edge[3] > edge[1] * 3,
    'на 24 и 32 МБ зависимое чтение дороже, чем на 8 и 16 МБ, больше чем втрое', ...edge);

  const lineTitle = 'random cycle over 4 MB, what follows the first read of a block';
  const lineRows = ['one read per block', 'then a read at +64 B', 'then a read at +32 B']
    .map(name => result(lineTitle, name));
  expect('probe', lineRows.every(row => row.unit === 'read'), 'в группе второго чтения время дано на чтение',
    ...lineRows.map(row => row.unit));
  // A pass makes 30 million reads in whole cycles of 32768 blocks, one or two reads per block
  const totalReads = reads => reads * Math.floor(30e6 / reads);
  const [alone, far, near] = lineRows.map((row, i) => perRead(row, totalReads(i === 0 ? 32768 : 65536),
    ['one read per block', 'then a read at +64 B', 'then a read at +32 B'][i]));
  expect('probe', far > near * 1.5,
    'цепочка со вторым чтением через 64 байта медленнее цепочки со вторым чтением через 32 байта в 1,5 раза и больше',
    near, far);
  expect('probe', Math.abs(far / alone - 1) < 0.1,
    'среднее время на чтение у цепочки со вторым чтением через 64 байта и у цепочки с одним чтением на блок'
      + ' различается меньше чем на 10 %',
    alone, far);

  // An extra read that does not speed the stream up may still slow it down a little
  const notFaster = (ms, reference) => ms > reference * 0.95 && ms < reference * 1.2;
  const periodTitle = 'step of 128 bytes and one read at +64 B every `period` iterations';
  const period = name => time(periodTitle, name);
  const never = period('never');
  const full = [16384, 4096, 64].map(count => period(`period ${count}`));
  const fullClaim = 'чтение раз в 16384 итерации или чаще ускоряет поток';
  expect('probe', full.every(ms => ms < never * 0.85), fullClaim, never, ...full);
  const part = period('period 65536');
  const partClaim = 'при периоде 65536 ускорение частичное';
  expect('probe', part > full[2] * 1.1 && part < never * 0.95, partClaim, full[2], part, never);
  const rare = [262144, 1048576, 4194304].map(count => period(`period ${count}`));
  const rareClaim = 'чтение реже, чем раз в 262144 итерации, не ускоряет';
  expect('probe', rare.every(ms => notFaster(ms, never)), rareClaim, never, ...rare);

  const burstTitle = 'step of 128 bytes and a read at +64 B in the first `burst` iterations of a pass';
  const burst = name => time(burstTitle, name);
  const [noBurst, shortBurst] = [burst('no burst'), burst('burst of 1024 iterations')];
  const burstClaim = 'разовая серия чтений в начале прохода режим не удерживает: проход стоит как без серии';
  expect('probe', nearlyEqual(shortBurst, noBurst), burstClaim, noBurst, shortBurst);
  const everyClaim = 'чтение в каждой итерации ускоряет тот же цикл';
  expect('probe', burst('read in every iteration') < noBurst * 0.85, everyClaim, noBurst,
    burst('read in every iteration'));

  const foreignTitle = 'step of 128 bytes and, every 1024 iterations, reads of random blocks of the same array';
  const foreign = name => time(foreignTitle, name);
  const [slow32, fast32] = [foreign('slow stream, 32 random reads'), foreign('fast stream, 32 random reads')];
  const [slow0, fast0] = [foreign('slow stream, 0 random reads'), foreign('fast stream, 0 random reads')];
  const foreignClaim = 'чтения 32 случайных блоков раз в 1024 итерации не отменяют выигрыш быстрого потока';
  expect('probe', fast0 < slow0 * 0.85 && fast32 < slow32 * 0.8, foreignClaim, slow0, fast0, slow32, fast32);
  const costClaim = 'быстрый поток с 32 случайными чтениями занимает меньше 115 % времени без них';
  expect('probe', fast32 < fast0 * 1.15, costClaim, fast0, fast32);

  const distanceTitle = 'step of 128 bytes and one read every 64 iterations at +distance';
  const distance = bytes => time(distanceTitle, `+${bytes} B`);
  const close = [64, 192, 2112, 4160].map(distance);
  expect('probe', close.every(ms => ms < never * 0.85), 'чтение на расстоянии до 4 КБ ускоряет поток', never, ...close);
  const gap = [16448].map(distance);
  const gapClaim = 'чтение на расстоянии 16 КБ поток не ускоряет';
  expect('probe', gap.every(ms => notFaster(ms, never)), gapClaim, never, ...gap);
  const faraway = [524352, 4194368, 33554496].map(distance);
  const farawayClaim = 'чтение на расстоянии от 512 КБ не ускоряет';
  expect('probe', faraway.every(ms => notFaster(ms, never)), farawayClaim, never, ...faraway);

  const secondTitle = 'step of 128 bytes and a second read in every iteration at +offset';
  const secondAt = bytes => time(secondTitle, `second read at +${bytes} B`);
  const single = time(secondTitle, 'single read');
  const sameBlock = [8, 16, 24, 32, 40].map(secondAt);
  const sameClaim = 'второе чтение в том же 64-байтном блоке замедляет шаг 128 байт';
  expect('probe', sameBlock.every(ms => ms > single * 1.3), sameClaim, single, ...sameBlock);
  const neighbours = [48, 56, 64, 72, 80, 96, 192].map(secondAt);
  const neighbourClaim = 'второе чтение в соседнем блоке ускоряет шаг 128 байт';
  expect('probe', neighbours.every(ms => ms < single * 0.85), neighbourClaim, single, ...neighbours);
  const sameParity = [120, 128, 136, 256].map(secondAt);
  const parityClaim = 'второе чтение в блоке той же чётности замедляет шаг 128 байт';
  expect('probe', sameParity.every(ms => ms > single * 1.3), parityClaim, single, ...sameParity);

  const parityTitle = 'step of 128 bytes and a second read of a block of the same parity in every iteration';
  const parity = blocks => time(parityTitle, `second read at ${blocks} blocks`);
  const slowed = ['-32', '-8', '-4', '-2', '-1', '+1', '+2', '+4', '+8'].map(parity);
  const slowedClaim = 'второе чтение блока той же чётности замедляет шаг 128 байт';
  expect('probe', slowed.every(ms => ms > single * 1.2), slowedClaim, single, ...slowed);
  const decayClaim = 'чем ближе второе чтение к потоку, тем медленнее цикл';
  const behind = ['-1', '-8', '-32'].map(parity);
  const ahead = ['+1', '+4', '+8'].map(parity);
  const decays = values => values[0] > values[1] * 1.03 && values[1] > values[2] * 1.03;
  expect('probe', decays(behind) && decays(ahead), decayClaim, ...behind, ...ahead);

  const workTitle = 'step of 128 bytes and more work in every iteration';
  const work = name => time(workTitle, name);
  const [workSingle, withRead, withTwo, withMath] = ['single read', 'plus a read of an unrelated small array',
    'plus two reads of the unrelated array', 'plus arithmetic'].map(work);
  const readClaim = 'чтение постороннего массива замедляет шаг 128 байт';
  expect('probe', withRead > workSingle * 1.15, readClaim, workSingle, withRead);
  const twoClaim = 'два чтения постороннего массива замедляют цикл сильнее одного';
  expect('probe', withTwo > withRead * 1.2, twoClaim, withRead, withTwo);
  const mathClaim = 'арифметика замедляет шаг 128 байт';
  expect('probe', withMath > workSingle * 1.3, mathClaim, workSingle, withMath);

  const shiftTitle = 'step of 128 bytes that starts at a shifted index, with a second read in every iteration';
  for (const shift of [0, 32, 64, 96]) {
    const shifted = offset => time(shiftTitle, `stream shifted by ${shift} B, second read at ${offset} B`);
    const around = [shifted('+64'), shifted('-64')];
    const wide = shifted('+128');
    const shiftClaim = `при сдвиге потока на ${shift} байт соседний блок ускоряет, а блок той же чётности нет`;
    expect('probe', around.every(ms => ms < wide * 0.6), shiftClaim, wide, ...around);
  }
  const pairAt = shift => ['+64', '-64'].map(offset => {
    return time(shiftTitle, `stream shifted by ${shift} B, second read at ${offset} B`);
  });
  const aroundZero = pairAt(0);
  const unchangedClaim = 'сдвиг потока не меняет время чтения соседнего блока';
  for (const shift of [32, 64, 96]) {
    const moved = pairAt(shift);
    const same = moved.every((ms, index) => nearlyEqual(ms, aroundZero[index]));
    expect('probe', same, unchangedClaim, ...aroundZero, ...moved);
  }

  const otherTitle = 'step of 128 bytes and one read every 64 iterations from another array';
  const other = [time(otherTitle, 'no extra read'), time(otherTitle, 'extra read at +64 B of the other array')];
  expect('probe', notFaster(other[1], other[0]), 'чтение из другого массива поток не ускоряет', ...other);

  const content = (kind, loop) => time('content of the array', `${kind}, ${loop}`);
  const chainTitle = 'dependent chain with a step of 128 bytes and an extra read in the hops';
  const chain = name => result(chainTitle, name).ns;
  const plainChain = chain('plain chain');
  const plainClaim = 'зависимая цепочка с шагом 128 байт стоит от 6 до 12 нс на шаг';
  expect('probe', plainChain > 6 && plainChain < 12, plainClaim, plainChain);
  const triggers = ['+64 B every hop', '-64 B every hop', '+64 B every 64 hops', '+192 B every hop']
    .map(name => chain(`extra read at ${name}`));
  const l1Claim = 'шаг цепочки с чтением соседнего блока стоит меньше 3 нс';
  expect('probe', triggers.every(ns => ns < 3), l1Claim, ...triggers);
  const silent = ['+32 B every hop', '+128 B every hop'].map(name => chain(`extra read at ${name}`));
  const silentClaim = 'чтение в том же блоке или в блоке той же чётности цепочку почти не ускоряет';
  expect('probe', silent.every(ns => ns > plainChain * 0.8), silentClaim, plainChain, ...silent);

  const [step64, step128, neighbour] = ['64 B', '128 B', '128 B and neighbour'].map(loop => content('random', loop));
  const slowClaim = 'на случайных значениях шаг 128 байт медленнее шага 64 байта';
  expect('probe', step128 > step64 * 1.2, slowClaim, step64, step128);
  const fastClaim = 'на случайных значениях соседнее чтение ускоряет шаг 128 байт';
  expect('probe', neighbour < step128 * 0.85, fastClaim, step128, neighbour);
  for (const kind of ['zeros', 'small numbers', 'address-like', 'random again']) {
    const times = ['64 B', '128 B', '128 B and neighbour'].map(loop => [content('random', loop), content(kind, loop)]);
    const same = times.every(([reference, value]) => reference < value * 1.05 && value < reference * 1.05);
    expect('probe', same, `содержимое «${kind}» не меняет время цикла`, ...times.flat());
  }
}

// Claims that rest on the counts of the loads that missed the first level data cache. The file is optional: it needs
// Xcode, so a machine without it has no such file and the claims are skipped.
function missClaims() {
  if (!existsSync('results/extra/l1d-misses.txt')) {
    const quoting = ['slides/slides.md', 'OPEN-QUESTIONS.md', 'RESEARCH.md', 'README.md']
      .filter(file => readFileSync(file, 'utf8').includes('l1d-misses.txt'));
    expect('probe', quoting.length === 0, 'записи промахов L1D нет, а на неё ссылаются документы', quoting.length);
    return;
  }
  const rows = new Map();
  for (const row of lines('extra/l1d-misses.txt').filter(line => line.trim())) {
    const match = row.match(/^ {2}(\S+)\s+(\d+) iterations\s+(\d+) cycles\s+(\d+) load misses$/);
    if (!match) throw new Error(`l1d-misses: непонятная строка «${row}»`);
    if (rows.has(match[1])) throw new Error(`l1d-misses: вариант «${match[1]}» повторяется`);
    const [iterations, cycles, misses] = [match[2], match[3], match[4]].map(Number);
    rows.set(match[1], { cycles: cycles / iterations, misses: misses / iterations });
  }
  const row = name => {
    if (!rows.has(name)) throw new Error(`l1d-misses: нет варианта «${name}»`);
    return rows.get(name);
  };
  const single = row('single');
  const fast = row('neighbour-every-64');
  const same = row('same-block');
  const slowClaim = 'в медленном режиме потока почти каждое чтение считается промахом L1D';
  expect('probe', single.misses > 0.9, slowClaim, single.misses);
  const fastClaim = 'в быстром режиме потока чтения по-прежнему считаются промахами L1D, а циклов на итерацию меньше';
  const sameMisses = fast.misses > single.misses * 0.9 && fast.misses < single.misses * 1.1;
  const fewerCycles = fast.cycles < single.cycles * 0.8;
  expect('probe', sameMisses && fewerCycles, fastClaim, single.misses, fast.misses, single.cycles, fast.cycles);
  const sameClaim = 'второе чтение в том же блоке тоже считается промахом L1D';
  expect('probe', same.misses > single.misses * 1.5, sameClaim, single.misses, same.misses);
}

// ---------- Numbers of the documents ----------

// The passages of a document: a paragraph, an item of a list or a row of a table, each with its lines joined
function passages(path) {
  const found = [];
  let current = null;
  let fenced = false;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (line.startsWith('```')) {
      fenced = !fenced;
      current = null;
    } else if (fenced || !line.trim()) {
      current = null;
    } else if (current && !current.table && !/^(\s*([-*+]|\d+[.)])\s|\||#)/.test(line)) {
      current.lines.push(line.trim());
    } else {
      current = { table: line.startsWith('|'), lines: [line.trim()] };
      found.push(current);
      // A heading stands alone. The next line starts a new passage.
      if (line.startsWith('#')) current = null;
    }
  }
  return found.map(passage => passage.lines.join(' ').replace(/\s+/g, ' '));
}

// The numbers of a passage that quote a measurement.
// A number is one when it has a decimal part, a unit of time or of a share, a count of events or digits grouped
// by thousands. The first number of a range is one when the last number of the range is, and it has the same unit.
// A number in a code span, in a name such as M3 or L1D or in front of a unit of size is not one.
function quotedNumbers(passage) {
  const plain = passage.replace(/`[^`]*`/g, span => ' '.repeat(span.length));
  const found = [...plain.matchAll(/\d+(?:[   ]\d{3})*(?:,\d+)?/g)].map(match => ({
    text: match[0],
    at: match.index,
    end: match.index + match[0].length,
  }));
  const timeUnit = /^\s*(мс|нс|мкс|мин|ч|%)(?![\p{L}])/u;
  const seconds = /^\s*(с)(?![\p{L}])/u;
  // A unit written in words means the same as the short unit
  const words = [[/^\s*миллисекунд\p{L}*/u, 'мс'], [/^\s*микросекунд\p{L}*/u, 'мкс'],
    [/^\s*наносекунд\p{L}*/u, 'нс'], [/^\s*секунд\p{L}*/u, 'с'], [/^\s*минут\p{L}*/u, 'мин'],
    [/^\s*час\p{L}*/u, 'ч']];
  const multiplier = /^\s*(тыс|млн|млрд)(?![\p{L}])/u;
  const countUnit = /^\s*(раз|раза|событ\p{L}*)(?![\p{L}])/u;
  const sizeUnit = /^\s*(байт\p{L}*|Б|КБ|МБ|ГБ)(?![\p{L}])/u;
  for (const number of found) {
    const before = plain.slice(0, number.at);
    const after = plain.slice(number.end);
    const named = /[A-Za-z_^.]$/.test(before) || /^[A-Za-z_]/.test(after);
    const grouped = /\d[   ]\d/.test(number.text);
    const decimal = number.text.includes(',');
    // A decimal number in front of the letter с is seconds. For a whole number it is a preposition.
    const spelled = words.find(([pattern]) => pattern.test(after))?.[1];
    number.unit = (after.match(timeUnit) ?? (decimal ? after.match(seconds) : null))?.[1] ?? spelled ?? '';
    number.negative = /(^|[\s(|–—-])[−-]$/.test(before);
    number.scaled = multiplier.test(after);
    number.measured = !named && !sizeUnit.test(after) && (decimal || grouped || number.unit !== ''
      || countUnit.test(after) || /событий\s+$/.test(before));
  }
  for (let i = found.length - 2; i >= 0; i--) {
    const gap = plain.slice(found[i].end, found[i + 1].at);
    if (/^[–-]$/.test(gap) && found[i + 1].measured) {
      found[i].measured = true;
      found[i].unit ||= found[i + 1].unit;
    }
  }
  return found.filter(number => number.measured).map(number => {
    const value = Number(number.text.replace(/[   ]/g, '').replace(',', '.'));
    return {
      text: (number.negative ? '−' : '') + number.text,
      // A number with a multiplier such as тыс. is not supported, so it never agrees with a value
      value: number.scaled ? NaN : number.negative ? -value : value,
      unit: number.unit,
      digits: number.text.includes(',') ? number.text.split(',')[1].length : 0,
    };
  });
}

// Compares the quoted numbers of the passage that holds the anchor with the values, in the order of the text.
// The value is rounded to the digits that the number has. Ties are rounded up.
// A value made by timed() has a unit. The unit must be the one after the number, unless the text has none.
// A null skips a number that is a threshold and not a measurement.
// An anchor that starts with ^ must be the beginning of the passage.
// The function gives the text of the failure or an empty text.
function quote(path, anchor, ...values) {
  const atStart = anchor.startsWith('^');
  const needle = atStart ? anchor.slice(1) : anchor;
  const found = passages(path).filter(passage => (atStart ? passage.startsWith(needle) : passage.includes(needle)));
  const where = `${path}, абзац с «${needle}»`;
  if (found.length !== 1) return `${where}: ожидался один абзац. Найдено: ${found.length}`;
  const numbers = quotedNumbers(found[0]);
  let expected;
  try {
    expected = (typeof values[0] === 'function' ? values[0]() : values).flat();
  } catch (error) {
    return `${where}: ${error.message}`;
  }
  if (numbers.length !== expected.length) {
    return `${where}: в тексте чисел: ${numbers.length}. В записях: ${expected.length}`;
  }
  const agree = (number, value) => {
    const scale = 10 ** number.digits;
    // The product is cleaned of the noise of the binary fractions before it is rounded
    return value === null || (value !== undefined
      && Math.round(Number((value * scale).toPrecision(12))) === Math.round(number.value * scale));
  };
  const bad = numbers.findIndex((number, i) => !agree(number, expected[i]));
  if (bad !== -1 && Number.isNaN(numbers[bad].value)) {
    return `${where}: число ${bad + 1} «${numbers[bad].text}» с множителем, такая запись не поддерживается`;
  }
  if (bad !== -1) {
    const recorded = expected[bad] === undefined ? 'нет значения'
      : Number.isInteger(+expected[bad]) ? +expected[bad] : Number(expected[bad].toPrecision(5));
    return `${where}: число ${bad + 1} «${numbers[bad].text}», в записи ${recorded}`;
  }
  const wrongUnit = numbers.findIndex(
    (number, i) => number.unit && expected[i]?.unit && number.unit !== expected[i].unit);
  return wrongUnit === -1 ? '' : `${where}: число ${wrongUnit + 1} «${numbers[wrongUnit].text}», единица в записи:`
    + ` ${expected[wrongUnit].unit}`;
}

// Checks that each of the last cells of a table row has one quoted number.
// The function gives the text of the failure or an empty text.
function cellsOf(path, anchor, count) {
  const found = passages(path).filter(passage => passage.startsWith(anchor));
  if (found.length !== 1) return `${path}, строка «${anchor}»: ожидалась одна строка. Найдено: ${found.length}`;
  const cells = found[0].split('|').slice(1, -1).slice(-count);
  const alone = cells.length === count && cells.every(cell => quotedNumbers(cell).length === 1);
  return alone ? '' : `${path}, строка «${anchor}»: в каждой из последних ячеек (${count}) должно быть одно число`;
}

// Checks that a passage of the document has the text and that no digit continues either end of it.
// A digit continues the text when it stands next to it, also behind a decimal comma or a decimal point.
// A minus sign in front of the text changes its number, so it is not allowed either.
// The function gives the text of the failure or an empty text.
function phrase(path, text) {
  const found = passages(path).some(passage => {
    const at = passage.indexOf(text);
    return at !== -1 && !/(\d[,.]?|[−-])$/.test(passage.slice(0, at))
      && !/^[,.]?\d/.test(passage.slice(at + text.length));
  });
  return found ? '' : `${path}: нет текста «${text}»`;
}

// A number with a unit of time attached
const timed = (value, unit) => Object.assign(new Number(value), { unit });

// The rows of a probe by a part of the title of the group and the exact name of the row
function probeRows(path) {
  const groups = probeGroups(path);
  const row = (title, name) => {
    const found = [...groups].filter(([key]) => key.includes(title));
    if (found.length !== 1) throw new Error(`${path}: часть названия группы «${title}» найдена ${found.length} раз`);
    const value = found[0][1].get(name);
    if (value === undefined) throw new Error(`${path}: нет строки «${name}» в группе «${title}»`);
    return value;
  };
  return {
    ms: (title, name) => timed(row(title, name).ms, 'мс'),
    ns: (title, name) => timed(row(title, name).ns, 'нс'),
  };
}

// The numbers that RESEARCH.md, OPEN-QUESTIONS.md and README.md quote from the records, passage by passage.
// Every check is a function, so a missing row of a record fails its own passage and not the whole function.
// The failures of all passages come in one error.
function docNumberClaims() {
  const S = probeRows('extra/stride-probe.txt');
  const C = probeRows('extra/cache-probe.txt');
  const L = probeRows('extra/asm-sums-log.txt');
  // The least and the greatest value, with the unit that all of them have
  const span = (...values) => {
    const unit = values.every(value => value.unit === values[0].unit) ? values[0].unit : undefined;
    return [Math.min(...values), Math.max(...values)].map(value => (unit ? timed(value, unit) : value));
  };
  // The loops of the probe of the stride, by the group of the record
  const step = (name, unit = 'ms') => S[unit]('step in bytes', name);
  const literal = name => S.ms('as a literal', name);
  const halves = name => S.ms('which longs', name);
  const streams = name => S.ms('one stream', name);
  const direction = name => S.ms('forward and backward', name);
  const extra = name => S.ms('one extra read every 64', name);
  const dependent = (name, unit = 'ns') => S[unit]('dependent reads', name);
  const arrayOf = (size, name) => S.ms(`array of ${size} MB`, name);
  // The loops of the probe of the cache
  const bySize = name => C.ns('by the size of the array', name);
  const follows = name => C.ns('what follows', name);
  const period = name => C.ms('every `period`', name);
  const burst = name => C.ms('first `burst`', name);
  const randomBlocks = name => C.ms('random blocks', name);
  const distance = name => C.ms('+distance', name);
  const offset = name => C.ms('at +offset', name);
  const parity = name => C.ms('same parity', name);
  const work = name => C.ms('more work', name);
  const shifted = (shift, at) => C.ms('shifted index', `stream shifted by ${shift} B, second read at ${at} B`);
  const otherArray = name => C.ms('another array', name);
  const content = name => C.ms('content of the array', name);
  const hop = name => C.ns('in the hops', name);
  const independent = () => C.ns('in random order', 'independent reads');
  // The time per long of a loop of the sums, as the record prints it, on the array of the size
  const sumNs = (rows, size, key) => rows.ns('sums of all longs', `${size}, ${SUM_LOOPS[key]}`);
  const sumRow = (rows, key) => [sumNs(rows, '64 KB', key), sumNs(rows, '512 MB', key)];
  // The time per line of 128 bytes of a loop of the sums on the array of 512 MB, from the time of a pass
  const sumLine = key => C.ms('sums of all longs', `512 MB, ${SUM_LOOPS[key]}`) * 1e6 / (67108864 / 16);
  const chains = () => CHAIN_COUNTS.map(count => C.ns('chains of dependent', `${count} chains`));
  // The time of one turn of the loop, from the time of a pass. A pass makes 6 million reads of all the chains together.
  const turn = count => C.ms('chains of dependent', `${count} chains`) * 1e6 / Math.floor(6e6 / count);
  const array = 512 * 1024 * 1024;
  // The time of a pass divided by the number of lines of 128 bytes in the array, 16 longs per line
  const lineNs = (size, step) => jmh('StrideBench', `stride${step}`, { size }) / (size / 16);
  const [cacheLongs, memoryLongs] = [4096, 67108864];
  // The load misses and the cycles per iteration of a loop of the record of the counters
  const counters = name => {
    const row = readFileSync('results/extra/l1d-misses.txt', 'utf8').split('\n')
      .map(line => line.match(/^\s*(\S+)\s+(\d+) iterations\s+(\d+) cycles\s+(\d+) load misses$/))
      .find(match => match?.[1] === name);
    if (!row) throw new Error(`extra/l1d-misses.txt: нет строки «${name}»`);
    return [row[4] / row[2], row[3] / row[2]];
  };
  const hasCounters = existsSync('results/extra/l1d-misses.txt');
  const milli = value => timed(value, 'мс');
  const gcDefault = order => milli(
    jmhIn('extra/GcDefault.json', 'LocalityBench', 'sum', { size: 10000000, order }) / 1e6);
  const [g1, g1Large, serialLarge, serialSmall] = ['g1', 'g1Large', 'serialLarge', 'serialSmall'].map(gcLayout);
  const share = run => 100 * run.collected.moved / run.objects;
  const passes = run => [milli(run.collected.pass), milli(run.sort.pass), milli(run.fill.pass)];
  // The time of a pass before and after the sort, weighted by the share of the moved objects
  const weighted = run => milli((run.collected.moved * run.fill.pass
    + (run.objects - run.collected.moved) * run.sort.pass) / run.objects);
  const slowTrace = slowWindowTrace();
  const { trace } = slowTrace;
  const demo = demoRun('live/toggle.txt');
  const windowOf = (run, end) => run.windows.find(window => window.end === end && window.weight === 0);
  const micro = window => window && timed(window.ns / 1000, 'мкс');
  // A moment of the demo, in seconds
  const second = value => value === undefined ? undefined : timed(value, 'с');
  const heavy = median(demo.windows.filter(window => window.weight === 3).map(window => window.ns));
  const installedC1 = second(trace.timeline.find(row => row.text
    === `main: установлена OSR-версия от C1, компиляция ${slowTrace.holder.match(/(\d+)$/)?.[1]}`)?.at);
  const installedC2 = second(slowTrace.mainInstalls.findLast(time => time < slowTrace.bound));
  const afterBinding = slowTrace.notices.filter(notice => notice.at > slowTrace.bound);
  const reinstalled = second(slowTrace.mainInstalls.find(time => time > slowTrace.bound));
  // The window after the slow one is the one where the average falls
  const fallen = windowOf(demo, 10);
  const slowEnds = slowWindows(demo.windows).map(window => window.end);
  expect('demo', slowEnds.includes(9.5) && fallen !== undefined && !slowEnds.includes(fallen.end),
    'в окне 9,5 с вызов ещё дорогой, а в окне 10,0 с уже нет', ...slowEnds);
  const strides = javaStrides(4096);
  const iterations = slowTrace.iterations;
  const rows = [['одна сумма: `s += a[i]` |', 'pair'], ['одна сумма: `s += a[i] ^ m` |', 'xorOutside'],
    ['одна сумма: `s = (s + a[i]) ^ m` |', 'xorInside'], ['две суммы: ', 'two']];
  const configurations = [['| G1 | по умолчанию |', g1], ['| G1 | 2 ГБ |', g1Large], ['| Serial | 2 ГБ |', serialLarge],
    ['| Serial | 256 МБ |', serialSmall]];

  const checks = [
    () => quote('RESEARCH.md', '^Шаг 8 это 64 байта', () => [step('64 B', 'ns'), step('128 B', 'ns')]),
    () => quote('RESEARCH.md', '^- Дело в шаге в байтах', () => [
      ...span(...['64 B', '72 B', '80 B', '96 B', '112 B', '120 B'].map(name => step(name))),
      ...span(...['128 B', '136 B', '160 B'].map(name => step(name))),
      step('192 B'), step('192 B', 'ns'),
      ...span(...['128 B', '136 B', '160 B'].map(name => step(name, 'ns')))]),
    () => quote('RESEARCH.md', '^- Быстрый режим включает чтение нечётного', () => [extra('128 B, no extra read'),
      ...span(...['64 B', '-64 B', '192 B', '320 B'].map(at => extra(`128 B, extra read at ${at}`))),
      extra('128 B, extra read at 8256 B'),
      ...span(...['128 B', '256 B', '32 B', '8192 B'].map(at => extra(`128 B, extra read at ${at}`))),
      ...span(...['128 B', '256 B', '32 B', '8192 B']
        .map(at => 100 * (1 - extra(`128 B, extra read at ${at}`) / extra('128 B, no extra read')))),
      extra('128 B, no extra read'), step('128 B')]),
    () => quote('RESEARCH.md', '^- Чтение обеих половин блока', () => [
      halves('128 B, both halves'), halves('128 B literal'), halves('128 B, second half only')]),
    () => quote('RESEARCH.md', '^- Цепочка зависимых чтений (каждое', () => [
      dependent('step 64 B'), dependent('step 120 B'), ...span(...['step 128 B', 'step 136 B', 'step 192 B']
        .map(name => dependent(name)))]),
    () => quote('RESEARCH.md', '^- Код меняет величину эффекта', () => [
      literal('128 B literal'), literal('128 B'), ...span(literal('64 B literal'), literal('64 B'))]),
    () => quote('RESEARCH.md', '^- Второй независимый поток чтения', () => [
      streams('128 B'), streams('128 B, two streams'), streams('64 B'), streams('64 B, two streams')]),
    () => quote('RESEARCH.md', '^- Направление обхода не важно', () => [direction('128 B, backward')]),
    () => quote('RESEARCH.md', '^- Эффект зависит от размера массива', () => [
      arrayOf(32, '128 B') / arrayOf(32, '64 B'),
      ...span(...[64, 128, 256].map(size => arrayOf(size, '128 B') / arrayOf(size, '64 B')))]),
    () => quote('RESEARCH.md', '^- Время зависимого чтения растёт ступенями', () => [
      bySize('128 KB'), ...span(...['256 KB', '512 KB', '1 MB', '2 MB', '4 MB', '8 MB'].map(bySize)),
      bySize('16 MB'), bySize('24 MB'), ...span(bySize('128 MB'), bySize('512 MB'))]),
    () => phrase('RESEARCH.md', `\`sysctl hw.cachelinesize\` показывает ${cacheLineBytes()} байт`),
    () => phrase('GLOSSARY.md', `\`sysctl hw.cachelinesize\` показывает ${cacheLineBytes()} байт`),
    // Both measurements of the step 1 take the same time, rounded to hundredths with ties up
    () => {
      const [plain, noSimd] = ['stride1', 'stride1NoSimd'].map(name =>
        Math.round(Number((jmh('StrideBench', name, { size: memoryLongs }) / 1e4).toPrecision(12))));
      return plain === noSimd ? phrase('RESEARCH.md', `${ru(plain / 100, 2)} мс в обоих замерах`)
        : `RESEARCH.md: шаг 1 в двух замерах занимает ${plain / 100} и ${noSimd / 100} мс`;
    },
    () => quote('RESEARCH.md', '^- `sysctl hw.cachelinesize`', () => [
      follows('then a read at +32 B'), follows('then a read at +64 B'), follows('one read per block')]),
    () => quote('RESEARCH.md', '^- Быстрому режиму хватает одного чтения', () => [
      period('period 16384'), period('never'), period('period 64'),
      100 * (period('never') - period('period 16384')) / (period('never') - period('period 64')),
      period('period 65536')]),
    () => quote('RESEARCH.md', '^- С серией из 1024 чтений', () => [
      burst('burst of 1024 iterations'), burst('no burst'), burst('read in every iteration'),
      randomBlocks('fast stream, 32 random reads'), randomBlocks('fast stream, 0 random reads'),
      randomBlocks('slow stream, 32 random reads'), randomBlocks('slow stream, 0 random reads')]),
    () => quote('RESEARCH.md', '^- Чтение раз в 64 итерации на 64, 192', () => [
      distance('+64 B'), distance('+8256 B'), distance('+32832 B'), distance('+65600 B'), distance('+16448 B'),
      ...span(distance('+524352 B'), distance('+4194368 B'), distance('+33554496 B')),
      extra('128 B, extra read at 8256 B'), extra('128 B, no extra read'),
      ...span(...['64 B', '-64 B', '192 B', '320 B'].map(at => extra(`128 B, extra read at ${at}`))),
      period('never'), 100 * (1 - 33554496 / array), 100 * (1 - 4194368 / array)]),
    () => quote('RESEARCH.md', '^- Второе чтение в каждой итерации на 8–40', () => [
      offset('second read at +8 B'), offset('single read'),
      ...span(...['+48 B', '+56 B', '+64 B', '+72 B', '+80 B', '+96 B'].map(at => offset(`second read at ${at}`))),
      offset('second read at +120 B'), offset('second read at +192 B'), offset('second read at +256 B')]),
    () => quote('RESEARCH.md', '^- Сдвиг начала потока на 32, 64 и 96', () => [shifted(32, '+64'),
      ...span(...[32, 64, 96].map(shift => shifted(shift, '+128')))]),
    () => quote('RESEARCH.md', '^- Лишняя работа в итерации цикла', () => [
      work('single read'), work('plus a read of an unrelated small array'),
      work('plus two reads of the unrelated array'), work('plus arithmetic'), offset('second read at +64 B')]),
    () => quote('RESEARCH.md', '^- Второе чтение блока той же чётности', () => [
      ...['-1', '-2', '-4', '-8', '-32', '+1', '+2', '+4', '+8'].map(at => parity(`second read at ${at} blocks`)),
      offset('single read')]),
    () => quote('RESEARCH.md', '^- Чтение нечётного блока другого массива', () => [
      otherArray('extra read at +64 B of the other array'), otherArray('no extra read')]),
    () => quote('RESEARCH.md', '^- На четырёх проверенных заполнениях', () => [content('random, 64 B'),
      ...span(...['random', 'zeros', 'small numbers', 'address-like', 'random again']
        .map(kind => content(`${kind}, 128 B`))),
      ...span(...['random', 'zeros', 'small numbers', 'address-like', 'random again']
        .map(kind => content(`${kind}, 128 B and neighbour`)))]),
    () => quote('RESEARCH.md', '^- Цепочка зависимых чтений с шагом 128 байт', () => [
      hop('plain chain'), hop('extra read at +64 B every hop'), hop('extra read at +64 B every 64 hops'),
      hop('extra read at +192 B every hop'), hop('extra read at +32 B every hop'),
      hop('extra read at +128 B every hop'), bySize('16 MB'), ...span(bySize('128 MB'), bySize('512 MB'))]),
    () => quote('RESEARCH.md', '^- Что описано для процессоров Apple', () => [
      hop('plain chain'), hop('extra read at +64 B every hop'), follows('then a read at +64 B'),
      follows('then a read at +32 B')]),
    ...(hasCounters ? [() => quote('RESEARCH.md', '^- Счётчик промахов L1D', () => [
      ...['single', 'neighbour-every-64', 'same-block', 'neighbour', 'step64'].flatMap(counters)])] : []),
    () => phrase('RESEARCH.md', 'Массив 32 КБ, нс на линию | Массив 512 МБ, нс на линию'),
    () => phrase('RESEARCH.md', '64 КБ, нс на элемент | 512 МБ, нс на элемент'),
    ...rows.map(([label, key]) => () => quote('RESEARCH.md', `^| ${label}`, () => [sumRow(C, key)])
      || cellsOf('RESEARCH.md', `| ${label}`, 2)),
    ...[1, 2, 4, 8].map(step => () => quote('RESEARCH.md', `^| ${step} | `, () => [lineNs(cacheLongs, step),
      lineNs(memoryLongs, step)]) || cellsOf('RESEARCH.md', `| ${step} | `, 2)),
    () => quote('RESEARCH.md', '^Время на элемент меняется вместе с числом операций', () => [null,
      ...['pair', 'xorOutside', 'xorInside', 'two'].map(key => sumNs(L, '64 KB', key)),
      ...['pair', 'xorOutside', 'xorInside', 'two'].map(key => sumNs(L, '512 MB', key)),
      sumRow(C, 'one'), jmh('StrideBench', 'stride1', { size: cacheLongs }) / cacheLongs,
      jmh('StrideBench', 'stride1', { size: memoryLongs }) / memoryLongs,
      jmh('StrideBench', 'stride1', { size: memoryLongs }) / 1e6]),
    () => quote('RESEARCH.md', '^- На 512 МБ четыре и восемь независимых сумм', () => [sumNs(C, '512 MB', 'four'),
      sumNs(C, '512 MB', 'eight'), sumLine('eight'), lineNs(memoryLongs, 4), lineNs(memoryLongs, 8),
      sumNs(C, '64 KB', 'four'), sumNs(C, '64 KB', 'eight')]),
    () => quote('RESEARCH.md', '^- Шаг 2 на 512 МБ стоит', () => [lineNs(memoryLongs, 2), lineNs(cacheLongs, 2)]),
    () => quote('RESEARCH.md', '^- Несколько цепочек зависимых чтений', () => [
      ...chains(), null, turn(1), independent()]),
    () => phrase('RESEARCH.md', `${Math.round(turn(8))} при восьми, ${Math.round(turn(16))} при`
      + ` шестнадцати, ${Math.round(turn(32))} при тридцати двух, ${Math.round(turn(48))} при сорока восьми`),
    () => quote('RESEARCH.md', '^- Четыре или восемь независимых сумм подряд', () => [sumLine('eight'),
      chains()[4]]),
    () => quote('RESEARCH.md', '^Слайд «Финальный поворот: одна сборка мусора»', () => [
      gcDefault('SORTED_THEN_YOUNG_GC'),
      gcDefault('SORTED'), gcDefault('ALLOCATION')]),
    ...configurations.map(([row, run]) => () => quote('RESEARCH.md', `^${row}`, () => [
      run.collected.moved === run.objects ? run.objects : [run.collected.moved, share(run)], passes(run)])),
    () => quote('RESEARCH.md', '^- В записанных конфигурациях принудительная сборка', () => [
      share(g1), share(serialSmall)]),
    () => quote('RESEARCH.md', '^- Сумма времён обхода до сортировки', () => [weighted(g1), milli(g1.collected.pass),
      weighted(serialSmall), milli(serialSmall.collected.pass)]),
    () => quote('RESEARCH.md', '^- С молодым поколением 2 ГБ после сборки Serial', () => [serialLarge.collected.after,
      g1Large.collected.ahead, share({ collected: { moved: g1Large.collected.ahead }, objects: g1Large.pairs }),
      milli(g1Large.collected.pass), milli(serialLarge.collected.pass)]),
    () => quote('OPEN-QUESTIONS.md', '^Цикл с шагом 128 байт идёт быстрее, если изредка', () => [
      ...(hasCounters ? [counters('single')[0]] : []), hop('plain chain'), hop('extra read at +64 B every hop')]),
    () => quote('OPEN-QUESTIONS.md', '^Если цикл с шагом 128 байт читает ещё и место', () => [
      parity('second read at -1 blocks'), work('plus a read of an unrelated small array'),
      parity('second read at -32 blocks')]),
    () => quote('OPEN-QUESTIONS.md', '^Чтение на 16448 байт от потока', () => [
      distance('+16448 B'), distance('+32832 B'),
      distance('+65600 B')]),
    // The forecast of the audience is not a measurement
    () => quote('README.md', 'в вопросе 5 прогноз был', () => [null, strides[0] / strides[3]]),
    () => quote('README.md', '^В записанном демо (`results/live/toggle.txt`)', () => [second(9.5),
      micro(windowOf(demo, 9.5)), second(fallen?.end)]),
    () => quote('README.md', '^3. Для вызовов', () => [second(trace.entered[0].at)]),
    () => quote('README.md', '^4. В основном демо', () => [second(9.5), micro(windowOf(demo, 9.5)),
      micro(windowOf(trace, 9.5)), timed(heavy / 1000, 'мкс')]),
    () => phrase('README.md', `При весе 3 вызов стоит ${short(heavy / 1000)} мкс`),
    () => phrase('README.md', `через ${iterations} итерации после первого`),
    () => quote('README.md', '^Записи ниже показывают', () => [second(9.5), micro(windowOf(trace, 9.5))]),
    () => phrase('README.md', `| Запись | Окно ${ru(9.5, 1)} с, мкс на вызов |`),
    () => quote('README.md', '| Установлена OSR-версия `main` от C1 |', () => [installedC1]),
    () => quote('README.md', '| Код C1 сообщает JVM о цикле `main`', () => [second(slowTrace.notices[0]?.at),
      second(slowTrace.notices[1]?.at)]),
    () => quote('README.md', '| Установлена OSR-версия `main` от C2. Версия от C1', () => [installedC2,
      second(afterBinding[0]?.at)]),
    () => phrase('README.md', '| Время, с | Что записано в журнале |'),
    // The weight is switched at the moment when the versions are made not entrant
    () => quote('README.md', '| Переключение веса.', () => [second(slowTrace.dropped), second(slowTrace.fresh)]),
    () => quote('README.md', 'строк журнала о входе в OSR-версию', () => [second(slowTrace.firstEvent),
      second(slowTrace.lastEvent), trace.events, trace.barrier]),
    () => quote('README.md', '| Установлена новая OSR-версия `main` от C2 |', () => [reinstalled]),
    () => quote('README.md', '| Последнее событие интерпретатора для `scoreDynamic` и второе', () => [
      second(afterBinding[1]?.at)]),
    () => quote('README.md', '^Цикл `main` делает один вызов', () => [trace.between, trace.eventsBefore]),
    () => phrase('README.md', `за ${iterations} итерации, записано ${trace.between} события`),
  ];
  const failures = checks.flatMap(check => {
    try {
      return [check()];
    } catch (error) {
      return [error.message];
    }
  }).filter(Boolean);
  expect('docs', failures.length === 0, `числа документов расходятся с записями:\n  ${failures.join('\n  ')}`,
    failures.length);
}

// Claims of the slides that rest on results/extra: runs that change one setting against the main measurement.
// A failing claim throws.
function extraClaims() {
  probeClaims();
  cacheClaims();
  missClaims();
  const gc = order => jmhIn('extra/GcDefault.json', 'LocalityBench', 'sum', { size: 10000000, order });
  const [inOrder, sorted, collected] = [gc('ALLOCATION'), gc('SORTED'), gc('SORTED_THEN_YOUNG_GC')];
  expect('slides', sorted > inOrder * 2, 'с G1 сортировка тоже замедляет обход списка', sorted, inOrder);
  const part = (sorted - collected) / (sorted - inOrder);
  const claim = 'с G1 и молодым поколением по умолчанию возвращается лишь часть скорости';
  expect('slides', part > 0.1 && part < 0.8, claim, part);
  const slow = path => slowWindows(demoRun(path).windows).length;
  const controlClaim = 'в основном замере демо есть медленное окно после второго переключения';
  expect('slides', slow('live/toggle.txt') > 0, controlClaim);
  for (const variant of ['no-osr', 'single-compiler', 'notify10']) {
    expect('slides', slow(`extra/demo-${variant}.txt`) === 0, `в варианте демо ${variant} медленного окна нет`);
  }
  gcLayoutClaims();
  slowWindowClaims();
  const model = slowCallModel();
  expect('demo', model.measured[0] < model.measured[1] && model.measured[1] < model.measured[2],
    'вызов в окне дорожает с ростом Tier0BackedgeNotifyFreqLog от 10 к 11 и к 12', ...model.measured);
  expect('demo', Math.abs(model.predicted / model.measured[1] - 1) < 0.03,
    'время вызова в окне при Tier0BackedgeNotifyFreqLog=11 отличается от прямой по 2^N через 10 и 12 меньше чем на 3 %',
    model.predicted, ...model.measured);
  // The table of README repeats the three windows and the prediction
  const readmeText = readFileSync('README.md', 'utf8').replace(/\s+/g, ' ');
  const micro = ns => ru(ns / 1000, 1);
  const cells = [
    `| 10 (по умолчанию) | \`results/live/toggle.txt\` | ${micro(model.measured[0])} |`,
    `| 11 | \`results/extra/demo-interp-notify11.txt\` | ${micro(model.measured[1])} |`,
    `| 12 | \`results/extra/demo-interp-notify12.txt\` | ${micro(model.measured[2])} |`,
    `даёт для строки 11 ${micro(model.predicted)} мкс при измеренных ${micro(model.measured[1])}`,
  ];
  expect('demo', cells.every(cell => readmeText.includes(cell)),
    'таблица README про Tier0BackedgeNotifyFreqLog повторяет три окна и прогноз', ...model.measured, model.predicted);
  for (const sortedData of [false, true]) {
    const params = { size: 1000000, sorted: sortedData };
    const without = jmhIn('extra/BranchNoSuperWord.json', 'BranchBench', 'sumIfLarge', params);
    const same = branchBench('sumIfLarge', sortedData);
    expect('slides', without < same * 1.25 && without > same / 1.25, 'без векторизации время то же', without, same);
  }
  docNumberClaims();
}

// ---------- Listings on the slides ----------

// A line of a listing for comparison: without a comment and with one space between words. A jump loses its target,
// the last operand: the slide names the target or has dots, and the file has an offset.
function listingLine(row, assembly) {
  if (!assembly) return row.trim().replace(/\s+/g, ' ');
  const code = row.replace(/^\s*\+0x[0-9a-f]+:/, '').replace(/\s*(\/\/|;).*$/, '').trim().replace(/\s+/g, ' ');
  const mnemonic = code.split(' ')[0];
  if (/^(b|b\.\w+|bl)$/.test(mnemonic)) return mnemonic;
  return /^(cbz|cbnz|tbz|tbnz)$/.test(mnemonic) ? code.replace(/, [^,]+$/, '') : code;
}

// Every listing of the slides that has a comment <!-- listing: path --> before it repeats lines of that file.
// The lines of the slide go in the order of the file. A line of three dots stands for any number of skipped lines.
// Lines of the slide without one between them are adjacent in the file. A label line of a listing has no counterpart.
function listingClaims() {
  const slides = readFileSync('slides/slides.md', 'utf8');
  const blocks = [...slides.matchAll(/<!-- listing: (\S+) -->\n```(\w+)\n([\s\S]*?)\n```/g)];
  const marks = slides.split('<!-- listing: ').length - 1;
  if (blocks.length === 0) throw new Error('На слайдах нет листингов с пометкой listing');
  if (blocks.length !== marks) throw new Error('После пометки listing должен идти блок кода без пустой строки');
  for (const [, path, language, body] of blocks) {
    const assembly = language === 'armasm';
    const shown = body.split('\n')
      .map(row => (row.trim() === '…' ? '…' : listingLine(row, assembly)))
      .filter(row => row && !(assembly && /^\S+:$/.test(row)));
    const source = readFileSync(path, 'utf8').split('\n').map(row => listingLine(row, assembly)).filter(row => row);
    const matches = (from, at) => {
      if (from === shown.length) return true;
      if (shown[from] === '…') return Array.from({ length: source.length - at + 1 }, (_, skip) => skip)
        .some(skip => matches(from + 1, at + skip));
      return at < source.length && shown[from] === source[at] && matches(from + 1, at + 1);
    };
    const found = Array.from({ length: source.length }, (_, start) => start).some(start => matches(0, start));
    if (!found) throw new Error(`Листинг со строкой «${shown[0]}» не повторяет ${path}`);
  }
}

// The instructions of a listing of hsdis: the offset, the mnemonic, the operands and the offset of the jump target
function instructions(name) {
  return readFileSync(`results/extra/asm-${name}.s`, 'utf8').split('\n').flatMap((row, line) => {
    const match = row.match(/^\+0x([0-9a-f]+): (\S+) ?([^;]*?) *(?:;.*)?$/);
    if (!match) return [];
    const target = match[3].match(/#\+0x([0-9a-f]+)$/);
    const at = parseInt(match[1], 16);
    return [{ at, op: match[2], args: match[3], line, target: target ? parseInt(target[1], 16) : null }];
  });
}

// The number of an immediate operand like #0x10, #16 or #-0x8
function immediate(operand) {
  const match = operand.match(/^#(-?)(0x[0-9a-f]+|\d+)$/);
  if (!match) throw new Error(`Не число: ${operand}`);
  return (match[1] ? -1 : 1) * Number(match[2]);
}

// The sums of the main loop of a listing: what stands between the value of a sum at the start of an iteration and
// its value at the end.
//
// The function runs the instructions of one iteration on symbolic values.
// A register holds its value at the start of the iteration, a long loaded from the array, an address in the array,
// the counter moved by a constant or the result of an addition or of a xor.
// A sum is a register whose value at the end is built from its own value at the start.
//
// The main loop is the innermost loop that loads the most longs.
// The function throws when it cannot read the loop.
// That is the case for an instruction that it does not know and for a jump inside the loop.
// It is also the case for a load that is not a long of the array at the counter
// and for a condition of the loop that does not compare the counter.
// That differs from a loop that it reads and that has other sums than expected.
//
// The function does not follow the base register of the array and the registers that the loop does not change
// back to their origin, so a mask is any register that the loop leaves as it is.
function sumLoop(name) {
  const rows = instructions(name);
  const fail = reason => new Error(`asm-${name}.s: цикл не разобран: ${reason}`);
  const jump = /^(b|b\.\w+|cbz|cbnz|tbz|tbnz)$/;
  const load = /^(ldr|ldur|ldp)$/;
  // A load of a pair takes two longs
  // Any load counts, also one that the reader does not know, so a vector loop is not taken for a short tail
  const longs = body => body.reduce((total, row) => total + (row.op === 'ldp' ? 2 : /^ld/.test(row.op) ? 1 : 0), 0);
  // The loop is closed by a conditional jump that reads the flags of the comparison just before it
  const back = rows.filter(row => /^b\.\w+$/.test(row.op) && row.target !== null && row.target < row.at);
  const body = back
    .filter(row => !back.some(other => other !== row && other.at > row.target && other.at < row.at))
    .map(row => rows.filter(inside => inside.at >= row.target && inside.at <= row.at))
    .sort((a, c) => longs(c) - longs(a))[0];
  if (!body) throw fail('нет перехода назад');
  if (body.at(-1).op !== 'b.lt') throw fail(`цикл закрывает переход ${body.at(-1).op}, разбирается только b.lt`);
  if (body[0].at !== body.at(-1).target) throw fail('в листинге нет первой инструкции цикла');
  // An iteration must be a straight line, so the only jump is the one that closes the loop
  if (body.slice(0, -1).some(row => jump.test(row.op))) throw fail('переход внутри цикла');
  // Every instruction of the loop is in the listing and takes 4 bytes
  if (body.some((row, i) => i > 0 && row.at - body[i - 1].at !== 4)) throw fail('в листинге пропущена инструкция');

  // The registers x11 and w11 are one register
  const id = operand => operand.match(/^[xw](\d+)$/)?.[1] ?? null;
  const state = new Map();
  const loaded = [];
  const value = register => state.get(register) ?? { kind: 'start', register };
  for (const row of body.slice(0, -1)) {
    const address = row.args.match(/\[(x\d+)(?:, (#-?(?:0x[0-9a-f]+|\d+)))?\]$/);
    const parts = row.args.replace(/,? ?\[.*$/, '').split(', ').filter(part => part);
    const wide = parts.every(part => /^x\d+$/.test(part));
    if (load.test(row.op)) {
      if (!address || !wide) throw fail(`загрузка ${row.op} ${row.args}`);
      const base = value(id(address[1]));
      const offset = address[2] ? immediate(address[2]) : 0;
      // A load of a pair takes two longs in a row
      parts.forEach((part, i) => {
        const long = { kind: 'load', base, offset: offset + 8 * i };
        loaded.push(long);
        state.set(id(part), long);
      });
    } else if (/^(add|eor)$/.test(row.op) && parts.length === 3 && wide) {
      state.set(id(parts[0]), { kind: row.op, of: [value(id(parts[1])), value(id(parts[2]))] });
    } else if (row.op === 'add' && /^x\d+, x\d+, w\d+, sxtw #3$/.test(row.args)) {
      state.set(id(parts[0]), { kind: 'address', array: value(id(parts[1])), index: value(id(parts[2])) });
    } else if (row.op === 'add' && /^w\d+, w\d+, #(0x[0-9a-f]+|\d+)$/.test(row.args)) {
      state.set(id(parts[0]), { kind: 'step', of: value(id(parts[1])), by: immediate(parts[2]) });
    } else if (row.op === 'mov' && parts.length === 2 && wide) {
      state.set(id(parts[0]), value(id(parts[1])));
    } else if (!/^(cmp|nop)$/.test(row.op)) {
      throw fail(`инструкция ${row.op} ${row.args}`);
    }
  }

  const own = (v, register) => v.kind === 'start' && v.register === register;
  // A register that the loop does not change
  const fixed = v => v.kind === 'start' && !state.has(v.register);
  const counters = [...state].filter(([register, v]) => v.kind === 'step' && own(v.of, register));
  if (counters.length !== 1) throw fail(`счётчиков цикла: ${counters.length}`);
  const [counter, { by: step }] = counters[0];
  // The comparison that the closing jump reads is the last instruction before it that sets the flags.
  // The counter is compared with a register that the loop does not change or with a constant.
  const condition = body.slice(0, -1).findLast(row => /^(cmp|cmn|tst|adds|subs|ands|ccmp)$/.test(row.op));
  const [compared, bound] = condition?.op === 'cmp' ? condition.args.split(', ') : [];
  const boundFixed = bound !== undefined && (/^#/.test(bound) || (id(bound) !== null && !state.has(id(bound))));
  if (id(compared ?? '') !== counter || !boundFixed) throw fail('условие цикла сравнивает не счётчик с границей');
  // The loads must come from one address of the array, the same by its registers
  const addressKey = long => `${long.base.array?.register}:${long.base.index?.register}`;
  if (new Set(loaded.map(addressKey)).size > 1) throw fail('загрузки идут от разных адресов');
  if (loaded.some(long => !(long.base.kind === 'address' && fixed(long.base.array) && own(long.base.index, counter)))) {
    throw fail('загрузка не из массива по счётчику цикла');
  }
  // The operations from the value of the register at the start down to the given value with their other operands
  const chain = (v, register) => {
    if (own(v, register)) return { ops: [], others: [] };
    if (v.kind !== 'add' && v.kind !== 'eor') return null;
    const found = v.of.map(operand => chain(operand, register));
    if (found[0] && found[1]) throw fail('сумма входит в одну операцию дважды');
    const at = found.findIndex(side => side);
    return at < 0 ? null : { ops: [...found[at].ops, v.kind], others: [...found[at].others, v.of[1 - at]] };
  };
  // An operand outside the chain in words.
  // It is a long of the array, a register that the loop does not change or an operation on such operands.
  // Any other value of the loop makes the sum depend on that value.
  const term = (v, longsOf, masks) => {
    if (v.kind === 'load') {
      longsOf.push(v);
      return 'long';
    }
    if (fixed(v)) {
      masks.add(v.register);
      return 'mask';
    }
    if (v.kind !== 'add' && v.kind !== 'eor') return 'other';
    return `${v.kind}(${v.of.map(side => term(side, longsOf, masks)).sort().join(',')})`;
  };
  const sums = [...state].flatMap(([register, v]) => {
    const path = v.kind === 'add' || v.kind === 'eor' ? chain(v, register) : null;
    if (!path) return [];
    const longsOf = [];
    const masks = new Set();
    // Every operation of the chain with its other operand, from the start of the iteration to its end
    const shape = path.ops.map((op, i) => `${op} ${term(path.others[i], longsOf, masks)}`);
    return [{ shape, longs: longsOf, masks: masks.size }];
  });
  const taken = sums.flatMap(sum => sum.longs);
  const offsets = taken.map(long => long.offset).sort((a, c) => a - c);
  // The loop takes every long once when every load ends in a sum, the offsets go in steps of 8 bytes and their number
  // is the step of the counter
  const everyLong = taken.length === loaded.length && new Set(taken).size === loaded.length
    && offsets.length === step && offsets.every((offset, i) => offset === offsets[0] + 8 * i);
  return { step, first: offsets[0], everyLong, sums: sums.map(sum => ({ shape: sum.shape, masks: sum.masks })) };
}

// Claims of RESEARCH.md about the machine code that TurboFan made of the loops of node/act1-constant.js
function v8Claims() {
  const elementLoad = row => row.op === 'ldr' && /^w\d+, \[x\d+, [xw]\d+, (?:lsl|uxtw|sxtw) #2\]$/.test(row.args);
  const multiplication = row => /^(mul|madd|msub|mneg|smull|umull|smaddl|umaddl)$/.test(row.op);
  // The loops of a listing: a conditional jump back and the instructions from its target to it.
  // An unconditional jump back leads to a shared exit, not to the next turn of a loop.
  // A loop has its reads and multiplications and the order of them: L for a read of an element, M for a multiplication
  const loops = name => {
    const rows = instructions(`v8-${name}`);
    const jump = /^(b\.\w+|cbz|cbnz|tbz|tbnz)$/;
    return rows.filter(row => jump.test(row.op) && row.target !== null && row.target < row.at)
      .map(row => rows.filter(inside => inside.at >= row.target && inside.at <= row.at))
      .map(body => ({
        rows,
        body,
        start: body[0].at,
        elements: body.filter(elementLoad).length,
        loads: body.filter(row => /^ld/.test(row.op)),
        multiplications: body.filter(multiplication).length,
        order: body.filter(row => elementLoad(row) || multiplication(row))
          .map(row => (elementLoad(row) ? 'L' : 'M')).join(''),
        length: body.length,
      }));
  };
  // The main loop is the shortest loop that reads elements: the other loops of a listing hold it
  const main = name => loops(name).filter(loop => loop.elements > 0).sort((a, c) => a.length - c.length)[0];
  const [literal, param] = ['literal-zero', 'from-param'].map(main);
  for (const [loop, name] of [[literal, 'literalZero'], [param, 'fromParam']]) {
    expect('v8', loop?.elements > 0 && loop.order === 'LMM'.repeat(loop.elements),
      `в основном цикле ${name} после каждого чтения элемента идут два умножения`, loop?.elements ?? 0,
      loop?.multiplications ?? 0);
  }
  // The origin of the reads of a loop. Every read takes an address that is the sum of two fields of one object plus
  // the index. The index is compared with a length that comes from a third field of that object right before the
  // read. The registers of the sum and of the length stay as they are in the loop. The loop has no loads except
  // the reads of elements and one load of a byte. The function gives a list of results, one for every check.
  const origin = loop => {
    const register = operand => operand?.match(/^[xw](\d+)$/)?.[1] ?? null;
    const operands = row => row.args.split(', ');
    // The instructions that do not write their first operand
    const readsOnly = /^(cmp|cmn|tst|ccmp|ccmn|str|strb|strh|stur|sturb|sturh|stp|b|b\.\w+|cbz|cbnz|tbz|tbnz|ret|nop)$/;
    const writes = (row, name) => {
      if (/^(bl|blr)$/.test(row.op)) return true;
      // A load pair has two targets, and a write-back changes the base register of the address
      const targets = readsOnly.test(row.op) ? [] : operands(row).slice(0, /^ldp/.test(row.op) ? 2 : 1);
      const base = row.args.match(/\[x(\d+)(?:[^\]]*\]!|\],)/)?.[1];
      return targets.some(target => register(target) === name) || base === name;
    };
    const written = name => loop.body.some(row => writes(row, name));
    // The field that a register got from an object before an address: the nearest load into it
    const field = (name, before) => {
      const row = loop.rows.filter(each => each.at < before && /^(ldr|ldur)$/.test(each.op)
        && register(operands(each)[0]) === name).at(-1);
      const match = row?.args.match(/^x\d+, \[x(\d+), #(-?\d+)\]$/);
      return match ? { object: match[1], offset: Number(match[2]) } : null;
    };
    const objects = new Set();
    const results = loop.body.filter(elementLoad).flatMap(read => {
      const [, base, index] = read.args.match(/^w\d+, \[x(\d+), [xw](\d+)/);
      const behind = loop.body.filter(row => row.at < read.at);
      const sum = behind.findLast(row => row.op === 'add' && register(operands(row)[0]) === base);
      const [, first, second] = sum?.args.match(/^x\d+, x(\d+), x(\d+)$/) ?? [];
      const compare = behind.findLast(row => row.op === 'cmp' && register(operands(row)[0]) === index);
      const length = register(compare ? operands(compare)[1] : null);
      const next = compare ? loop.body[loop.body.indexOf(compare) + 1] : null;
      const shift = loop.rows.filter(row => row.at < loop.start && row.op === 'lsr'
        && register(operands(row)[0]) === length).at(-1);
      const fields = [field(first, loop.start), field(second, loop.start),
        shift ? field(register(operands(shift)[1]), shift.at) : null];
      objects.add(fields[0]?.object);
      const fromOneObject = fields.every(Boolean) && new Set(fields.map(each => each.object)).size === 1
        && new Set(fields.map(each => each.offset)).size === 3;
      const stays = first && second && length && ![first, second, length].some(written);
      return [Boolean(sum) && fromOneObject && stays && next?.op === 'b.hs'];
    });
    const others = loop.body.filter(row => /^ld/.test(row.op) && !elementLoad(row));
    const byteBase = others.length === 1 ? others[0].args.match(/\[x(\d+)(?:, #-?\d+)?\]$/)?.[1] : undefined;
    // The byte is read from a register that the loop does not change and that is not the register of the object.
    // The registers are compared by number. A copy of the object register under another number is not followed.
    return [...results, others.length === 1 && others[0].op === 'ldurb' && byteBase !== undefined
      && !written(byteBase) && !objects.has(byteBase)];
  };
  for (const [loop, name] of [[literal, 'literalZero'], [param, 'fromParam']]) {
    const checks = origin(loop);
    expect('v8', checks.length === loop.elements + 1 && checks.every(Boolean),
      `в основном цикле ${name} каждое чтение элемента берёт адрес из двух полей одного объекта и индекса`
        + ', индекс до чтения сравнён с длиной из третьего поля, других чтений кроме одного байта нет',
      checks.filter(Boolean).length, checks.length);
  }
  const emptyLoops = loops('empty-loop');
  expect('v8', emptyLoops.length > 0
      && emptyLoops.every(loop => loop.loads.every(row => row.op === 'ldurb') && loop.multiplications === 0),
    'в листинге пустого цикла есть цикл, и в нём нет загрузок кроме чтения байта и нет умножений',
    emptyLoops.length);
  // RESEARCH.md quotes the counts and the times of the pass
  const doc = readFileSync('RESEARCH.md', 'utf8').replace(/\s+/g, ' ');
  const ms = label => node('act1-constant', label) / 1e6;
  expect('v8', literal.elements === param.elements && literal.multiplications === param.multiplications,
    'в основных циклах literalZero и fromParam одинаковые числа чтений и умножений', literal.elements, param.elements);
  expect('v8', lines('node/act1-constant.txt')[0].includes('массив на 1000000 элементов'),
    'время прохода в записи снято на массиве из миллиона элементов', 0);
  const quoted = [
    `| \`literalZero\`, \`& 0\` в коде | ${literal.elements} | ${literal.multiplications} |`,
    `| \`emptyLoop\`, \`s ^= 0\` | 0 | 0 |`,
    `| \`fromParam\`, маска из параметра | ${param.elements} | ${param.multiplications} |`,
    `литерал 0 в коде ${ru(ms('литерал 0 в коде'), 2)} мс`,
    `маска из параметра ${ru(ms('значение из параметра'), 2)} мс`,
    `пустой цикл \`s ^= 0\` ${ru(ms('пустой цикл'), 2)} мс`,
  ];
  expect('v8', quoted.every(part => doc.includes(part)), 'RESEARCH.md повторяет числа листингов и времена прохода',
    literal.elements, literal.multiplications, param.elements, param.multiplications);
  // The listings and the log come from the version of Node that made the times
  expect('v8', lines('extra/v8-node-version.txt')[0] === lines('node/version.txt')[0],
    'листинги и журнал V8 сняты на той же версии Node, что и замеры времени. Перемерьте: make node-asm', 0);
  // The log of the optimizations: TurboFan optimized every function and did not throw its code away
  const trace = lines('extra/v8-trace-opt.txt');
  for (const name of ['literalZero', 'emptyLoop', 'fromParam']) {
    const optimized = trace.some(row => row.includes(`<JSFunction ${name} `) && row.includes('completed optimizing')
      && row.includes('(target TURBOFAN_JS)'));
    expect('v8', optimized, `в журнале есть завершённая оптимизация TurboFan для ${name}`, trace.length);
  }
  const names = '(literalZero|emptyLoop|fromParam)';
  const eager = new RegExp(`deoptimizing\\s+ADDR\\s+<JSFunction ${names} .*<Code TURBOFAN`);
  const lazy = new RegExp(`marking dependent code .*<Code TURBOFAN.*<SharedFunctionInfo ${names}>.*for deoptimization`);
  const thrown = trace.filter(row => eager.test(row) || lazy.test(row));
  expect('v8', thrown.length === 0, 'в журнале нет деоптимизации кода TurboFan у этих функций', thrown.length);
}

// Claims about the machine code that the slides explain in words
function asmClaims() {
  const jump = /^(b|b\.\w+|cbz|cbnz|tbz|tbnz)$/;
  const backward = row => jump.test(row.op) && row.target !== null && row.target < row.at;
  const folded = instructions('score-static');
  expect('asm', folded.length > 10, 'листинг scoreStatic прочитан', folded.length);
  expect('asm', !folded.some(row => /^(mul|madd)$/.test(row.op)), 'в scoreStatic с весом 0 нет умножений');
  const exit = folded.find(row => row.op === 'ret');
  expect('asm', exit !== undefined, 'в scoreStatic есть ret', folded.length);
  const loops = folded.some(row => row.at < exit.at && backward(row));
  expect('asm', !loops, 'в scoreStatic с весом 0 нет переходов назад до ret');
  const looped = instructions('score');
  expect('asm', looped.some(row => row.op === 'mul') && looped.some(row => row.op === 'b.lt' && backward(row)),
    'в score цикл с умножением остался');
  const guard = instructions('guard');
  const checkAt = guard.findIndex(row => row.op === 'cmp' && row.args === 'w1, #0x2a');
  const branch = guard[checkAt + 1];
  expect('asm', checkAt >= 0 && branch?.op === 'b.eq', 'в ловушке JIT сразу за сравнением с 42 стоит b.eq', checkAt);
  // The jump of the check leads past the return, to a call of the trap blob of the JVM
  const ret = guard.find(row => row.op === 'ret');
  const lines = readFileSync('results/extra/asm-guard.s', 'utf8').split('\n');
  const landingAt = guard.findIndex(row => row.at === branch.target);
  const call = guard.slice(landingAt, landingAt + 4).find(row => row.op === 'bl');
  const trap = landingAt >= 0 && ret.at < branch.target && call !== undefined
    && lines.slice(call.line, call.line + 5).some(row => row.includes('UncommonTrapBlob'));
  expect('asm', trap, 'переход проверки ведёт за ret, в вызов UncommonTrapBlob', branch.target ?? 0);
  const log = readFileSync('results/extra/asm-guard-log.txt', 'utf8');
  const warm = log.indexOf('warm');
  const trapped = log.indexOf('made not entrant: uncommon trap');
  const called = log.indexOf('call with 42');
  expect('asm', warm >= 0 && warm < trapped && trapped < called, 'ловушка сработала на вызове с 42, после прогрева');
  const select = row => row.op === 'csel' && /^x\d+, x\d+, x\d+, lt$/.test(row.args);
  expect('asm', instructions('sum-cmov').some(select), 'по умолчанию C2 выбирает значение через csel');
  expect('asm', instructions('sum-cmov-sorted').some(select), 'на отсортированных данных C2 тоже выбирает csel');
  const kept = instructions('sum-if');
  expect('asm', !kept.some(select), 'при запрете cmov csel с условием нет');
  expect('asm', kept.some(row => row.op === 'b.lt' && row.target === row.at + 8),
    'при запрете cmov стоит переход через одну инструкцию');
  // The same steps of a chain, a given number of times
  const repeated = (count, ...steps) => Array.from({ length: count }, () => steps).flat().join('; ');
  // The loop has exactly the sums with these chains and uses this number of unchanged registers in them
  const built = (loop, masks, ...chains) => loop.sums.length === chains.length
    && loop.sums.every((sum, i) => sum.shape.join('; ') === chains[i] && sum.masks === masks);
  const stride = sumLoop('stride1');
  expect('asm', stride.everyLong && built(stride, 0, repeated(stride.step, 'add long')),
    'в цикле шага 1 одна сумма: между её значениями столько сложений, сколько элементов читает итерация',
    stride.step, ...stride.sums.map(sum => sum.shape.length));
  const [pair, two, xorOutside, xorInside] = ['pair', 'two', 'xor-outside', 'xor-inside']
    .map(loop => sumLoop(`sum-${loop}`));
  const sameReads = [pair, two, xorOutside, xorInside].every(loop => loop.everyLong && loop.step === 8);
  expect('asm', sameReads, 'четыре цикла сумм читают за итерацию 8 элементов подряд и сдвигаются на 8',
    ...[pair, two, xorOutside, xorInside].map(loop => loop.step));
  expect('asm', built(pair, 0, repeated(8, 'add long')),
    'в цикле с одной суммой между значениями суммы 8 сложений, каждое прибавляет элемент массива');
  expect('asm', built(xorOutside, 1, repeated(8, 'add eor(long,mask)')),
    'в цикле с xor вне суммы между значениями суммы 8 сложений, каждое прибавляет xor элемента с маской');
  expect('asm', built(xorInside, 1, repeated(8, 'add long', 'eor mask')),
    'в цикле с xor внутри суммы за каждым из 8 сложений элемента стоит xor суммы с маской');
  expect('asm', built(two, 0, repeated(4, 'add long'), repeated(4, 'add long')),
    'в цикле с двумя суммами две независимые суммы, у каждой 4 сложения элемента');
  // A forward jump of the heavy loop skips the code with the multiplication
  const mixed = instructions('sum-mixed');
  const skips = mixed.some(row => row.op === 'b.lt' && row.target > row.at
    && mixed.some(inside => inside.at > row.at && inside.at < row.target && inside.op === 'mul'));
  expect('asm', skips, 'в цикле с тяжёлым телом if переход пропускает код с умножением');
}

// ---------- Build ----------

// Text of slides.md without HTML comments. A comment turns into the same number of empty lines.
function slidesWithoutComments() {
  return readFileSync('slides/slides.md', 'utf8').replace(/<!--[\s\S]*?-->/g, comment => comment.replace(/[^\n]/g, ''));
}

// The fence that a line of slides.md starts or ends a code block with, or null.
// A fence is three or more backticks or tildes, indented by up to three spaces.
function fenceOf(row) {
  return row.match(/^ {0,3}(`{3,}|~{3,})/)?.[1] ?? null;
}

// The state is the opening fence of the code block that is open, or null.
// The function takes the state before a line and returns the state after it.
// A fence closes a block when it has the same character and is at least as long as the opening one.
function afterFence(open, row) {
  const fence = fenceOf(row);
  if (fence === null) return open;
  if (open === null) return fence;
  return fence[0] === open[0] && fence.length >= open.length ? null : open;
}

// Lines of slides.md that a viewer sees: outside comments and code blocks
function visibleLines() {
  let open = null;
  return slidesWithoutComments().split('\n').filter(row => {
    const before = open;
    open = afterFence(open, row);
    return before === null && open === null;
  });
}

// Slide number and title for every picture that slides.md embeds, by the path written in the Markdown.
// Slides are separated by a line of three dashes. The front matter does not count as a slide.
function slideIndex() {
  const text = slidesWithoutComments().split('\n');
  const index = new Map();
  let number = 1;
  let title = '';
  let open = null;
  let i = text[0] === '---' ? text.indexOf('---', 1) + 1 : 0;
  for (; i < text.length; i++) {
    const row = text[i];
    const before = open;
    open = afterFence(open, row);
    if (before !== null || open !== null) continue;
    if (row === '---') {
      number++;
      title = '';
      continue;
    }
    const heading = row.match(/^#{1,2} (.+)/);
    if (heading) title = heading[1];
    for (const picture of row.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) index.set(picture[1], { number, title });
  }
  return index;
}

// The slide that shows a chart, for the progress line. Empty when slides.md is not readable.
function slideNote(name) {
  try {
    const where = slideIndex().get(`charts/${name}.svg`);
    return where ? `  → слайд ${where.number} «${where.title}»` : '  → нет на слайдах';
  } catch {
    return '';
  }
}

const wanted = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
let failed = 0;
for (const [name, build] of Object.entries(charts)) {
  if (wanted.length && !wanted.some(prefix => name.startsWith(prefix))) continue;
  try {
    drawnBottom = 0;
    writeFileSync(`${OUT}/${name}.svg`, build());
    console.log(`готово   ${name}.svg${slideNote(name)}`);
  } catch (error) {
    failed++;
    console.error(`ОШИБКА   ${name}: ${error.message}`);
  }
}
if (!wanted.length) {
  try {
    for (const [path, where] of slideIndex()) {
      if (existsSync(`slides/${path}`)) continue;
      failed++;
      console.error(`ОШИБКА   слайд ${where.number} «${where.title}» ссылается на несуществующий файл: slides/${path}`);
    }
    const slides = new Set(visibleLines());
    for (const expected of slideLines().filter(candidate => !slides.has(candidate))) {
      failed++;
      console.error(`ОШИБКА   в slides/slides.md нет строки с числами из замера: ${expected}`);
    }
  } catch (error) {
    failed++;
    console.error(`ОШИБКА   сверка текста слайдов: ${error.message}`);
  }
  try {
    extraClaims();
  } catch (error) {
    failed++;
    console.error(`ОШИБКА   дополнительные замеры: ${error.message}`);
  }
  try {
    asmClaims();
    v8Claims();
    listingClaims();
  } catch (error) {
    failed++;
    console.error(`ОШИБКА   машинный код и листинги на слайдах: ${error.message}`);
  }
}
process.exit(failed ? 1 : 0);
