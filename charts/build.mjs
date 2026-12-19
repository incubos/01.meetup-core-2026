// Builds the charts in slides/charts/ from the measurements in results/.
// Run it from the project root as node charts/build.mjs.
//
// The captions of the charts depend on the numbers.
// When a measurement stops confirming what a chart says, the generator fails: the chart has to be rewritten,
// not just redrawn.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { posix } from 'node:path';

const RESULTS = 'results';
const OUT = 'slides/charts';
const W = 1600;
// The golden section of the width: horizontal bars with short labels start here,
// so the labels take 0.382 of the chart and the bars with their numbers take the rest
const GOLDEN_X = Math.round(W * 0.382);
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
  yellowBg: '#ffe9a8',
};

// ---------- Measurement results ----------

const NS_PER_UNIT = { 'ns/op': 1, 'us/op': 1e3, 'ms/op': 1e6, 's/op': 1e9 };
const jmhFiles = new Map();

// Returns the make command that writes the input file for result()
function targetOf(path) {
  if (path.startsWith('extra/howto-')) return 'make record-howto';
  if (path.startsWith('extra/v8-branch-')) return 'make record-node-branch-asm';
  if (path === 'extra/v8-toplevel.txt') return 'make record-node-toplevel';
  if (path.startsWith('extra/v8-')) return 'make record-node-asm';
  if (path.startsWith('extra/asm-')) return 'make record-asm';
  return 'make measure';
}

// Text of a results file. A missing file and an empty one mean the same: there are no results.
function result(path) {
  let content = '';
  try {
    content = readFileSync(`${RESULTS}/${path}`, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (!content.trim()) throw new Error(`Нет результатов в ${RESULTS}/${path}: сначала нужен замер, ${targetOf(path)}`);
  return content;
}

// Whether the last argument about a switch of the JVM turns it on
const switchedOn = (args, name) => args.findLast(arg => arg.endsWith(name)) === `-XX:+${name}`;

const lastFlag = (args, prefix) => args.findLast(arg => arg.startsWith(prefix));

// Whether the runs of sumIfLargeBranchy forbid cmov and the other runs leave ConditionalMoveLimit at its default
const cmovForbidden = run => lastFlag(run.args, '-XX:ConditionalMoveLimit=')
  === (run.name === 'sumIfLargeBranchy' ? '-XX:ConditionalMoveLimit=0' : undefined);

// The settings of the runs that the captions and the texts name, by record: each claim and whether a run holds it
const RECORD_FLAGS = {
  'jmh/LocalityBench.json': [
    ['замеры LocalityBench идут с Serial GC и молодым поколением 2 ГБ', run => switchedOn(run.args, 'UseSerialGC')
      && !switchedOn(run.args, 'UseG1GC') && lastFlag(run.args, '-Xmn') === '-Xmn2g'],
    ['в LocalityBench cmov запрещён ровно в замерах sumIfLargeBranchy', cmovForbidden],
  ],
  'jmh/BranchBench.json': [['в BranchBench cmov запрещён ровно в замерах sumIfLargeBranchy', cmovForbidden]],
  'jmh/StrideBench.json': [
    ['векторизацию запрещают ровно замеры NoSimd в StrideBench', run => run.name.endsWith('NoSimd')
      === (run.args.findLast(arg => arg.endsWith('UseSuperWord')) === '-XX:-UseSuperWord')],
    // The slides compare stride1 with and without the flag, and StrideVectorized has it
    ['основной замер StrideBench идёт без AutoVectorizationOverrideProfitability',
      run => lastFlag(run.args, '-XX:AutoVectorizationOverrideProfitability=') === undefined],
  ],
  'extra/GcDefault.json': [['замер GcDefault идёт с G1 и молодым поколением по умолчанию',
    run => switchedOn(run.args, 'UseG1GC') && !switchedOn(run.args, 'UseSerialGC')
      && !run.args.some(arg => /^-Xmn|^-XX:(NewSize|MaxNewSize|NewRatio)/.test(arg))]],
  'extra/StrideVectorized.json': [['замер StrideVectorized идёт с AutoVectorizationOverrideProfitability=2',
    run => lastFlag(run.args, '-XX:AutoVectorizationOverrideProfitability=')
      === '-XX:AutoVectorizationOverrideProfitability=2']],
};

// Returns the JMH rows of the file after checking the flags that RECORD_FLAGS lists for it
function jmhRows(path) {
  const rows = recordedRows(path);
  const runs = rows.map(row => ({ name: row.benchmark.split('.').pop(), args: row.jvmArgs }));
  for (const [claim, holds] of RECORD_FLAGS[path] ?? []) {
    const wrong = runs.filter(run => !holds(run));
    expect('flags', runs.length > 0 && wrong.length === 0, claim, ...new Set(wrong.map(run => run.args.join(' '))));
  }
  return rows;
}

// The slides put times of different records side by side, so all the records must come from one version of the JVM.
// The function takes the rows with no check of their flags, so it reports a version mismatch even when a flag is wrong.
function jvmClaims() {
  const records = new Map();
  for (const path of jmhRecords()) {
    for (const version of new Set(recordedRows(path).map(row => row.vmVersion))) {
      records.set(version, [...records.get(version) ?? [], path]);
    }
  }
  if (records.size < 2) return;
  const found = [...records].map(([version, paths]) => `${version}: ${paths.join(', ')}`);
  throw new Error(`Записи JMH сняты разными версиями JVM, нужна одна. ${found.join('. ')}`);
}

// Every JMH record of results/, as a path from there
const jmhRecords = () => ['jmh', 'extra'].flatMap(dir => readdirSync(`${RESULTS}/${dir}`)
  .filter(file => file.endsWith('.json'))
  .map(file => `${dir}/${file}`));

// Returns the rows of a JMH result file with no check of the flags. The file is read once.
function recordedRows(path) {
  if (!jmhFiles.has(path)) {
    const text = result(path);
    try {
      jmhFiles.set(path, JSON.parse(text));
    } catch (error) {
      throw new Error(`${RESULTS}/${path} не разбирается как JSON: ${error.message}`);
    }
  }
  return jmhFiles.get(path);
}

// The largest acceptable measurement error as a share of the result.
// The error is the half of the confidence interval that JMH computes.
const NOISE_LIMIT = 0.15;

// For a result of about a nanosecond the relative error says nothing: jitter of a fraction of a clock cycle
// is already tens of percent. A cycle of a 4 GHz core is 0.25 ns, so below a nanosecond the absolute error decides.
const ABSOLUTE_NOISE_NS = 0.15;

// The thresholds of claims, as shares.
// The time per element differs by less than this share in three comparisons:
// the loops with one sum on the two sizes of the array, the loops with one and with two elements per iteration
// and the loops with and without an XOR outside the sum.
const SUM_SHARE = 0.1;
// Sorting counts as no gain for a loop while it shortens the time of the loop by at most this share, and as no loss
// for the pass over the long[] while it lengthens it by less than this share
const SORTED_GAIN = 0.02;
// The times of the default loop of BranchBench on random and on sorted data differ by less than this share
const ORDER_SPREAD = 0.25;
// The command make probe-overlap measures the passes with these steps
const OVERLAP_STEPS = [1, 2, 4, 8];
// The best times of 32 and of 48 chains differ by less than this share
const CHAINS_LEVEL = 0.02;
// The weighted sum of the times of the GC probe differs from the measured time of the pass after the collection by
// less than this share of the time of a pass after the sort
const ESTIMATE_SHARE = 0.03;
// The timed runs of one variant of a Node script make a series.
// Of the series in results/node/ the generator checks those whose best time it uses.
// It refuses a series whose median exceeds the best time by more than this percentage,
// because such a best time says little about a usual run.
const SERIES_SPREAD_PERCENT = 15;
// The loops of Node.js without a condition differ between the orders of the data by less than this percentage
const NODE_SPREAD_PERCENT = 25;
// The time in the slow window differs from the line through two other records by less than this share
const DEMO_FIT = 0.05;
const WEIGHT_3_MIN_SLOWDOWN_PERCENT = 10;
// For each weight in make measure-weights, product names the instruction that completes the multiplication.
// The main loop must contain two shifted adds, two lsl/sub pairs or two madd instructions.
const WEIGHTS = [
  { weight: 3, product: 'add' }, { weight: 5, product: 'add' }, { weight: 7, product: 'sub' },
  { weight: 9, product: 'add' }, { weight: 11, product: 'madd' }, { weight: 13, product: 'madd' },
];
const SHIFT_WEIGHTS = WEIGHTS.filter(each => each.product !== 'madd').map(each => each.weight);
const MADD_WEIGHTS = WEIGHTS.filter(each => each.product === 'madd').map(each => each.weight);
// For weights in MADD_WEIGHTS, the call times of staticFinal and beanField must differ by less than this percentage
const MADD_MAX_DELTA_PERCENT = 2;

// Time of one benchmark call in nanoseconds from the given result file. A noisy measurement never reaches a chart.
function jmhIn(path, bench, method, params = {}) {
  const name = `${bench}.${method} ${JSON.stringify(params)}`;
  const rows = jmhRows(path).filter(
    row => row.benchmark.endsWith(`.${bench}.${method}`)
      && Object.entries(params).every(([param, value]) => row.params?.[param] === String(value)),
  );
  // The lookup names every parameter of the records it finds: otherwise a claim takes the value of a parameter that it
  // never chose, such as another size of the array. A new parameter with several values gives several records, and
  // the error names it.
  const unnamed = [...new Set(rows.flatMap(row => Object.keys(row.params ?? {})))]
    .filter(param => !Object.hasOwn(params, param));
  if (unnamed.length > 0) throw new Error(`${name}: поиск не задаёт параметры записи: ${unnamed.join(', ')}`);
  if (rows.length !== 1) throw new Error(`${name}: найдено результатов: ${rows.length}, нужен один`);
  // The time of one call needs the mode avgt and one call per batch: with a batch of several calls JMH gives the time
  // of the whole batch
  const { mode, measurementBatchSize: batch } = rows[0];
  if (mode !== 'avgt' || batch !== 1) {
    throw new Error(`${name}: время одного вызова даёт режим avgt с пакетом из одного вызова, а запись снята в режиме`
      + ` ${mode}, вызовов в пакете: ${batch}`);
  }
  const { score, scoreError, scoreUnit } = rows[0].primaryMetric;
  const nsPerUnit = NS_PER_UNIT[scoreUnit];
  if (!nsPerUnit) throw new Error(`${name}: неизвестная единица ${scoreUnit}`);
  if (!(scoreError * nsPerUnit <= Math.max(score * nsPerUnit * NOISE_LIMIT, ABSOLUTE_NOISE_NS))) {
    const again = path.startsWith('extra/') ? 'make measure-extra' : `make measure-jmh BENCHES=${bench}`;
    throw new Error(`${name}: шумный замер, погрешность ${precise(100 * scoreError / score)} %, а допустимы`
      + ` ${precise(100 * NOISE_LIMIT)} % или ${precise(ABSOLUTE_NOISE_NS)} нс. Перемерьте: ${again}`);
  }
  return score * nsPerUnit;
}

// Time of one call in nanoseconds from the main measurement of the benchmark
function jmh(bench, method, params = {}) {
  return jmhIn(`jmh/${bench}.json`, bench, method, params);
}

// JDK version that a JMH record was measured on, for example "OpenJDK 25"
function jdkIn(path) {
  return `OpenJDK ${jmhRows(path)[0].jdkVersion.split('.')[0]}`;
}

// JDK version of the main measurement of the benchmark
function jdk(bench) {
  return jdkIn(`jmh/${bench}.json`);
}

function lines(path) {
  return result(path).split('\n');
}

const NS_PER_WORD = { 'нс': 1, 'мкс': 1e3, 'мс': 1e6 };

// The best time in nanoseconds from the output line of a Node script that starts with a label.
// The median of the series follows the best time on the line.
// With a section given, only the lines from the one that starts with the section name to the next empty line count.
// The label must be found exactly once.
function node(script, label, section) {
  const all = lines(`node/${script}.txt`);
  let rows = all;
  if (section !== undefined) {
    const start = all.findIndex(line => line.startsWith(section));
    if (start < 0) throw new Error(`В записи results/node/${script}.txt нет раздела «${section}»`);
    const end = all.findIndex((line, index) => index > start && !line.trim());
    rows = all.slice(start, end < 0 ? all.length : end);
  }

  const found = rows.flatMap(row => {
    const text = row.trim();
    const match = text.startsWith(label)
      ? text.slice(label.length).match(/^\s+([\d.]+)\s+(нс|мкс|мс)\s+медиана ([\d.]+)$/)
      : null;
    return match ? [{ best: Number(match[1]), unit: match[2], median: Number(match[3]) }] : [];
  });
  const series = `«${label}»${section === undefined ? '' : ` раздела «${section}»`}`;
  if (found.length !== 1) {
    throw new Error(`В записи results/node/${script}.txt строк ${series} с лучшим временем и медианой:`
      + ` ${found.length}, нужна одна`);
  }

  const [{ best, unit, median }] = found;
  expectSteadySeries(script, series, best, median, unit);
  return best * NS_PER_WORD[unit];
}

// Pass time for the given steps from the stride.js output, in nanoseconds, in the order of the steps.
// stride.js prints the best times on the line that starts with the prefix
// and the medians on the line that starts with «медианы, » and the prefix.
// Each of the two lines must hold every step exactly once.
function nodeStrides(prefix, steps) {
  const rows = lines('node/stride.txt');
  const lineOf = start => {
    const line = rows.find(candidate => candidate.startsWith(start));
    if (!line) throw new Error(`Нет строки «${start}» в stride.txt`);
    return line;
  };
  const timeOf = (start, step) => {
    const line = lineOf(start);
    const values = [...line.matchAll(/шаг (\d+): ([\d.]+)/g)]
      .filter(found => Number(found[1]) === step).map(found => Number(found[2]));
    if (values.length !== 1) {
      throw new Error(`В строке «${start}» значений «шаг ${step}»: ${values.length}, нужно одно`);
    }
    if (!Number.isFinite(values[0])) {
      throw new Error(`В строке «${start}» значение «шаг ${step}» не число: ${line}`);
    }
    return values[0];
  };

  const unit = lineOf(prefix).match(/, (мкс|мс):/)?.[1];
  if (!unit) throw new Error(`В строке «${prefix}» файла stride.txt нет единицы мкс или мс`);

  return steps.map(step => {
    const best = timeOf(prefix, step);
    expectSteadySeries('stride', `«${prefix}, шаг ${step}»`, best, timeOf(`медианы, ${prefix}`, step), unit);
    return best * NS_PER_WORD[unit];
  });
}

// Throws when the median of a series lies above the bound that SERIES_SPREAD_PERCENT sets for its best time.
// A record holds a time with at most four decimals, so the function compares whole ten-thousandths of the unit
// and stays exact at the bound.
function expectSteadySeries(script, series, best, median, unit) {
  const [low, middle] = [best, median].map(time => Math.round(time * 1e4));
  if (middle * 100 > low * (100 + SERIES_SPREAD_PERCENT)) {
    throw new Error(`Замер node/${script}.js нужно повторить (make measure-node NODE_SCRIPTS=${script}):`
      + ` в серии ${series} медиана ${median} ${unit} превышает лучшее время ${best} ${unit} более чем на ${
        SERIES_SPREAD_PERCENT} %`);
  }
}

// A recorded run of ToggleSteadyMain, in a Native Image or on HotSpot:
// the two weights and the time of one call in nanoseconds by array size.
// The time has one decimal digit. Digit grouping depends on the locale, so only digits are taken.
function steadyMain(name) {
  const rows = lines(`extra/${name}.txt`);
  const weights = rows.map(row => row.match(/static final=(\d+), параметр=(\d+)/)).find(Boolean);
  if (!weights) throw new Error(`Нет строки с весами в extra/${name}.txt. Перемерьте: make measure-extra`);
  const bySize = new Map();
  for (const row of rows) {
    const match = row.match(/^size=\s*(.+?)\s+static final:\s*(.+?) нс\/вызов\s+параметр:\s*(.+?) нс\/вызов/);
    if (match) {
      const [staticFinal, parameter] = match.slice(2).map(value => tenths(value, `extra/${name}.txt`));
      bySize.set(Number(match[1].replace(/\D/g, '')), { staticFinal, parameter });
    }
  }
  const big = bySize.get(10000000);
  if (!big) throw new Error(`Нет строки для массива на 10 млн в extra/${name}.txt. Перемерьте: make measure-extra`);
  return { staticWeight: Number(weights[1]), parameterWeight: Number(weights[2]), big, bySize };
}

// CPU model and Node version are read only when a chart needs them
const machine = () => lines('machine.txt')[0];

// Cache line size reported by the OS, in bytes
function cacheLineBytes() {
  const value = lines('machine.txt')[1];
  if (!/^\d+$/.test(value ?? '')) throw new Error(`В results/machine.txt нет размера линии кэша: «${value}»`);
  return value;
}
const nodeVersion = () => `Node ${lines('node/version.txt')[0].replace(/^v/, '').split('.')[0]}`;

// Fails the build when an experiment and the main measurement were recorded with different versions of Node.js
function expectMeasuredNode(chart, recorded, claim) {
  const measured = `Node ${lines('node/version.txt')[0]}`;
  expect(chart, recorded === measured, claim, `в записи опыта ${recorded}`, `в основном замере ${measured}`);
}

// The size of a cache in bytes as sysctl reported it, by the name of the level such as perflevel0.l1d
function cacheSize(name) {
  const size = Number(
    lines('extra/cache-sizes.txt').join('\n').match(new RegExp(`^hw\\.${name}cachesize: (\\d+)$`, 'm'))?.[1]);
  if (!(size > 0)) throw new Error(`В results/extra/cache-sizes.txt нет размера кэша ${name}`);
  return size;
}

// ---------- Numbers and words ----------

const ru = (value, digits) => (lastDigits(value, digits) / 10 ** digits).toFixed(digits).replace('.', ',');

// Two decimal digits while the value rounds to less than 1, one while it rounds to less than 10
// and a whole number from there up: 0,47  5,4  61  287
function short(value) {
  if (value >= 9.95) return String(Math.round(value));
  return ru(value, value >= 0.995 ? 1 : 2);
}

// Time with the unit in which the number falls between 0.1 and 100. Milliseconds stay milliseconds above 100.
// A result below a nanosecond keeps one decimal digit.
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

// Keeps 15 significant digits of a quotient of two decimal times.
// A double stores such times approximately, so 4.42 / 0.68 gives 6.499999999999999 and would round to 6 instead of 7.
const settled = quotient => Number(quotient.toPrecision(15));

// A ratio in Russian words: "в 13 раз", "в 2,1 раза", "в 10 миллионов раз". Millions keep one significant digit.
function times(quotient) {
  const ratio = settled(quotient);
  // The thresholds are the points where the rounded number reaches the next unit: 999.5 thousands round to a million
  if (ratio >= 999500) {
    // Rounding to thousands first can change the result in millions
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

// A value in a message of the generator: a whole number as it is, another number rounded to six significant digits
function precise(value) {
  if (typeof value !== 'number' || Number.isInteger(value)) return String(value);
  return String(Number(value.toPrecision(6))).replace('.', ',');
}

// Fails the build when the measurement does not confirm a claim on a chart
function expect(chart, holds, claim, ...values) {
  const shown = values.map(precise);
  const attached = shown.length > 0 ? `. Значения: ${shown.join(', ')}` : '';
  if (!holds) throw new Error(`${chart}: замер не подтверждает «${claim}»${attached}`);
}

// ---------- SVG ----------

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The highest and the lowest point of the texts, rectangles and lines that the helpers draw.
// The function frame makes the viewBox from them.
let drawnTop = Infinity;
let drawnBottom = 0;

function text(x, y, content, { size = 26, weight = 400, fill = C.ink, anchor = 'start', mono = false } = {}) {
  drawnTop = Math.min(drawnTop, y - size);
  drawnBottom = Math.max(drawnBottom, y);
  const family = mono ? ` font-family="${MONO}"` : '';
  const look = `font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${family}`;
  return `<text x="${x}" y="${y}" ${look}>${esc(content)}</text>`;
}

function rect(x, y, width, height, fill, { radius = 0, stroke, thick = 2 } = {}) {
  drawnTop = Math.min(drawnTop, y);
  drawnBottom = Math.max(drawnBottom, y + height);
  const border = stroke ? ` stroke="${stroke}" stroke-width="${thick}"` : '';
  const size = `width="${width}" height="${Math.max(height, 0)}"`;
  return `<rect x="${x}" y="${y}" ${size} rx="${radius}" fill="${fill}"${border}/>`;
}

function line(x1, y1, x2, y2, stroke, { width = 2, dash } = {}) {
  drawnTop = Math.min(drawnTop, y1, y2);
  drawnBottom = Math.max(drawnBottom, y1, y2);
  const dashes = dash ? ` stroke-dasharray="${dash}"` : '';
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${width}"${dashes}`
    + ' stroke-linecap="round"/>';
}

// Marks the parts of a chart that belong to its step n. The parts without a mark are in every picture of the chart.
// For a chart with marks the generator also writes name.1.svg, name.2.svg and so on.
// name.1.svg has no marked parts, and every next file adds the parts of the next step.
// name.svg always has all the parts. The markup of the slide decides at which click each picture appears.
function step(n, ...parts) {
  return n === undefined ? parts : [`<!--step ${n}-->`, ...parts, '<!--/step-->'];
}

const STEP = /<!--step (\d+)-->\n([\s\S]*?)<!--\/step-->\n/g;

// The pictures of a chart click by click. The last one is the whole chart.
function stages(svg) {
  const numbers = [...new Set([...svg.matchAll(STEP)].map(block => Number(block[1])))].sort((a, b) => a - b);
  if (numbers.some((number, index) => number !== index + 1)) {
    throw new Error(`Шаги показа должны идти подряд с первого, а на графике шаги ${numbers.join(', ')}`);
  }
  return [...Array(numbers.length + 1).keys()]
    .map(shown => svg.replace(STEP, (_, number, parts) => (Number(number) <= shown ? parts : '')));
}

// Assembles a chart from the drawn parts. The slide title says what the chart shows, so a chart has no title.
// The source line under the chart says where the numbers come from.
function frame(source, ...body) {
  // The limit counts characters, and tools/slides-fit.sh checks that the drawn text stays inside the chart
  if (source.length > 84) throw new Error(`Подпись под графиком длиннее 84 знаков: ${source}`);
  const top = Math.max(0, Math.floor(drawnTop) - 16);
  const footer = Math.ceil(drawnBottom) + (source ? 64 : 0);
  const height = footer + 16 - top;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}" viewBox="0 ${top} ${W} ${height}"`
      + ` font-family="${FONT}">`,
    `<rect x="0" y="${top}" width="${W}" height="${height}" fill="#fff"/>`,
    ...body.flat(Infinity),
    source ? `<text x="50" y="${footer}" font-size="32" fill="${C.muted}">${esc(source)}</text>` : '',
    '</svg>',
    '',
  ].join('\n');
}

// Colour keys: a colour mark and a label, left to right.
// An item may name the step of the show at which its colour first appears: the legend grows with the chart.
function legend(x, y, items, { step: pitch }) {
  return items.map(([color, label, shown], i) => step(
    shown,
    rect(x + i * pitch, y - 22, 34, 22, color),
    text(x + i * pitch + 48, y, label, { size: 32 }),
  ));
}

// Forecast key: a red bar and a label
function forecastLegend(x, y) {
  return [
    line(x, y - 10, x + 60, y - 10, C.red, { width: 7 }),
    text(x + 80, y, 'ожидание: вдвое меньше чисел — вдвое быстрее', { size: 32 }),
  ];
}

// Vertical bars with a number above each one. A bar label is a string or a list of lines.
// The mark field draws the red forecast bar.
// At askStep the chart shows the label and a question mark. At step it shows the bar.
function vbars({ bars, digits, unit, x0 = 80, x1 = 1560, top = 230, base, share = 0.6, valueAtBar = false, scale }) {
  // With a shared scale equal values get equal heights in two groups of bars
  const max = scale ?? Math.max(...bars.flatMap(bar => [bar.value, bar.mark ?? 0]));
  const slot = (x1 - x0) / bars.length;
  const width = slot * share;
  const height = value => (base - top) * value / max;
  // The number stands above the bar and the mark. With valueAtBar it stays at the bar when the mark is far above it.
  const valueTop = (barTop, markY) => (valueAtBar && barTop - markY > 60 ? barTop : Math.min(barTop, markY));
  return [
    line(x0 - 4, base, x1 + 4, base, C.grid),
    bars.map((bar, i) => {
      const center = x0 + slot * (i + 0.5);
      const barTop = base - height(bar.value);
      const markY = bar.mark === undefined ? barTop : base - height(bar.mark);
      const reach = width * 0.62;
      const label = [bar.label].flat()
        .map((part, n) => text(center, base + 46 + n * 42, part, { size: 34, anchor: 'middle' }));
      const asked = bar.askStep !== undefined;
      return [
        asked ? step(
          bar.askStep,
          text(center, base - 24, '?', { size: 64, weight: 700, anchor: 'middle', fill: C.muted }),
          label,
        ) : [],
        step(
          bar.step,
          // Cover the question mark from the preceding step before drawing the bar
          asked ? rect(center - 32, base - 82, 64, 80, '#fff') : [],
          rect(center - width / 2, barTop, width, height(bar.value), bar.color ?? C.bar),
          bar.mark === undefined ? [] : line(center - reach, markY, center + reach, markY, C.red, { width: 7 }),
          text(center, valueTop(barTop, markY) - 18, measured(bar.value, digits, unit),
            { size: 42, weight: 700, anchor: 'middle' }),
          asked ? [] : label,
        ),
      ];
    }),
  ];
}

// A label that says what the values of a chart measure
const unitLabel = (x, y, unit, anchor = 'start') => text(x, y, unit, { size: 36, weight: 700, anchor, fill: C.muted });

// Groups of vertical bars with a label under every group
function groupedBars({ groups, digits, unit, base, top, width = 150 }) {
  const [x0, x1] = [60, 1560];
  const max = Math.max(...groups.flatMap(group => group.bars.map(bar => bar.value)));
  const slot = (x1 - x0) / groups.length;
  const height = value => (base - top) * value / max;
  return [
    line(x0 - 4, base, x1 + 4, base, C.grid),
    groups.map((group, g) => {
      const center = x0 + slot * (g + 0.5);
      const left = center - (group.bars.length * (width + 10) - 10) / 2;
      return step(
        group.step,
        group.bars.map((bar, i) => {
          const x = left + i * (width + 10);
          const barTop = base - height(bar.value);
          const look = { size: 40, weight: 700, anchor: 'middle', fill: bar.color };
          return step(
            group.step === undefined ? bar.step : undefined,
            rect(x, barTop, width, height(bar.value), bar.color),
            text(x + width / 2, barTop - 16, measured(bar.value, digits, unit), look),
          );
        }),
        text(center, base + 48, group.label, { size: 36, weight: 700, anchor: 'middle' }),
        group.gain
          ? text(center, top - 90, group.gain.text, { size: 40, weight: 700, anchor: 'middle', fill: group.gain.fill })
          : [],
      );
    }),
  ];
}

// Horizontal bars: a label on the left, a number to the right of the bar.
// A row may have a note after its number: every note starts at the x coordinate that the chart passes as notes.
function hbars({ rows, digits, unit, x0, x1 = 1380, step: pitch, thick, notes }) {
  const y0 = 180;
  const max = Math.max(...rows.map(row => row.value));
  return rows.map((row, i) => {
    const y = y0 + i * pitch;
    const width = (x1 - x0) * row.value / max;
    return step(
      row.step,
      text(x0 - 24, y + thick / 2 + 12, row.label, { size: 36, anchor: 'end' }),
      rect(x0, y, width, thick, row.color),
      text(x0 + width + 20, y + thick / 2 + 16, measured(row.value, digits, unit), { size: 46, weight: 700 }),
      row.note ? text(notes, y + thick / 2 + 12, row.note, { size: 32, fill: C.muted }) : [],
    );
  });
}

const measured = (value, digits, unit) => (unit ? `${ru(value, digits)} ${unit}` : ru(value, digits));

// A table of three columns: what, explanation, time.
// Green rows mark calls that do not walk the array, and red rows mark calls that walk it.
// With ask, the chart shows a yellow row with a question mark until the answer appears.
// The question appears at askStep or in the first picture if askStep is absent.
function table({ head, rows, x2 = 690, pitch = 128, gap = 16 }) {
  const y0 = 200;
  return [
    text(60, y0 - 30, head[0], { size: 30, fill: C.muted }),
    text(x2, y0 - 30, head[1], { size: 30, fill: C.muted }),
    text(1540, y0 - 30, head[2], { size: 30, fill: C.muted, anchor: 'end' }),
    line(50, y0 - 10, 1550, y0 - 10, C.grid, { width: 3 }),
    rows.map((row, i) => {
      const y = y0 + i * pitch + 6;
      const middle = y + (pitch - gap) / 2 + 12;
      return [
        // The question stays in the pictures of the later steps, so the row of the answer is opaque and covers it
        row.ask ? step(
          row.askStep,
          rect(50, y, 1500, pitch - gap, C.yellowBg, { radius: 14 }),
          text(76, middle, row.what, { size: 34, weight: 700, mono: true }),
          text(1524, middle + 4, '?', { size: 46, weight: 700, anchor: 'end' }),
        ) : [],
        step(
          row.step,
          rect(50, y, 1500, pitch - gap, row.gone ? C.greenBg : C.redBg, { radius: 14 }),
          text(76, middle, row.what, { size: 34, weight: 700, mono: true }),
          text(x2, middle, row.why, { size: 34 }),
          text(1524, middle + 4, time(row.ns), {
            size: 46,
            weight: 700,
            anchor: 'end',
            fill: row.gone ? C.green : C.red,
          }),
        ),
      ];
    }),
  ];
}

// Lines of explanatory text under a chart
function notes(y, ...items) {
  return items.map(([content, options], i) => text(50, y + i * 50, content, { size: 34, ...options }));
}

// An arrow from (x1, y1) to (x2, y2) with a triangular head at the end
function arrow(x1, y1, x2, y2, color, width = 4) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const size = 18;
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

// Values of the Long objects in the order they were allocated.
// The values are above 127, so Long.valueOf gives every one of them its own object.
const LONG_VALUES = [1057, 1012, 1093, 1034, 1071, 1008, 1066, 1025];

// Index of the object that every reference of the sorted list points to
const SORTED_TARGETS = LONG_VALUES.map((_, i) => i).toSorted((a, b) => LONG_VALUES[a] - LONG_VALUES[b]);

// Heading, a row of references above a row of Long objects, arrows between them and a message under the panel.
// Without captions the panel does not name the two rows. Reference i points to the object targets[i].
function memoryPanel({ x, top, heading, values, targets, color, message, captions = true }) {
  const pitch = 86;
  const refTop = top + (captions ? 92 : 50);
  const objectTop = refTop + 100;
  const center = index => x + index * pitch + 38;
  const middle = x + (values.length * pitch - 10) / 2;
  const reference = (index, fill, frame) => rect(x + index * pitch, refTop, 76, 62, fill, frame);
  const object = (index, fill, frame) => rect(x + index * pitch, objectTop, 76, 80, fill, { radius: 10, ...frame });
  const link = (index, target, stroke, width) =>
    arrow(center(index), refTop + 31, center(target), objectTop - 4, stroke, width);

  return [
    text(middle, top + 22, heading, { size: 42, weight: 700, anchor: 'middle' }),
    captions ? text(x, top + 70, 'массив ссылок в ArrayList', { size: 32, fill: C.muted }) : [],
    values.map((_, index) => [
      reference(index, '#fff', { stroke: C.ink }),
      `<circle cx="${center(index)}" cy="${refTop + 31}" r="7" fill="${C.ink}"/>`,
    ]),
    values.map((value, index) => [
      object(index, C.blueBg, { stroke: C.blue }),
      text(center(index), objectTop + 51, value, { size: 30, weight: 700, anchor: 'middle' }),
    ]),
    targets.map((target, index) => link(index, target, color, 5)),
    // The first object of LONG_VALUES keeps its dark frame in every panel,
    // and the reference to it is drawn over the others
    targets.map((target, index) => (values[target] === LONG_VALUES[0] ? [
      reference(index, 'none', { stroke: C.ink, thick: 6 }),
      object(target, 'none', { stroke: C.ink, thick: 6 }),
      link(index, target, C.ink, 9),
    ] : [])),
    captions ? text(x, objectTop + 124, 'объекты Long в куче, адреса растут вправо', { size: 32, fill: C.muted }) : [],
    text(middle, objectTop + (captions ? 176 : 132), message, { size: 38, weight: 700, anchor: 'middle', fill: color }),
  ];
}

// Two panels of the young collection: references sorted but objects scattered, then objects laid out in array order
function youngGcDiagram(top) {
  const sorted = [...LONG_VALUES].sort((a, b) => a - b);
  return [
    memoryPanel({
      x: 30,
      top,
      heading: 'После сортировки',
      values: LONG_VALUES,
      targets: SORTED_TARGETS,
      color: C.red,
      message: 'Ссылки ведут вразнобой',
      captions: false,
    }),
    // The label of the collection and the new layout appear together in the second picture
    step(
      1,
      rect(738, top + 90, 124, 76, C.ink, { radius: 12 }),
      text(800, top + 142, 'GC', { size: 42, weight: 700, anchor: 'middle', fill: '#fff' }),
      arrow(868, top + 128, 900, top + 128, C.ink, 6),
      memoryPanel({
        x: 888,
        top,
        heading: 'После сборки мусора',
        values: sorted,
        targets: sorted.map((_, index) => index),
        color: C.green,
        message: 'Объекты лежат в порядке списка',
        captions: false,
      }),
    ),
  ];
}

// ---------- Charts ----------

const charts = {};

// The diagram of the three floors. It is a chart so its labels can be edited as text.
charts['01-three-floors'] = () => {
  const floors = [
    ['Компилятор', ['какой машинный код будет на выходе?'], 'акт 3', C.blueBg, C.blue],
    ['Процессор', ['что можно выполнять одновременно', 'и где приходится спекулировать?'], 'акт 2', '#fdeec4',
      '#c78a00'],
    ['Память', ['где лежат данные и как мы их читаем?'], 'акт 1', C.greenBg, C.green],
  ].map(([title, question, part, fill, accent]) => ({ title, question, part, fill, accent }));
  const floorTop = index => 250 + index * 160;
  return frame(
    '',
    rect(130, 120, 1420, 96, '#fff', { radius: 12, stroke: C.ink }),
    text(840, 184, 'for (long v : data) sum += v;', { size: 46, weight: 700, anchor: 'middle', mono: true }),
    // The talk goes from the bottom floor up, and so does the slide: one floor a click
    floors.map((floor, index) => step(
      floors.length - index,
      line(70, floorTop(index) + 40, 70, floorTop(index) + (index === floors.length - 1 ? 132 : 200), C.bar,
        { width: 6 }),
      rect(130, floorTop(index), 1420, 132, floor.fill, { radius: 14 }),
      rect(130, floorTop(index), 12, 132, floor.accent),
      text(176, floorTop(index) + 82, floor.title, { size: 52, weight: 700 }),
      // Centers the lines of the question vertically within the floor
      floor.question.map((row, at, rows) =>
        text(540, floorTop(index) + 80 + (at - (rows.length - 1) / 2) * 50, row, { size: rows.length > 1 ? 38 : 42 })),
      text(1520, floorTop(index) + 80, floor.part, { size: 36, weight: 700, anchor: 'end', fill: floor.accent }),
      `<path d="M70 ${floorTop(index) + 40} l-14 24 h28 z" fill="${C.bar}"/>`,
    )),
  );
};

charts['03-c2-folding'] = () => {
  const steps = [
    ['вес — константа: 0', 'for (long v : data) s += mix(v) * 0;'],
    ['x * 0 = 0: mix(v) не нужен', 'for (long v : data) s += 0;'],
    ['прибавлять 0 незачем', 'for (long v : data) { }'],
    ['пустой цикл не нужен', 'return 0;'],
  ];
  const rowTop = index => 250 + index * 120;
  return frame(
    'Это логика шагов, а не порядок работы C2. В машинном коде виден только итог',
    rect(650, 130, 900, 70, C.panel, { radius: 10 }),
    text(60, 178, 'Исходный цикл', { size: 38, weight: 700 }),
    text(676, 177, 'for (long v : data) s += mix(v) * WEIGHT;', { size: 33, mono: true }),
    steps.map(([explanation, code], index) => step(
      index + 1,
      `<circle cx="86" cy="${rowTop(index) + 36}" r="28" fill="${C.blue}"/>`,
      text(86, rowTop(index) + 48, index + 1, { size: 32, weight: 700, anchor: 'middle', fill: '#fff' }),
      text(136, rowTop(index) + 48, explanation, { size: 38 }),
      rect(650, rowTop(index), 900, 72, index === steps.length - 1 ? C.greenBg : C.panel, { radius: 10 }),
      text(676, rowTop(index) + 48, code, { size: 33, mono: true, weight: index === steps.length - 1 ? 700 : 400 }),
    )),
  );
};

// Who knows the value of the toggle at which moment, for ahead-of-time and just-in-time compilation
charts['06-jit-vs-aot'] = () => {
  // The weight 0 is passed at start: static final is initialized at run time and the loop stays
  const started = steadyMain('native');
  expect('06', started.staticWeight === 0 && started.parameterWeight === 0, 'native: вес 0 при запуске');
  expect('06', started.big.staticFinal > 1e6, 'Native Image: цикл со static final остаётся, вызов дольше 1 мс',
    started.big.staticFinal / 1e6);
  // The weight 0 is baked at build time and the weight 3 passed at start does not reach static final
  const baked = steadyMain('native-baked');
  expect('06', baked.staticWeight === 0 && baked.parameterWeight === 3, 'native-baked: зашит 0, при запуске 3');
  expect('06', baked.big.staticFinal < 100, 'Native Image: с зашитым весом прохода по массиву нет, вызов короче 100 нс',
    baked.big.staticFinal);
  expect('06', baked.big.parameter > 1e6, 'Native Image: цикл с параметром остаётся, вызов дольше 1 мс',
    baked.big.parameter / 1e6);
  const lengths = [1000, 100000, 10000000];
  const sizes = lengths.map(size => baked.bySize.get(size));
  expect('06', sizes.every(row => row && row.staticFinal < 10),
    'Native Image: с зашитым весом вызов короче 10 нс на всех трёх размерах', ...sizes.map(row => row?.staticFinal));
  expect('06', sizes.every((row, i) => i === 0 || row?.parameter > sizes[i - 1]?.parameter),
    'Native Image: время вызова с параметром растёт вместе с размером', ...sizes.map(row => row?.parameter));
  // The target make steady runs ToggleSteadyMain, the main class of both native images, on HotSpot without JMH
  const steadyRun = steadyMain('steady');
  const steady = lengths.map(size => steadyRun.bySize.get(size)?.staticFinal);
  expect('06', steadyRun.staticWeight === 0 && steadyRun.parameterWeight === 0 && steady.every(ns => ns < 10),
    'HotSpot без JMH: оба веса равны 0, и со static final вызов короче 10 нс на всех трёх размерах',
    `static final=${steadyRun.staticWeight}`, `параметр=${steadyRun.parameterWeight}`,
    ...lengths.map((size, i) => `размер ${size}: ${steady[i] === undefined ? 'нет строки' : `${steady[i]} нс`}`));
  const columns = [370, 770, 1170];
  const cell = (column, top, fill, color, first, second, size = 36) => [
    rect(columns[column], top, 380, 140, fill, { radius: 14 }),
    text(columns[column] + 190, top + 62, first, { size, weight: 700, anchor: 'middle', fill: color }),
    text(columns[column] + 190, top + 112, second, { size: 30, anchor: 'middle', fill: C.muted }),
  ];
  return frame(
    'Вес 0 при запуске: свойство feature.weight=0, массив на 10 млн элементов',
    ['Сборка', 'Запуск', 'Работа'].map(
      (label, index) => text(columns[index] + 190, 150, label, { size: 38, weight: 700, anchor: 'middle' }),
    ),
    arrow(370, 180, 1550, 180, C.bar, 4),
    text(60, 280, 'AOT', { size: 52, weight: 700 }),
    text(60, 326, 'Native Image', { size: 30, fill: C.muted }),
    // One cell a click: the row is read left to right, and the outcome comes last
    step(1, cell(0, 215, C.panel, C.ink, 'компилирует', 'веса ещё нет')),
    step(2, cell(1, 215, C.panel, C.ink, 'вес читает программа', 'код уже готов', 32)),
    step(3, cell(2, 215, C.redBg, C.red, 'цикл остался', `${ru(started.big.staticFinal / 1e6, 1)} мс на вызов`)),
    step(
      4,
      line(60, 390, 1550, 390, C.grid, { width: 3 }),
      text(60, 490, 'JIT', { size: 52, weight: 700 }),
      text(60, 536, 'HotSpot C2', { size: 30, fill: C.muted }),
      cell(0, 425, C.panel, C.ink, 'только байткод', 'машинного кода нет'),
    ),
    step(5, cell(1, 425, C.panel, C.ink, 'вес читает программа', 'в static final', 32)),
    step(6, cell(2, 425, C.greenBg, C.green, 'цикла нет', `${ru(steadyRun.big.staticFinal, 1)} нс на вызов`)),
  );
};

// Why traversing a sorted ArrayList is slow: the references are permuted but the objects stay where they were
charts['10-memory-layout'] = () => {
  return frame(
    '',
    memoryPanel({
      x: 30,
      top: 140,
      heading: 'В порядке добавления',
      values: LONG_VALUES,
      targets: LONG_VALUES.map((_, index) => index),
      color: C.green,
      message: 'Обход идёт по памяти подряд',
    }),
    step(
      1,
      line(800, 140, 800, 516, C.grid, { width: 3 }),
      memoryPanel({
        x: 888,
        top: 140,
        heading: 'После сортировки',
        values: LONG_VALUES,
        targets: SORTED_TARGETS,
        color: C.red,
        message: 'Обход идёт по памяти вразброс',
      }),
    ),
    step(
      2,
      rect(30, 544, 1540, 80, C.panel, { radius: 14 }),
      text(
        800,
        598,
        'При чтении в кэш попадает целая линия, а не только запрошенное число',
        { size: 40, weight: 700, anchor: 'middle' },
      ),
    ),
  );
};

// Array sizes in the main TogglesBench measurement
const TOGGLE_SIZES = [1000, 100000, 10000000];
// Array size in the table of the weight-3 slide and in its control of six weights
const WEIGHT_TABLE_SIZE = 10000000;

charts['02-toggle-time-vs-size'] = () => {
  const sizes = TOGGLE_SIZES;
  const field = sizes.map(size => jmh('TogglesBench', 'beanField', { weight: 0, size }));
  const constant = sizes.map(size => jmh('TogglesBench', 'staticFinal', { weight: 0, size }));
  const flat = Math.max(...constant) < 10 && Math.max(...constant) < Math.min(...constant) * 2;
  const flatClaim = 'со static final вызов на каждом размере короче 10 нс, а наибольшее время меньше 200 % наименьшего';
  expect('02', flat, flatClaim, ...constant);
  const growing = field[1] > field[0] * 10 && field[2] > field[1] * 10;
  const growingClaim = 'с весом в поле на каждом следующем размере массива время вызова выросло более чем в 10 раз';
  expect('02', growing, growingClaim, ...field);
  const xs = [300, 720, 1140];
  const y = ns => 520 - 50 * Math.log10(ns);
  const path = values => values.map((ns, i) => `${i ? 'L' : 'M'}${xs[i]} ${y(ns).toFixed(1)}`).join(' ');
  const series = (values, color, width) => [
    `<path d="${path(values)}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round"/>`,
    values.map((ns, i) => `<circle cx="${xs[i]}" cy="${y(ns).toFixed(1)}" r="12" fill="${color}"/>`),
  ];
  const top = y(field[2]);
  const bottom = y(constant[2]);
  return frame(
    `Время одного вызова, обе оси логарифмические. JMH, ${jdk('TogglesBench')}, ${machine()}`,
    line(190, 150, 190, 560, C.grid),
    line(190, 560, 1280, 560, C.grid),
    [['1 нс', 1], ['1 мкс', 1e3], ['1 мс', 1e6]].map(([label, ns]) => [
      line(190, y(ns), 1280, y(ns), C.grid),
      text(172, y(ns) + 12, label, { size: 34, fill: C.muted, anchor: 'end' }),
    ]),
    ['1 тыс.', '100 тыс.', '10 млн элементов'].map(
      (label, i) => text(xs[i], 612, label, { size: 34, fill: C.muted, anchor: 'middle' }),
    ),
    series(field, C.dark, 6),
    text(xs[1] - 190, y(field[1]) - 44, 'вес в поле объекта', { size: 38, weight: 700, anchor: 'middle' }),
    text(1180, top + 16, time(field[2]), { size: 46, weight: 700 }),
    // The slide shows the expected line first, then the line of static final, then the ratio
    step(
      1,
      series(constant, C.blue, 9),
      text(xs[1], y(constant[1]) - 36, 'вес в static final', {
        size: 38,
        weight: 700,
        anchor: 'middle',
        fill: C.blue,
      }),
      text(1180, bottom + 16, time(constant[2]), { size: 46, weight: 700, fill: C.blue }),
    ),
    step(
      2,
      line(1140, top + 44, 1140, bottom - 44, C.red, { width: 5 }),
      `<path d="M1140 ${top + 30} l-11 22 h22 z M1140 ${bottom - 30} l-11 -22 h22 z" fill="${C.red}"/>`,
      text(1180, (top + bottom) / 2 - 12, 'примерно', { size: 42, weight: 700, fill: C.red }),
      text(1180, (top + bottom) / 2 + 40, times(field[2] / constant[2]), { size: 42, weight: 700, fill: C.red }),
    ),
  );
};

// The claim of a row of a chart about whether a call walks the array
const loopClaim = (what, gone) => (gone
  ? `${what}: прохода по массиву нет, вызов короче 100 нс`
  : `${what}: проход по массиву идёт, вызов не короче 100 нс`);

const trustRow = chart => (method, what, why, gone, step, ask) => {
  const ns = jmh('TrustBench', method, { size: 1000000 });
  expect(chart, (ns < 100) === gone, loopClaim(what, gone), ns);
  return { what, why, gone, ns, step, ask };
};

charts['04-what-c2-trusts'] = () => {
  const row = trustRow('04');
  return frame(
    `Вес 0, цикл на 1 млн элементов. Зелёный: обхода нет. JMH, ${jdk('TrustBench')}, ${machine()}`,
    table({
      head: ['Где лежит вес', 'Что видно по времени', 'Вызов'],
      pitch: 80,
      rows: [
        row('staticFinalLong', 'static final long', 'обхода нет', true),
        row('recordInStaticFinal', 'record в static final', 'обхода нет', true),
        row('plainField', 'обычное поле объекта', 'обход идёт', false),
        // The slide asks the room about the final field, and a click shows the answer
        row('finalFieldOfObject', 'final-поле объекта', 'обход идёт', false, 1, true),
      ],
    }),
  );
};

// With the weight 0 in a static final long C2 removes the loop, and with 0.0 in a static final double the loop stays
charts['30-double-weight'] = () => {
  const row = trustRow('30');
  return frame(
    `Вес 0, цикл на 1 млн элементов. JMH, ${jdk('TrustBench')}, ${machine()}`,
    table({
      head: ['Где лежит вес', 'Что видно по времени', 'Вызов'],
      rows: [
        row('staticFinalLong', 'static final long', 'обхода нет', true),
        // The slide asks the room about the double weight, and a click shows the answer
        row('staticFinalDouble', 'static final double', 'обход идёт', false, 1, true),
      ],
    }),
  );
};

charts['23-java-flags'] = () => {
  const row = (method, what, why, gone, askStep) => {
    const ns = jmh('FlagsBench', method, { size: 1000000 });
    expect('23', (ns < 100) === gone, loopClaim(what, gone), ns);
    const answer = { what, why, gone, ns };
    return askStep === undefined ? answer : { ...answer, ask: true, askStep, step: askStep + 1 };
  };
  return frame(
    `Флаг выключен, цикл на 1 млн элементов. JMH, ${jdk('FlagsBench')}, ${machine()}`,
    table({
      head: ['Где лежит флаг', 'Что происходит', 'Вызов'],
      x2: 720,
      pitch: 62,
      gap: 10,
      // The last argument selects the click that reveals the question for each row
      rows: [
        row('staticFinalFlag', 'static final boolean', 'обхода нет', true),
        row('plainField', 'boolean-поле', 'Код C2 читает флаг один раз: обхода нет', true, 1),
        row('volatileField', 'volatile boolean', 'чтение на каждом шаге', false, 3),
        row('mapLookup', 'флаг из ConcurrentHashMap', 'поиск по ключу на каждом шаге', false, 5),
        row('numericField', 'long-поле с весом 0', 'контроль с весом: обход идёт', false, 7),
      ],
    }),
  );
};

// What the forced young collection of G1 moved: the share of the objects of the list that changed their address
// and the time of the traversal after it, for the default young generation and for the one of 2 GB
charts['27-g1-young'] = () => {
  const runs = [
    ['G1, молодое поколение по умолчанию', gcLayout('g1'), undefined],
    ['G1, молодое поколение 2 ГБ', gcLayout('g1Large'), 1],
  ];
  // The title names the size of the list
  expect('27', runs.every(([, run]) => run.objects === LIST_SIZE),
    'в обоих запусках пробы G1 список на 10 млн объектов', ...runs.map(([, run]) => run.objects));
  const [x0, width] = [60, 1040];
  return frame(
    `Список на 10 млн. Адреса объектов читает JOL. make probe-gc, ${machine()}`,
    runs.map(([title, run, shown], i) => {
      const y = 170 + i * 256;
      const share = run.collected.moved / run.objects;
      const percent = movedPercent(run);
      const before = run.afterFill - run.beforeFill;
      const earlier = before
        ? `пока список заполняли, G1 сам провёл ${before} ${plural(before, 'сборку', 'сборки', 'сборок')} мусора`
        : 'пока список заполняли, сборок мусора не было';
      return step(
        shown,
        text(x0, y, title, { size: 40, weight: 700 }),
        text(x0, y + 42, earlier, { size: 30, fill: C.muted }),
        text(
          x0,
          y + 80,
          `обход в порядке добавления ${short(run.fill.pass)} мс, после сортировки ${short(run.sort.pass)} мс`,
          { size: 30, fill: C.muted },
        ),
        text(x0, y + 118, 'сборка мусора, вызванная после сортировки:', { size: 30, fill: C.muted }),
        rect(x0, y + 136, width * share, 64, C.green),
        text(x0 + 20, y + 180, `перенесла ${percent} %`, { size: 34, weight: 700, fill: '#fff' }),
        share < 1 ? [
          rect(x0 + width * share, y + 136, width * (1 - share), 64, C.bar),
          text(x0 + width * share + 20, y + 180, `на месте ${100 - percent} %`, { size: 34, weight: 700 }),
        ] : [],
        text(x0 + width + 40, y + 156, 'обход', { size: 30, fill: C.muted }),
        text(x0 + width + 40, y + 200, `${short(run.collected.pass)} мс`, { size: 46, weight: 700 }),
      );
    }),
  );
};

// Parses a time printed to one decimal place.
// The locale of the JVM decides how the digits are grouped, so only the digits are taken after the check.
function tenths(text, path) {
  if (!/^\d{1,3}(?:[., \u00a0\u202f]?\d{3})*[.,]\d$/.test(text)) {
    throw new Error(`${path}: не время «${text}»`);
  }
  return Number(text.replace(/\D/g, '')) / 10;
}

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
        ns: tenths(report[3], path),
      });
    }
    const change = row.match(/^>>> feature\.weight -> (\d+)/);
    if (change) switches.push({ at: windows.at(-1).end, weight: Number(change[1]) });
  }
  const again = `Перемерьте: make ${path.startsWith('live/') ? 'measure-live' : 'measure-extra'}`;
  if (!size || !windows.length || !switches.length) {
    const parts = 'размера массива (size=), окон (t=) или переключений веса (>>> feature.weight)';
    throw new Error(`${path}: в выводе демо нет ${parts}. ${again}`);
  }
  // The demo prints a window every half a second. After a pause of the process a window ends later and the next one
  // is shorter, while the charts take every window for half a second.
  const late = windows.filter((window, i) => Math.abs(window.end - (i + 1) / 2) > 1e-9);
  if (late.length > 0) {
    throw new Error(`${path}: окна демо должны кончаться через каждые 0,5 с, а кончаются на ${
      late.map(window => ru(window.end, 1)).join(', ')} с. ${again}`);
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

// Reads the recorded runs of GcLayout and groups them by the arguments of the JVM.
// For a run the function gives the shift of compressed references as the JVM logs it and as JOL reports it,
// the number of objects, the collections around the fill of the list and the rows of three stages:
// after the fill, after the sort and after the forced young collection.
// A run must have all of these, and its stages must stand in this order.
function gcLayoutRuns() {
  const file = 'extra/gc-layout.txt';
  const stages = ['after the fill', 'after the sort', 'after the forced young collection'];
  const runs = new Map();
  let run = null;
  let logged = null;
  const fail = reason => new Error(`${file}: ${reason}. Перемерьте: make measure-extra`);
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
  if (!run) throw new Error(`В extra/gc-layout.txt нет запуска с аргументами ${GC_RUNS[name]}`);
  const [fill, sort, collected] = run.rows;
  return { ...run, fill, sort, collected, pairs: run.objects - 1 };
}

// Claims of the materials about the young collection that returns only a part of the speed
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
    'с молодым поколением 2 ГБ принудительная сборка первая, и она переносит все объекты',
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
  expect('gc', runs.g1.collected.pass > runs.g1Large.collected.pass,
    'у G1 обход после сборки дольше при размере молодого поколения по умолчанию, чем при 2 ГБ',
    runs.g1.collected.pass, runs.g1Large.collected.pass);
  const { serialLarge, g1Large } = runs;
  expect('gc', serialLarge.collected.after === serialLarge.pairs && serialLarge.collected.ahead === 0,
    'после сборки Serial с молодым поколением 2 ГБ у всех пар соседних элементов второй объект лежит'
      + ' сразу за первым',
    serialLarge.collected.after, serialLarge.pairs, serialLarge.collected.ahead);
  const adjacent = 'до сортировки с Serial и молодым поколением 2 ГБ второй объект лежит сразу за первым больше чем'
    + ' у 99 % пар соседних элементов';
  expect('gc', serialLarge.fill.after > serialLarge.pairs * 0.99, adjacent, serialLarge.fill.after, serialLarge.pairs);
  expect('gc', g1Large.collected.after < g1Large.pairs / 1000,
    'после сборки G1 с молодым поколением 2 ГБ второй объект лежит сразу за первым'
      + ' реже чем у 0,1 % пар соседних элементов',
    g1Large.collected.after, g1Large.pairs);
  expect('gc', large.every(run => run.collected.pass < run.fill.pass * 1.25),
    'когда сборка переносит все объекты, обход занимает меньше 125 % времени обхода в порядке добавления',
    ...large.flatMap(run => [run.fill.pass, run.collected.pass]));
  // The times of the pass before and after the sort, weighted by the share of the moved objects
  const weighted = run => (run.collected.moved * run.fill.pass + (run.objects - run.collected.moved) * run.sort.pass)
    / run.objects;
  expect('gc', all.every(run => Math.abs(run.collected.pass - weighted(run)) < run.sort.pass * ESTIMATE_SHARE),
    'время обхода после сборки отличается от суммы времён до и после сортировки, взвешенной по доле перенесённых'
      + ` объектов, меньше чем на ${100 * ESTIMATE_SHARE} % времени после сортировки`,
    ...all.flatMap(run => [weighted(run), run.collected.pass]));
  const collected = { size: 10000000, order: 'SORTED_THEN_YOUNG_GC' };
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
      throw new Error(`${file}: строк «${what}»: ${found.length}. Перемерьте: make measure-extra`);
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
      ns: tenths(match[3], file),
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
    // The log lines at the end of the summary: the time of every event and, where a line has it, its compilation
    logged: {
      dropped: find(/^<make_not_entrant .* compile_id='(\d+)'.* stamp='([\d.]+)'\/>$/)
        .map(match => ({ id: match[1], at: Number(match[2]) })),
      bound: find(/^\[([\d.]+)s\] DC@0x[0-9a-f]+: set to interpreter: /).map(match => Number(match[1])),
      fresh: find(/^<nmethod compile_id='(\d+)' .* stamp='([\d.]+)'\/>$/)
        .map(match => ({ id: match[1], at: Number(match[2]) })),
      last: find(/^([\d.]+): \[loop level=0 \[meetup\.jit\.Scoring\.scoreDynamic\(/).map(match => Number(match[1])),
    },
  };
}

// Takes the times of the events around the slow window from the summary of make demo-trace
function slowWindowTrace() {
  const trace = demoTrace();
  const at = start => trace.timeline.filter(row => row.text.startsWith(start));
  const bounds = at('scoreDynamic: вызов из ').filter(row => row.text.endsWith(', привязан к интерпретатору'));
  if (bounds.length === 0) throw new Error('В extra/demo-trace.txt вызов не привязывался к интерпретатору');
  // The summary starts the window at the last binding
  const last = bounds.at(-1);
  const bound = last.at;
  // The compiled version that holds the call, as the summary names it
  const holder = last.text.replace(/^scoreDynamic: вызов из (.+), привязан к интерпретатору$/, '$1');
  const notices = at('main: уведомление счётчика цикла из кода C1')
    .map(row => ({ at: row.at, edges: Number(row.text.match(/обратных переходов (\d+)$/)[1]) }));
  // The first regular C2 version of scoreDynamic that HotSpot installed not earlier than 2 ms before the binding
  const freshRow = at('scoreDynamic: установлена обычная версия от C2').find(row => row.at >= bound - 0.002);
  const fresh = freshRow?.at;
  const resets = trace.timeline.flatMap(row => {
    const pattern = new RegExp('^(main|scoreDynamic): (OSR-версия|обычная версия) от C2, компиляция (\\d+),'
      + ' сброшена: marked for deoptimization$');
    const match = row.text.match(pattern);
    return match && Math.abs(row.at - bound) < 0.003
      ? [{ method: match[1], kind: match[2], id: match[3], at: row.at }] : [];
  });
  const later = notices.filter(notice => notice.at > bound);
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
    freshId: freshRow?.text.match(/компиляция (\d+)$/)?.[1],
    resets,
    // The version that the fresh one replaced was made not entrant at the switch
    dropped: resets.find(reset => reset.method === 'scoreDynamic')?.at,
    mainInstalls: at('main: установлена OSR-версия от C2').map(row => row.at),
    mainLeft: at('main: OSR-версия от C1').filter(row => row.text.endsWith('OSR invalidation of lower level'))
      .map(row => row.at),
    mainInterpreted: at('main: событие счётчика цикла в интерпретаторе').map(row => row.at),
    // The versions that HotSpot made not entrant at the switch and whether each one was installed before
    switched: resets.map(reset => `${reset.method}: ${reset.kind}`).sort(),
    resetsLinked: resets.every(reset => trace.timeline.some(row => row.at < reset.at
      && new RegExp(`^${reset.method}: установлена ${reset.kind} от C2, компиляция ${reset.id}$`).test(row.text))
      && !trace.timeline.some(row => row.at < reset.at
        && new RegExp(`^${reset.method}: .* от C2, компиляция ${reset.id}, сброшена`).test(row.text))),
    // The notices of main after the binding and the iterations of its loop between the two of them
    later,
    iterations: later.length === 2 ? later[1].edges - later[0].edges : undefined,
  };
}

// Checks the claims about the slow window against the output of make demo-trace
function slowWindowClaims() {
  const window = slowWindowTrace();
  const { trace, notices, bound, later } = window;
  const [version] = trace.entered;
  const slow = trace.windows.find(row => row.end === 9.5 && row.weight === 0);
  expect('demo', slow !== undefined && slow.ns > 10000, 'в прогоне с журналами вызов в окне 9,5 с дороже 10 мкс',
    slow?.ns ?? 0);
  // The timeline gives both times in whole milliseconds, so their difference is compared in milliseconds
  const lastedMs = Math.round((window.lastEvent - bound) * 1000);
  expect('demo', lastedMs > 800 && lastedMs < 1000,
    'события интерпретатора для scoreDynamic идут после привязки дольше 0,8 с и меньше 1 с', `${lastedMs} мс`);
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
    'в пределах 0,5 мс от второго уведомления main записано событие счётчика цикла main в интерпретаторе', end);

  const gap = window.fresh - window.dropped;
  expect('demo', gap >= 0 && gap < 0.01,
    'новая обычная версия scoreDynamic от C2 установлена меньше чем через 10 мс после сброса прежней',
    window.dropped ?? 0, window.fresh ?? 0);

  // The slide puts captions from the timeline of the summary over the log lines of the same summary.
  // Each row compares the numbers or the times of the events of one kind in the log lines and in the timeline.
  const { logged } = trace;
  const resets = ['scoreDynamic', 'main'].flatMap(method => window.resets.filter(reset => reset.method === method));
  // The timeline rounds the time of the last event to milliseconds, and the log line keeps microseconds.
  // The two times may differ by less than a millisecond.
  const micro = time => Math.round(time * 1e6);
  const lastLogged = logged.last
    .map(time => (Math.abs(micro(time) - micro(window.lastEvent)) < 1000 ? window.lastEvent : time));
  const differing = [
    ['номера сброшенных компиляций', logged.dropped.map(row => row.id), resets.map(row => row.id)],
    ['времена сбросов', logged.dropped.map(row => row.at), resets.map(row => row.at)],
    ['время привязки', logged.bound, [bound]],
    ['номер новой компиляции', logged.fresh.map(row => row.id), [window.freshId]],
    ['время новой компиляции', logged.fresh.map(row => row.at), [window.fresh]],
    ['время последнего события', lastLogged, [window.lastEvent]],
  ].filter(([, shown, wanted]) => shown.join() !== wanted.join());
  expect('demo', differing.length === 0,
    'строки журналов HotSpot в конце сводки называют те же компиляции и отметки, что её хронология',
    ...differing.map(([what, shown, wanted]) =>
      `${what}: в строках журналов ${shown.join(', ') || 'нет'}, в хронологии ${wanted.join(', ') || 'нет'}`));
}

// N is the value of Tier0BackedgeNotifyFreqLog.
// The function gives the time that the demo printed for the slow window in the runs with N = 10, 11 and 12.
// It also gives a forecast for N = 11: it interpolates between the times for N = 10 and N = 12
// as if the time were linear in 2^N.
// The window is the one that ends at 9.5 seconds in all three runs.
function slowCallModel() {
  const cost = file => {
    const run = demoRun(file);
    const slow = slowWindows(run.windows).find(window => window.end === 9.5);
    if (!slow) throw new Error(`${file}: окно 9,5 с не медленное`);
    // The window must follow the second switch to 0: the weight goes 3, 0, 3, 0
    const expected = '3:0, 6:3, 9:0';
    const switches = run.switches.slice(0, 3).map(change => `${change.at}:${change.weight}`).join(', ');
    if (switches !== expected) {
      throw new Error(`${file}: первые переключения веса в виде «секунда:вес» — ${switches}, а нужны ${expected}`);
    }
    return { ns: slow.ns, size: run.size, jdk: run.rows.find(row => row.startsWith('JDK:')) };
  };
  const files = ['live/toggle.txt', 'extra/demo-interp-notify11.txt', 'extra/demo-interp-notify12.txt'];
  const runs = files.map(cost);
  const [ten, eleven, twelve] = runs;
  const byFile = field => files.map((file, i) => `${file}: ${runs[i][field]}`).join(', ');
  if (eleven.size !== ten.size || twelve.size !== ten.size) {
    throw new Error(`Демо записаны на массивах разного размера. ${byFile('size')}`);
  }
  if (eleven.jdk !== ten.jdk || twelve.jdk !== ten.jdk) {
    throw new Error(`Демо записаны на разных версиях JDK. ${byFile('jdk')}`);
  }
  const slope = (twelve.ns - ten.ns) / (4096 - 1024);
  return { measured: [ten.ns, eleven.ns, twelve.ns], predicted: ten.ns + (2048 - 1024) * slope };
}

// Windows where the weight is already 0 but a call still costs more than half of a call with the loop
function slowWindows(windows) {
  const loop = median(windows.filter(window => window.weight !== 0).map(window => window.ns));
  return windows.filter(window => window.weight === 0 && window.ns > loop / 2);
}

// The median time of a call with the weight 0 outside the slow windows
function noLoopTime(windows) {
  const slow = slowWindows(windows);
  return median(windows.filter(window => window.weight === 0 && !slow.includes(window)).map(window => window.ns));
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
  const nanoTime = tenths(nanoTimeLine[1], 'live/toggle.txt');
  const loop = median(windows.filter(window => window.weight !== 0).map(window => window.ns));
  const noLoop = noLoopTime(windows);
  const goneClaim = 'вес 0 ускоряет вызов против другого веса более чем в 100 раз';
  expect('05', noLoop < loop / 100, goneClaim, noLoop, loop);
  const onlyNanoTime = noLoop > nanoTime * 0.7 && noLoop < nanoTime * 1.3;
  expect('05', onlyNanoTime, 'с весом 0 время вызова отличается от времени одного nanoTime меньше чем на 30 %',
    noLoop, nanoTime);
  recompilationClaims();

  const seconds = Math.ceil(windows.at(-1).end);
  const left = 210;
  const right = 1550;
  const bottom = 420;
  const top = 150;
  const x = t => left + (right - left) * t / seconds;
  const y = ns => bottom - Math.log10(Math.max(ns, 1)) * 40;
  // Periods of a constant weight: from the start to the first switch, then from switch to switch
  const periods = [{ at: 0, weight: windows[0].weight }, ...switches]
    .map((change, i, all) => ({ from: change.at, to: all[i + 1]?.at ?? seconds, weight: change.weight }))
    .filter(period => period.to > period.from);
  const firstFast = periods.find(period => period.weight === 0);
  const middle = (x(firstFast.from) + x(firstFast.to)) / 2;
  const axis = { size: 30, fill: C.muted, anchor: 'middle' };
  return frame(
    `Среднее время вызова за 0,5 с. Цикл на ${size / 1000} тыс. чисел. OpenJDK ${jdkLine[1]}, ${machine()}`,
    [['1 нс', 1], ['100 нс', 100], ['1 мкс', 1e3], ['100 мкс', 1e5]].map(
      ([label, ns]) => text(left - 14, y(ns) + 10, label, { size: 30, fill: C.muted, anchor: 'end' }),
    ),
    Array.from({ length: seconds + 1 }, (_, t) => text(x(t), bottom + 42, t === seconds ? `${t} с` : t, axis)),
    // One period of a constant weight a click: its background, its windows and the switch that starts it
    periods.map((period, index) => step(
      index || undefined,
      rect(x(period.from), top, x(period.to) - x(period.from), bottom - top, period.weight === 0 ? C.blueBg : C.panel),
      text((x(period.from) + x(period.to)) / 2, top + 46, `вес = ${period.weight}`, {
        size: 40,
        weight: 700,
        anchor: 'middle',
        fill: period.weight === 0 ? C.blue : C.ink,
      }),
      windows.filter(window => window.end > period.from && window.end <= period.to).map(window => rect(
        x(window.end - 0.5) + 5,
        y(window.ns),
        x(window.end) - x(window.end - 0.5) - 10,
        bottom - y(window.ns),
        window.weight === 0 ? C.blue : C.dark,
      )),
      index ? line(x(period.from), top, x(period.from), bottom, C.red, { width: 4, dash: '12 9' }) : [],
      period === firstFast
        ? text(middle, y(noLoop) - 24, `≈ ${short(noLoop)} нс`, { ...axis, size: 40, fill: C.blue, weight: 700 })
        : [],
    )),
  );
};

// At each weight change, HotSpot marks the old scoreDynamic version as not entrant.
// Check that the log records a new C2 compilation in the same millisecond.
function recompilationClaims() {
  const event = new RegExp(String.raw`^(\d+)\s+(\d+)\s+(\d)\s+meetup\.jit\.Scoring::scoreDynamic \(\d+ bytes\)`
    + String.raw`(?:\s+made not entrant: (.+))?$`);
  const rows = readFileSync('results/live/jit.txt', 'utf8').split('\n')
    .map(row => row.match(event))
    .filter(Boolean)
    .map(([, ms, id, level, closed]) => ({ ms: Number(ms), id: Number(id), level: Number(level), closed }));
  const pairs = rows
    .map((row, i) => [row, rows[i + 1]])
    .filter(([row, next]) => row.closed === 'marked for deoptimization' && next && !next.closed);
  expect('05', pairs.length === 3, 'в журнале демо три переключения: версия отброшена, затем новая компиляция',
    pairs.length);
  expect('05', pairs.every(([closed, fresh]) => closed.level === 4 && fresh.level === 4 && fresh.ms === closed.ms),
    'после каждого переключения новая компиляция C2 записана в ту же миллисекунду, что и сброс прежней',
    ...pairs.flat().map(row => row.ms));
  expect('05', pairs.every(([closed], i) => i === 0 || closed.id === pairs[i - 1][1].id),
    'отброшена именно та версия, что скомпилирована после прошлого переключения', ...pairs.flat().map(row => row.id));

  // The demo prints the new weight, and the time of the switch is the end of the window printed just before it.
  // The JIT log counts the time from the start of the JVM, and the demo counts it from the start of its loop.
  // So the generator counts the time of a reset from the first reset and the time of a switch from the first switch.
  const { switches } = demoRun('live/toggle.txt');
  const sinceReset = pairs.map(([closed]) => (closed.ms - pairs[0][0].ms) / 1000);
  const sinceSwitch = pairs.map((pair, i) => switches[i]?.at - switches[0]?.at);
  expect('05', pairs.every((pair, i) => Math.abs(sinceReset[i] - sinceSwitch[i]) < 0.5),
    'время каждого сброса версии от первого сброса и время смены веса от первой смены различаются меньше чем'
      + ' на полсекунды',
    ...pairs.flatMap((pair, i) => [sinceReset[i], sinceSwitch[i]]));
}

// A pair of bars: random order and sorted order
function orderPair(values) {
  return [{ value: values[0], color: C.dark }, { value: values[1], color: C.blue }];
}

const ORDER_LEGEND = [[C.dark, 'случайный порядок'], [C.blue, 'отсортированный']];

// Time of one BranchBench call in nanoseconds on an array of 1 million elements, the size that the captions state
function branchBench(method, sorted) {
  return jmh('BranchBench', method, { size: 1000000, sorted });
}

// Fails the build when sorted data makes the default loop of BranchBench faster by more than SORTED_GAIN
// or when the two times of the loop differ by ORDER_SPREAD or more
function expectNoGainFromSorting(chart, prefix, [unsorted, sorted]) {
  const close = Math.max(unsorted, sorted) < Math.min(unsorted, sorted) * (1 + ORDER_SPREAD);
  expect(chart, sorted >= unsorted * (1 - SORTED_GAIN) && close,
    `${prefix} сортировка не ускоряет цикл больше чем на ${100 * SORTED_GAIN} %,`
      + ` а времена различаются меньше чем на ${100 * ORDER_SPREAD} %`,
    unsorted, sorted);
}

charts['07-branch-vs-cmov-times'] = () => {
  const ms = (method, sorted) => branchBench(method, sorted) / 1e6;
  const plain = [ms('sumIfLarge', false), ms('sumIfLarge', true)];
  const branchy = [ms('sumIfLargeBranchy', false), ms('sumIfLargeBranchy', true)];
  const mixed = [ms('sumIfLargeMixed', false), ms('sumIfLargeMixed', true)];
  expectNoGainFromSorting('07', 'по умолчанию', plain);
  expect('07', branchy[0] > branchy[1] * 2, 'с if сортировка ускоряет проход больше чем вдвое', ...branchy);
  const mixedClaim = 'с тяжёлым телом if сортировка ускоряет проход больше чем вдвое и без запрета cmov';
  expect('07', mixed[0] > mixed[1] * 2, mixedClaim, ...mixed);
  const group = (label, values, content, fill, step) => ({
    label,
    step,
    gain: { text: content, fill },
    bars: orderPair(values),
  });
  return frame(
    `Проход по 1 млн long. JMH, ${jdk('BranchBench')}, ${machine()}`,
    legend(60, 140, ORDER_LEGEND, { step: 420 }),
    unitLabel(1560, 140, 'время прохода', 'end'),
    groupedBars({
      digits: 2,
      unit: 'мс',
      top: 280,
      base: 455,
      groups: [
        group('обычный цикл', plain, 'сортировка не ускорила', C.red),
        group('запретили cmov', branchy, times(branchy[0] / branchy[1]), C.blue, 1),
        group('усложнили тело if', mixed, times(mixed[0] / mixed[1]), C.blue, 2),
      ],
    }),
  );
};

charts['08-branch-predictor'] = () => {
  const ns = branchBench;
  const random = ns('sumIfLargeBranchy', false);
  const sorted = ns('sumIfLargeBranchy', true);
  expect('08', random > sorted * 2, 'сортировка ускоряет проход с if более чем вдвое',
    random, sorted);
  const counts = checkedBranchCounts();
  // The pattern is a fixed list so the picture does not change between builds
  const taken = [1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 0, 0, 0, 1, 0, 1, 0, 1].map(Boolean);
  const x = i => 360 + i * 33;
  // The sorted row has the false elements first
  const falses = taken.filter(yes => !yes).length;
  const squares = (y, colors) => colors.map((color, i) => rect(x(i), y, 28, 50, color));
  const missed = (y, variant, fill) => {
    const content = `ошибок предсказателя на элемент: ${missShare(counts(variant).misses)}`;
    return text(360, y, content, { size: 36, weight: 700, fill });
  };
  const row = (y, name, order, value, color) => [
    text(50, y + 20, name, { size: 40, weight: 700 }),
    text(50, y + 66, order, { size: 32, fill: C.muted }),
    text(1550, y + 40, time(value), { size: 48, weight: 700, fill: color, anchor: 'end' }),
  ];
  return frame(
    `Схема. ConditionalMoveLimit=0, JMH, ${jdk('BranchBench')}. Ошибки: make probe-branches`,
    row(150, 'переход', 'случайные', random, C.red),
    squares(150, taken.map(yes => (yes ? C.blue : C.bar))),
    missed(245, 'branch-random', C.red),
    row(330, 'переход', 'отсортированы', sorted, C.green),
    squares(330, taken.map((_, i) => (i < falses ? C.bar : C.blue))),
    missed(425, 'branch-sorted', C.green),
    text(50, 510, 'ячейка — элемент', { size: 32 }),
    legend(400, 510, [[C.blue, 'условие истинно'], [C.bar, 'ложно']], { step: 360 }),
  );
};

// Each row follows one instruction through a three-stage pipeline. Each column represents one cycle.
charts['32-pipeline'] = () => {
  const stages = [['взять', C.blueBg], ['разобрать', C.panel], ['выполнить', C.yellowBg]];
  const [x0, pitch, width, height] = [450, 160, 150, 56];
  const rows = { compare: 0, branch: 1, guessed: 2, discarded: 3, correct: 4 };

  // The processor fetches the predicted instruction one cycle after it fetches the branch.
  // If the prediction is wrong, it fetches the branch target one cycle after the branch executes.
  const branchFetched = 2;
  const nextFetched = branchFetched + 1;
  const outcomeKnown = branchFetched + stages.length - 1;
  const correctFetched = outcomeKnown + 1;
  const lost = correctFetched - nextFetched;
  const cycles = correctFetched + stages.length - 1;

  const top = row => 176 + row * 76;
  const left = cycle => x0 + (cycle - 1) * pitch;
  const label = (row, code) => text(50, top(row) + 39, code, { size: 30, mono: true });
  const cell = (row, cycle, name, fill, { stroke = C.grid, thick = 2, ink = C.ink } = {}) => [
    rect(left(cycle), top(row), width, height, fill, { radius: 8, stroke, thick }),
    text(left(cycle) + width / 2, top(row) + 37, name, { size: 25, weight: 700, anchor: 'middle', fill: ink }),
  ];
  // The processor fetches the instruction in the cycle given by `first` and completes one stage per cycle
  const passes = (row, first, look) => stages.map(([name, fill], stage) => cell(row, first + stage, name, fill, look));
  // If the prediction is wrong, the processor discards the instruction fetched in cycle 3 at the end of cycle 4
  const discarded = (row, first) => stages.slice(0, outcomeKnown - first + 1).map(([name], stage) => [
    cell(row, first + stage, name, C.redBg, { stroke: C.red, thick: 4, ink: C.muted }),
    line(left(first + stage) + 14, top(row) + height / 2, left(first + stage) + width - 14, top(row) + height / 2,
      C.red, { width: 4 }),
  ]);
  const tag = (row, cycle, content, fill) =>
    text(left(cycle) + 22, top(row) + 39, content, { size: 32, weight: 700, fill });

  return frame(
    // No measurement source: the diagram illustrates a three-stage pipeline
    '',
    text(50, 150, 'такт', { size: 30, fill: C.muted }),
    Array.from({ length: cycles }, (_, at) =>
      text(left(at + 1) + width / 2, 150, at + 1, { size: 30, fill: C.muted, anchor: 'middle' })),
    label(rows.compare, 'cmp   x11, x8'),
    passes(rows.compare, branchFetched - 1),
    label(rows.branch, 'b.lt  дальше'),
    passes(rows.branch, branchFetched),
    step(
      1,
      rect(left(outcomeKnown), top(rows.branch), width, height, 'none', { radius: 8, stroke: C.ink, thick: 6 }),
      tag(rows.branch, outcomeKnown + 1, '← здесь известен исход', C.ink),
      cell(rows.guessed, nextFetched, '?', '#fff', { stroke: C.red, thick: 4, ink: C.red }),
    ),
    step(
      2,
      label(rows.guessed, 'add   x0, x0, x11'),
      passes(rows.guessed, nextFetched, { stroke: C.green, thick: 4 }),
      tag(rows.guessed, nextFetched + stages.length, 'угадал', C.green),
    ),
    step(
      3,
      label(rows.discarded, 'add   x0, x0, x11'),
      discarded(rows.discarded, nextFetched),
      tag(rows.discarded, outcomeKnown + 1, 'не угадал: выбросил', C.red),
      label(rows.correct, 'дальше: …'),
      passes(rows.correct, correctFetched),
      text(left(correctFetched) - 22, top(rows.correct) + 39,
        `верная инструкция, на ${lost} ${plural(lost, 'такт', 'такта', 'тактов')} позже`,
        { size: 30, fill: C.muted, anchor: 'end' }),
    ),
  );
};

// The level of an array is 1 when it fits the L1 data cache of the performance cores, 2 when it fits their L2 cache
// and 3 when it does not. The sizes of the caches are the ones that sysctl reported. The times per read come from the
// total times of the rows: the probe prints the times per read rounded, and a label must not round them again.
function cacheLadder() {
  const title = 'dependent reads over a random cycle of 128-byte blocks, by the size of the array';
  const rows = probeGroups('extra/cache-probe.txt').get(title);
  if (!rows) throw new Error(`extra/cache-probe.txt: нет группы «${title}»`);
  const [level1, level2] = [cacheSize('perflevel0.l1d'), cacheSize('perflevel0.l2')];
  const units = { KB: 1024, MB: 1024 ** 2 };
  return [...rows].map(([size, row]) => {
    const [count, unit] = size.split(' ');
    const bytes = Number(count) * units[unit];
    // The chase reads one long of every block of 128 bytes
    const ns = perRead(row, chaseReads(bytes / LINE_BYTES), `extra/cache-probe.txt, ${size}`);
    return { count, unit, bytes, ns, level: bytes <= level1 ? 1 : bytes <= level2 ? 2 : 3 };
  }).sort((a, b) => a.bytes - b.bytes);
}

// The read time in the largest array over the median read time of the arrays that fit L1, to the nearest ten
function memoryReadInCacheReads() {
  const bars = cacheLadder();
  const cached = median(bars.filter(bar => bar.level === 1).map(bar => bar.ns));
  const largest = bars.reduce((found, bar) => (bar.bytes > found.bytes ? bar : found));
  return lastDigits(largest.ns / cached / 10, 0) * 10;
}

charts['29-cache-ladder'] = () => {
  const bars = cacheLadder();
  const levels = [1, 2, 3].map(level => bars.filter(bar => bar.level === level));
  const [inL1, inL2, beyond] = levels.map(level => level.map(bar => bar.ns));
  expect('29', levels.every(level => level.length > 0), 'в пробе есть массивы не больше L1, не больше L2 и больше L2',
    ...levels.map(level => level.length));
  expect('29', Math.max(...inL1) < Math.min(...inL2),
    'в массивах не больше L1 чтение быстрее, чем в любом массиве больше L1', ...inL1, ...inL2);
  expect('29', Math.max(...inL2) < Math.min(...beyond),
    'в массивах не больше L2 чтение быстрее, чем в любом массиве больше L2', ...inL2, ...beyond);
  const [x0, x1, top, base] = [60, 1560, 250, 457];
  const slot = (x1 - x0) / bars.length;
  const max = Math.max(...bars.map(bar => bar.ns));
  const colors = [C.green, C.blue, C.red];
  const names = ['помещается в L1', 'помещается в L2', 'больше L2: память'];
  const unit = { KB: 'КБ', MB: 'МБ' };
  const kilobytes = cacheSize('perflevel0.l1d') / 1024;
  const megabytes = cacheSize('perflevel0.l2') / 1024 ** 2;
  return frame(
    `Чтение i = a[i] при разном размере a. Кэши: L1 ${kilobytes} КБ, L2 ${megabytes} МБ (sysctl). ${machine()}`,
    line(x0 - 4, base, x1 + 4, base, C.grid),
    unitLabel(x0, 128, 'время одного чтения, нс'),
    // One click shows the arrays of one level
    levels.map((level, index) => {
      const first = bars.indexOf(level[0]);
      return step(
        index || undefined,
        text(x0 + slot * (first + level.length / 2), 180, names[index],
          { size: 36, weight: 700, anchor: 'middle', fill: colors[index] }),
        level.map((bar, i) => {
          const center = x0 + slot * (first + i + 0.5);
          const height = (base - top) * bar.ns / max;
          return [
            rect(center - slot * 0.35, base - height, slot * 0.7, height, colors[index]),
            text(center, base - height - 14, short(bar.ns), { size: 32, weight: 700, anchor: 'middle' }),
            text(center, base + 42, bar.count, { size: 32, anchor: 'middle' }),
            text(center, base + 78, unit[bar.unit], { size: 26, anchor: 'middle', fill: C.muted }),
          ];
        }),
      );
    }),
  );
};

// The size of the list on the slides
const LIST_SIZE = 10000000;
// The time of one pass of LocalityBench over a list of this size, in milliseconds
const localityMs = (method, order) => jmh('LocalityBench', method, { size: LIST_SIZE, order }) / 1e6;

// Milliseconds per pass from the record of node/locality.js.
// The charts name 10 million objects, so a record with another number of objects is refused.
function nodePassMs(chart, label, section) {
  const heading = lines('node/locality.txt')[0];
  expect(chart, heading.startsWith('10 млн объектов'), 'в опыте Node.js 10 млн объектов', heading);
  return node('locality', label, section) / 1e6;
}

charts['09-list-sum-times'] = () => {
  const array = localityMs('primitiveSum', 'ALLOCATION');
  const inOrder = localityMs('sum', 'ALLOCATION');
  const sorted = localityMs('sum', 'SORTED');
  expect('09', sorted > inOrder * 2, 'после сортировки время обхода списка выросло более чем вдвое',
    sorted, inOrder);
  // The notes of the slide say that the long[] of the same length did not get slower after the sort
  const arraySorted = localityMs('primitiveSum', 'SORTED');
  expect('09', arraySorted < array * (1 + SORTED_GAIN),
    `после сортировки обход long[] занимает меньше ${100 + 100 * SORTED_GAIN} % времени до сортировки`, arraySorted,
    array);
  const objects = ['объекты в порядке создания', 'объекты после сортировки']
    .map(label => nodePassMs('09', label, 'Настройки по умолчанию'));
  expect('09', objects[1] > objects[0] * 2, 'в Node после сортировки время обхода выросло более чем вдвое', ...objects);
  return frame(
    `Сумма 10 млн чисел. JMH, ${jdk('LocalityBench')}, Serial GC. ${nodeVersion()}: лучший из 7. ${machine()}`,
    hbars({
      digits: 1,
      unit: 'мс',
      x0: 740,
      step: 88,
      thick: 60,
      rows: [
        { label: 'Java: long[]', value: array, color: C.bar },
        { label: 'Java: список в порядке добавления', value: inOrder, color: C.dark, step: 1 },
        { label: 'Java: список после сортировки', value: sorted, color: C.red, step: 2 },
        { label: 'Node.js: объекты в порядке создания', value: objects[0], color: C.dark, step: 3 },
        { label: 'Node.js: объекты после сортировки', value: objects[1], color: C.red, step: 3 },
      ],
    }),
  );
};

charts['11-predictor-vs-memory'] = () => {
  const inOrder = localityMs('sumIfLargeBranchy', 'ALLOCATION');
  const sorted = localityMs('sumIfLargeBranchy', 'SORTED');
  // The sorted list after a young collection: the objects are adjacent again, and the outcomes go in the same order
  const together = localityMs('sumIfLargeBranchy', 'SORTED_THEN_YOUNG_GC');
  const slower = 'с запретом cmov проход после сортировки дольше, чем в порядке добавления';
  expect('11', sorted > inOrder, slower, sorted, inOrder);
  const apart = 'обход в порядке добавления более чем втрое дольше обхода после сортировки и молодой сборки';
  expect('11', inOrder > together * 3, apart, inOrder, together);
  return frame(
    `Список на 10 млн, ConditionalMoveLimit=0. JMH, ${jdk('LocalityBench')}, ${machine()}`,
    hbars({
      digits: 1,
      unit: 'мс',
      x0: 420,
      x1: 820,
      notes: 1070,
      step: 96,
      thick: 64,
      rows: [
        { label: 'до сортировки', value: inOrder, color: C.dark, note: 'память подряд, if непредсказуем' },
        { label: 'после сортировки', value: sorted, color: C.red, note: 'память вразброс, if предсказуем', step: 1 },
        {
          label: 'после сборки мусора',
          value: together,
          color: C.green,
          note: 'память подряд, if предсказуем',
          step: 2,
        },
      ],
    }),
  );
};

charts['12-young-gc'] = () => {
  const sum = [localityMs('sum', 'SORTED'), localityMs('sum', 'SORTED_THEN_YOUNG_GC')];
  const inOrder = localityMs('sum', 'ALLOCATION');
  expect('12', sum[1] < sum[0] / 2, 'сборка ускоряет обход отсортированного списка более чем вдвое', ...sum);
  expect('12', Math.abs(sum[1] / inOrder - 1) < 0.1,
    'после сборки и в порядке добавления времена обхода различаются меньше чем на 10 %', sum[1], inOrder);
  return frame(
    `Схема. Serial GC, молодое поколение 2 ГБ, список на 10 млн. JMH, ${jdk('LocalityBench')}`,
    youngGcDiagram(140),
    step(
      2,
      rect(30, 446, 1540, 84, C.greenBg, { radius: 14 }),
      text(800, 506, `Обход списка: ${short(sum[0])} мс → ${short(sum[1])} мс`, {
        size: 52,
        weight: 700,
        anchor: 'middle',
      }),
    ),
  );
};

const STRIDES = [1, 2, 4, 8, 16, 32, 64];

// How many longs the large array has in StrideBench and in the sums of CacheProbe
const MEMORY_LONGS = 100000000;
// How many longs the small array of StrideBench has
const CACHE_LONGS = 4000;
// A cache line of 128 bytes holds 16 longs
const LINE_BYTES = 128;
const LINE_LONGS = LINE_BYTES / 8;
// CacheProbe makes its periodic extra read this many bytes after the main read
const NEIGHBOUR_BYTES = 64;
// The title of the rows of CacheProbe with the extra read at this offset
const PERIOD_TITLE = `step of ${LINE_BYTES} bytes and one read at +${NEIGHBOUR_BYTES} B every \`period\` iterations`;
// The two strides of node/stride.js that the bonus slide about Node.js compares
const NODE_NEAR_STRIDE = 16;
const NODE_FAR_STRIDE = 32;

function javaStrides(size) {
  return STRIDES.map(step => jmh('StrideBench', `stride${step}`, { size }));
}

charts['13-stride-4000'] = () => {
  const us = javaStrides(CACHE_LONGS).map(ns => ns / 1e3);
  const ratio = us[0] / us[3];
  expect('13', ratio > 6, 'в кэше шаг 8 ускоряет проход против шага 1 более чем в 6 раз', ratio);
  const followsWork = STRIDES.slice(0, 4).every((step, i) => Math.abs(us[i] * step / us[0] - 1) < 0.3);
  expect('13', followsWork, 'до шага 8 время, умноженное на шаг, отличается от времени шага 1 меньше чем на 30 %',
    ...us.slice(0, 4));
  const faster = us.every((value, i) => i === 0 || value < us[i - 1]);
  expect('13', faster, 'с каждым шагом проход быстрее', ...us);
  return frame(
    `Проход по long[] на 4000 чисел. JMH, ${jdk('StrideBench')}, ${machine()}`,
    unitLabel(760, 118, 'время прохода'),
    forecastLegend(760, 170),
    strideLegend(760, 222),
    vbars({ digits: 2, unit: 'мкс', top: 150, base: 393, bars: strideBars(us) }),
  );
};

charts['14-stride-100m'] = () => {
  const ms = javaStrides(MEMORY_LONGS).map(ns => ns / 1e6);
  const ratio = ms[0] / ms[3];
  expect('14', ratio < 4, 'на большом массиве проход с шагом 1 занимает меньше 400 % времени прохода с шагом 8', ratio);
  // The slides call the stride 16 slower than the stride 8, as for the strides 16 and 32 of Node.js
  expect('14', ms[4] > ms[3] * 1.15, 'время шага 16 превышает время шага 8 более чем в 1,15 раза', ms[4], ms[3]);
  // The second click adds the bars of the other strides and their key
  const others = 2;
  return frame(
    `Проход по long[] на 100 млн чисел. JMH, ${jdk('StrideBench')}, ${machine()}`,
    unitLabel(760, 118, 'время прохода'),
    forecastLegend(760, 170),
    strideLegend(760, 222, others),
    // The bar of the stride 8 answers the vote, so it appears at a click of its own
    vbars({ digits: 1, unit: 'мс', top: 150, base: 527, bars: strideBars(ms, { eighth: 1, others }) }),
  );
};

// The key of the other strides appears at the click that shows their bars
function strideLegend(x, y, others = 1) {
  return legend(x, y, [[C.blue, 'шаги 1 и 8'], [C.bar, 'остальные шаги', others]], { step: 400 });
}

// On the small array the strides 1 and 8 stand together from the start, and a click adds the other strides.
// On the large array the stride 8 answers the vote, so eighth names the click that adds its bar.
function strideBars(times, { eighth, others = 1 } = {}) {
  const shown = stride => (stride === 1 ? undefined : stride === 8 ? eighth : others);
  return STRIDES.map((stride, i) => ({
    label: `шаг ${stride}`,
    value: times[i],
    mark: times[0] / stride,
    color: stride === 1 || stride === 8 ? C.blue : C.bar,
    step: shown(stride),
  }));
}

// Which of 64 longs the loop reads at the steps 1, 4, 8 and 32 and which cache lines the memory sends.
// The size of a line is the one that the OS reports. The picture shows geometry only.
charts['15-cache-lines'] = () => {
  const lineBytes = Number(cacheLineBytes());
  const perLine = lineBytes / 8;
  const numbers = 64;
  // The cells of 64 longs and the gaps between the lines take 1300 units for any size of a line
  const gap = 18;
  const pitch = (1300 - (numbers / perLine - 1) * gap) / numbers;
  const x = index => 250 + index * pitch + Math.floor(index / perLine) * gap;
  const top = row => 160 + row * 105;
  const touchedLines = stride => new Set(Array.from({ length: numbers }, (_, index) => index)
    .filter(index => index % stride === 0)
    .map(index => Math.floor(index / perLine)));
  const steps = [1, 4, 8, 32];
  expect('15', [...touchedLines(8)].join() === [...touchedLines(4)].join(),
    'шаги 4 и 8 читают одни и те же линии кэша', touchedLines(4).size, touchedLines(8).size);
  return frame(
    `Схема: ${numbers} числа long по 8 байт`,
    // Every picture adds one stride
    steps.map((stride, row) => {
      const lines = touchedLines(stride);
      const reads = Math.ceil(numbers / stride);
      const same = stride === 8 ? ', тех же, что при шаге 4' : '';
      const lineWord = plural(lines.size, 'линии', 'линий', 'линий');
      return step(
        row || undefined,
        text(50, top(row) + 37, `шаг ${stride}`, { size: 42, weight: 700 }),
        Array.from({ length: numbers }, (_, index) => {
          const read = index % stride === 0;
          const touched = lines.has(Math.floor(index / perLine));
          return rect(x(index), top(row), pitch - 1.5, 46, read ? C.blue : touched ? C.blueBg : C.grid);
        }),
        text(
          250,
          top(row) + 86,
          `читаем ${reads} ${plural(reads, 'число', 'числа', 'чисел')} из ${lines.size} ${lineWord}${same}`,
          { size: 34 },
        ),
      );
    }),
    legend(250, top(steps.length) + 28, [
      [C.blue, 'прочитано'],
      // A colour appears in the key together with the first row that uses it
      [C.blueBg, 'в тех же линиях', steps.indexOf(4)],
      [C.grid, 'линия не нужна', steps.indexOf(32)],
    ], { step: 440 }),
  );
};

// The time of a pass of the large array in milliseconds: all longs with one sum, with four sums and every eighth long.
// The probe of the caches measured all three in one run.
function fullPasses() {
  const row = probeLookup('extra/cache-probe.txt');
  const title = 'sums of all longs of an array of 64 KB and of an array of 100 million longs';
  const [one, four, eighth] = ['1 sum', '4 sums', '1 sum, every eighth long']
    .map(name => row(title, `100M longs, ${name}`).ms);
  return { one, four, eighth };
}

charts['25-step-one-sums'] = () => {
  const { one, four, eighth } = fullPasses();
  expect('25', one / four > 1.8 && one / four < 2.2,
    'цикл с четырьмя суммами проходит массив в 1,8–2,2 раза быстрее цикла с одной', one, four);
  expect('25', Math.abs(four / eighth - 1) < 0.1,
    'четыре суммы по всем числам и шаг 8 различаются по времени меньше чем на 10 %', four, eighth);
  return frame(
    `Проход по long[] на 100 млн чисел. Проба make probe-cache, ${machine()}`,
    hbars({
      digits: 1,
      unit: 'мс',
      x0: GOLDEN_X,
      step: 88,
      thick: 60,
      rows: [
        { label: 'одна сумма', value: one, color: C.dark },
        { label: 'четыре суммы', value: four, color: C.blue, step: 1 },
        { label: 'шаг 8, одна сумма', value: eighth, color: C.bar },
      ],
    }),
  );
};

// The recorded time of one pass of the loop at the given array size, in nanoseconds
const vectorSum = (loop, size) => jmhIn('extra/VectorSums.json', 'VectorSumBench', loop, { size });

charts['31-vector-sums'] = () => {
  const [one, oneVector, two, twoVector, fourVector] =
    ['oneSum', 'oneVectorSum', 'twoSums', 'twoVectorSums', 'fourVectorSums']
      .map(loop => vectorSum(loop, CACHE_LONGS) / 1e3);
  const apart = Math.max(one, oneVector) / Math.min(one, oneVector);
  expect('31', apart < 1.15,
    'на 4000 числах времена одной векторной и одной обычной суммы различаются меньше чем в 1,15 раза',
    `отношение ${ru(apart, 3)}`, one, oneVector);
  for (const [kind, single, double] of [['обычный', one, two], ['векторный', oneVector, twoVector]]) {
    expect('31', single / double > 1.8 && single / double < 2.2,
      `вторая независимая сумма ускоряет ${kind} проход 4000 чисел в 1,8–2,2 раза`, single, double);
  }
  expect('31', twoVector / fourVector > 1.7 && twoVector / fourVector < 2.2,
    'четыре векторные суммы проходят 4000 чисел в 1,7–2,2 раза быстрее двух', twoVector, fourVector);
  return frame(
    `Проход по long[] на ${CACHE_LONGS} чисел. JMH, ${jdkIn('extra/VectorSums.json')}, ${machine()}`,
    hbars({
      digits: 2,
      unit: 'мкс',
      x0: GOLDEN_X,
      step: 71,
      thick: 48,
      rows: [
        { label: 'одна сумма', value: one, color: C.dark },
        { label: 'одна векторная сумма', value: oneVector, color: C.blue },
        { label: 'две суммы', value: two, color: C.dark },
        { label: 'две векторные суммы', value: twoVector, color: C.blue },
        { label: 'четыре векторные суммы', value: fourVector, color: C.blue },
      ],
    }),
  );
};

// The time per read or per block of a probe row, computed from its total time: the time of a pass, or of the series of
// 1024 passes over the array of 64 KB in the sums.
// The row must be given in the expected unit and its two columns must agree: the total time divided by the number of
// reads made in it is the printed time per read, up to the rounding of both columns.
function perRead(row, reads, name, unit = 'read') {
  if (row.unit !== unit) throw new Error(`${name}: время дано не на ${unit === 'read' ? 'чтение' : 'блок'}`);
  // An array of no blocks gives 0 or NaN here, and the comparison below would pass any time
  if (!(reads > 0)) throw new Error(`${name}: в строке нет ни одного чтения или блока`);
  const fromPass = row.ms * 1e6 / reads;
  const rounding = row.nsStep / 2 + row.msStep / 2 * 1e6 / reads;
  if (!(row.ms > 0 && row.ns > 0) || Math.abs(fromPass - row.ns) > rounding + 1e-9) {
    throw new Error(`${name}: время ${unit === 'read' ? 'чтения' : 'блока'} ${row.ns} нс и общее время ${row.ms} мс`
      + ' не сходятся');
  }
  return fromPass;
}

// The reads of a pass of a chase in CacheProbe: the pass goes around a cycle of the given number of reads as many whole
// times as make about 30 million reads, and at least once
const chaseReads = reads => reads * Math.max(1, Math.floor(30e6 / reads));

// The number of reads or blocks that a row of a record of a probe divides its total time by, as the report
// functions of CacheProbe and StrideProbe count them, with the unit of the row. A row that the rules do not know gives
// null.
// CacheProbe: a row per block divides by all the blocks of 128 bytes of the array of 100 million longs, whatever part
// of them its loop reads. The rules name every row per read exactly: a chase goes around a cycle of blocks as many
// whole times as make about 30 million reads, the sums read every long of the array or every eighth long of the large
// one, and the parallel chains make 6 million reads together.
// StrideProbe: the blocks that a pass over the whole array from its start would touch, whatever the bounds of its
// loop: every block for a step of up to one block and one block per read for a longer step. The chase makes one read
// per step. The array has 100 million longs or the size that its group names.
function probeCount(path, title, name, unit) {
  if (path.endsWith('stride-probe.txt')) {
    const megabytes = title.match(/^array of (\d+) MB$/)?.[1];
    const longs = megabytes ? megabytes * 2 ** 20 / 8 : MEMORY_LONGS;
    const chase = name.match(/^step (\d+) B$/);
    if (title === 'dependent reads, every read waits for the previous one') {
      return chase ? { unit: 'read', count: Math.ceil(longs / (chase[1] / 8)) } : null;
    }
    const step = name.match(/^(\d+) B\b/)?.[1] / 8;
    if (!step) return null;
    return { unit: 'block', count: step <= LINE_LONGS ? longs / LINE_LONGS : Math.ceil(longs / step) };
  }
  if (unit === 'block') return { unit, count: MEMORY_LONGS / LINE_LONGS };
  const blocks = title === 'dependent reads over a random cycle of 128-byte blocks, by the size of the array'
    ? name.match(/^(\d+) (KB|MB)$/)?.slice(1).reduce((count, size) => count * (size === 'KB' ? 2 ** 10 : 2 ** 20))
      / LINE_BYTES
    : title === 'random cycle over 4 MB, what follows the first read of a block'
      ? (name === 'one read per block' ? 1 : /^then a read at \+\d+ B$/.test(name) ? 2 : NaN) * 4 * 2 ** 20 / LINE_BYTES
      : null;
  if (blocks !== null) return Number.isInteger(blocks) ? { unit: 'read', count: chaseReads(blocks) } : null;
  if (title === 'sums of all longs of an array of 64 KB and of an array of 100 million longs') {
    const loops = Object.values(SUM_LOOPS);
    const count = name === '100M longs, 1 sum, every eighth long' ? MEMORY_LONGS / 8
      : loops.some(loop => name === `64 KB, ${loop}`) ? 8192 * 1024
        : loops.some(loop => name === `100M longs, ${loop}`) ? MEMORY_LONGS : null;
    return count === null ? null : { unit: 'read', count };
  }
  if (title === 'chains of dependent reads at once over a random cycle of 128-byte blocks of 100 million longs') {
    const chains = Number(name.match(/^(\d+) chains$/)?.[1]);
    return chains ? { unit: 'read', count: Math.floor(6e6 / chains) * chains } : null;
  }
  return null;
}

// Every row of the records of the probes: its time per read or per block must agree with its total time. StrideProbe
// names the size of its array in the first line, and CacheProbe names it in the titles of its groups.
// The checks of the claims divide only the rows that they take, so a row that no claim divides is checked here.
function probeDivisions() {
  const [header] = lines('extra/stride-probe.txt');
  expect('probe', header.startsWith(`Array of ${MEMORY_LONGS / 1e6} million longs,`),
    `проба шагов в записи идёт по массиву на ${MEMORY_LONGS / 1e6} млн чисел`, header);
  const failed = [];
  for (const path of ['extra/cache-probe.txt', 'extra/stride-probe.txt', 'extra/asm-sums-log.txt']) {
    for (const [title, rows] of probeGroups(path)) {
      for (const [name, row] of rows) {
        const expected = probeCount(path, title, name, row.unit);
        try {
          if (expected === null) throw new Error(`${path}, ${name}: число чтений или блоков строки неизвестно`);
          perRead(row, expected.count, `${path}, ${name}`, expected.unit);
        } catch (error) {
          failed.push(error.message);
        }
      }
    }
  }
  expect('probe', failed.length === 0, 'в каждой строке записей проб время на чтение или блок сходится с общим'
    + ' временем', ...failed);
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

// The time per element for every variant of the sum, on the small and on the large array.
// The file is the recorded output of the probe or the output of the run that printed the machine code of the loops.
// The small array has 8192 longs and a pass over it is repeated 1024 times. The large array has 100 million longs.
function sums(path = 'extra/cache-probe.txt') {
  const row = probeLookup(path);
  const title = 'sums of all longs of an array of 64 KB and of an array of 100 million longs';
  const read = (size, reads) => Object.fromEntries(Object.entries(SUM_LOOPS).map(([key, loop]) => {
    const name = `${size}, ${loop}`;
    return [key, perRead(row(title, name), reads, name)];
  }));
  return { small: read('64 KB', 8192 * 1024), large: read('100M longs', MEMORY_LONGS) };
}

// The relations between the loops of the sums that the slides and RESEARCH.md state.
// They must hold in the recorded output of the probe and in the run that printed the machine code of the loops.
function sumClaims(path, run) {
  const within = (a, b, share) => Math.abs(a / b - 1) < share;
  const sum = sums(path);
  const places = [sum.small, sum.large];
  const percent = 100 * SUM_SHARE;
  expect('sums', places.every(place => within(place.pair, place.one, SUM_SHARE)),
    `${run} одна сумма с одним и с двумя элементами за итерацию различается меньше чем на ${percent} %`,
    ...places.flatMap(place => [place.one, place.pair]));
  expect('sums', places.every(place => within(place.xorOutside, place.pair, SUM_SHARE)),
    `${run} xor вне суммы меняет время на элемент меньше чем на ${percent} %`,
    ...places.flatMap(place => [place.pair, place.xorOutside]));
  const longer = places.map(place => place.xorInside / place.pair);
  expect('sums', longer.every(value => value > 1.8 && value < 2.2),
    `${run} с xor внутри суммы проход в 1,8–2,2 раза дольше`, ...longer);
  const gain = places.map(place => place.pair / place.two);
  expect('sums', gain.every(value => value > 1.7 && value < 2.2),
    `${run} две независимые суммы при тех же чтениях идут в 1,7–2,2 раза быстрее одной`, ...gain);
  const { two, four, eight } = sum.large;
  expect('sums', four <= two && eight <= two, `${run} на 100 млн чисел четыре и восемь сумм не медленнее двух`,
    two, four, eight);
  expect('sums', within(eight, four, 0.05),
    `${run} на 100 млн чисел времена четырёх и восьми сумм различаются меньше чем на 5 %`, four, eight);
  expect('sums', sum.small.four < sum.small.two && sum.small.eight < sum.small.two,
    `${run} на 64 КБ четыре и восемь сумм быстрее двух`, sum.small.two, sum.small.four, sum.small.eight);
  expect('sums', sum.small.four < four && sum.small.eight < eight,
    `${run} четыре и восемь сумм на 64 КБ быстрее, чем на 100 млн чисел`, sum.small.four, four, sum.small.eight, eight);
  const single = ['one', 'pair', 'xorOutside', 'xorInside'];
  expect('sums', single.every(loop => within(sum.large[loop], sum.small[loop], SUM_SHARE)),
    `${run} у циклов с одной суммой время на 64 КБ и на 100 млн чисел различается меньше чем на ${percent} %`,
    ...single.flatMap(loop => [sum.small[loop], sum.large[loop]]));
}

const CHAIN_COUNTS = [1, 4, 8, 16, 32, 48];

// The time per read when several chains of dependent reads go at once, by the number of chains.
// All the chains together make 6 million reads per pass.
function parallelChains() {
  const row = probeLookup('extra/cache-probe.txt');
  const title = 'chains of dependent reads at once over a random cycle of 128-byte blocks of 100 million longs';
  return CHAIN_COUNTS.map(count => {
    const name = `${count} chains`;
    return perRead(row(title, name), Math.floor(6e6 / count) * count, name);
  });
}

// Four chains read four times as fast as one within 5 %. The claim is about the speed, so the bound applies to the
// ratio of the speeds and not to the ratio of the times per read.
const fourTimesFaster = ([one, four]) => Math.abs(one / (4 * four) - 1) < 0.05;

// What a chain of dependent reads is: one chain waits for every read, four chains read at the same time
charts['28-chains-idea'] = () => {
  const ns = parallelChains();
  expect('28', fourTimesFaster(ns), 'четыре цепочки читают вчетверо быстрее одной, в пределах 5 %', ns[0], ns[1]);
  const row = (y, color, height) => [0, 1, 2, 3].map(k => [
    rect(60 + k * 320, y, 280, height, color, { radius: 10 }),
    text(200 + k * 320, y + height / 2 + 12, 'чтение', { size: 32, weight: 700, anchor: 'middle', fill: '#fff' }),
    k < 3 ? arrow(342 + k * 320, y + height / 2, 378 + k * 320, y + height / 2, C.ink, 4) : [],
  ]);
  return frame(
    'Схема: чтения разных цепочек друг друга не ждут',
    text(60, 170, '1 цепочка: следующее чтение ждёт предыдущего', { size: 38, weight: 700 }),
    row(200, C.dark, 60),
    text(1380, 244, '4 чтения', { size: 40, weight: 700 }),
    step(
      1,
      text(60, 336, '4 цепочки: чтения идут одновременно', { size: 38, weight: 700 }),
      [0, 1, 2, 3].map(chain => row(364 + chain * 62, C.blue, 50)),
      text(1380, 496, '16 чтений', { size: 40, weight: 700, fill: C.blue }),
    ),
    arrow(60, 640, 1340, 640, C.bar, 4),
    text(700, 682, 'время', { size: 30, fill: C.muted, anchor: 'middle' }),
  );
};

charts['17-parallel-chains'] = () => {
  const ns = parallelChains();
  const [one, four, , , thirtyTwo, fortyEight] = ns;
  expect('17', fourTimesFaster(ns), 'четыре цепочки читают вчетверо быстрее одной, в пределах 5 %', one, four);
  const faster = ns.slice(1, 5).every((value, i) => value < ns[i]);
  expect('17', faster, 'до 32 цепочек время на чтение уменьшается с ростом их числа', ...ns.slice(0, 5));
  const level = Math.abs(fortyEight / thirtyTwo - 1) < CHAINS_LEVEL;
  expect('17', level, `лучшие времена 32 и 48 цепочек различаются меньше чем на ${100 * CHAINS_LEVEL} %`, thirtyTwo,
    fortyEight);
  const independentName = 'independent reads';
  // The call fails when the time of a pass and the time per block of this row disagree
  perRead(
    probeLookup('extra/cache-probe.txt')(
      'one read of every 128-byte block in random order, no address depends on a value of the array',
      independentName),
    // One read of every 128-byte block of 100 million longs
    MEMORY_LONGS / LINE_LONGS,
    independentName,
    'block',
  );
  // Reads per microsecond
  const rate = ns.map(value => 1000 / value);
  return frame(
    `Цепочки зависимых чтений, 100 млн чисел, ${machine()}`,
    unitLabel(80, 118, 'чтений в микросекунду'),
    line(80, 160, 140, 160, C.red, { width: 7 }),
    text(160, 170, 'прогноз: скорость одной цепочки × их число', { size: 32 }),
    vbars({
      digits: 0,
      valueAtBar: true,
      top: 170,
      base: 377,
      bars: CHAIN_COUNTS.map((count, i) => ({
        label: `${count} ${plural(count, 'цепочка', 'цепочки', 'цепочек')}`,
        value: rate[i],
        mark: rate[0] * count,
        color: count === 32 ? C.blue : C.bar,
      })),
    }),
    notes(
      487,
      [`1 цепочка: одно чтение за ${short(one)} нс`, { size: 34 }],
      [`32 цепочки: одно чтение каждые ${short(thirtyTwo)} нс`, { size: 34 }],
    ),
  );
};

charts['16-what-limits-the-step'] = () => {
  const cacheLongs = CACHE_LONGS;
  const memoryLongs = MEMORY_LONGS;
  const steps = [1, 2, 4, 8];
  // The time of a pass divided by the number of lines of 128 bytes in the array
  const perLine = (size, step) => jmh('StrideBench', `stride${step}`, { size }) / (size / LINE_LONGS);
  const cache = steps.map(step => perLine(cacheLongs, step));
  const memory = steps.map(step => perLine(memoryLongs, step));
  const ratio = steps.map((_, i) => memory[i] / cache[i]);
  const halved = steps.slice(1).map((_, i) => cache[i] / cache[i + 1]);
  expect('16', halved.every(gain => gain > 1.7 && gain < 2.3),
    'на 4000 числах каждое удвоение шага до 8 сокращает время в 1,7–2,3 раза', ...halved);
  const close = value => value > 0.8 && value < 1.2;
  expect('16', close(ratio[0]) && close(ratio[1]),
    'на шагах 1 и 2 время на 128 байт на 100 млн чисел и на 4000 числах различается меньше чем на 20 %', ...ratio);
  expect('16', ratio[2] > 1 && ratio[3] > 1,
    'на шагах 4 и 8 время на 128 байт на 100 млн чисел больше, чем на 4000 числах', ...ratio);
  sumClaims('extra/cache-probe.txt', 'в записи пробы');
  const sum = sums();
  const stepOne = [cache[0] / LINE_LONGS, memory[0] / LINE_LONGS];
  const probeOne = [sum.small.one, sum.large.one];
  expect('16', stepOne.every((value, i) => Math.abs(value / probeOne[i] - 1) < 0.1),
    'время на элемент у шага 1 в JMH и у одной суммы в пробе различается меньше чем на 10 %', ...stepOne, ...probeOne);
  const lineClaim = 'на 100 млн чисел четыре суммы и шаги 4 и 8 различаются по времени на 128 байт меньше чем на 10 %';
  const sumLine = sum.large.four * LINE_LONGS;
  expect('16', [memory[2], memory[3]].every(step => Math.abs(sumLine / step - 1) < 0.1), lineClaim,
    sumLine, memory[2], memory[3]);
  return frame(
    `Время прохода на линию кэша (128 байт), нс. JMH, ${jdk('StrideBench')}, ${machine()}`,
    legend(60, 150, [[C.blue, '4000 чисел: массив в кэше L1'], [C.dark, '100 млн чисел: массив в памяти']],
      { step: 640 }),
    groupedBars({
      digits: 2,
      unit: 'нс',
      top: 230,
      base: 380,
      groups: steps.map((step, i) => ({
        label: `шаг ${step}`,
        bars: [{ value: cache[i], color: C.blue }, { value: memory[i], color: C.dark }],
      })),
    }),
  );
};

charts['18-node-constant'] = () => {
  const [header] = lines('node/constant.txt');
  expect('18', header.startsWith('MASK=0,'), 'в замере фича выключена: MASK=0', header);
  expect('18', header.includes(', массив на 1000000 элементов,'),
    'время прохода в записи снято на массиве из миллиона элементов', header);
  const ms = label => node('constant', label) / 1e6;
  const param = ms('значение из параметра');
  const constant = ms('значение из const');
  const literal = ms('литерал 0 в коде');
  const empty = ms('пустой цикл');
  const [exactParam, exactLiteral, exactEmpty] = [param, literal, empty].map(msHundredths);
  expect('18', exactLiteral * 10 > exactEmpty * 13,
    'с нулём в коде время прохода превышает время пустого цикла более чем в 1,3 раза', literal, empty);
  const fasterClaim = 'с нулём в коде проход быстрее, чем с параметром, но занимает больше 60 % его времени';
  expect('18', exactLiteral < exactParam && exactLiteral * 10 > exactParam * 6, fasterClaim, literal, param);
  return frame(
    `Маска 0: фича выключена. Проход по 1 млн элементов. ${nodeVersion()}, ${machine()}`,
    hbars({
      digits: 2,
      unit: 'мс',
      x0: GOLDEN_X,
      step: 88,
      thick: 58,
      rows: [
        { label: 'маска — параметр m', value: param, color: C.dark },
        { label: 'маска — const MASK', value: constant, color: C.blue, step: 1 },
        { label: '0 прямо в коде', value: literal, color: C.red, step: 1 },
        { label: 'пустой цикл: s ^= 0', value: empty, color: C.bar, step: 2 },
      ],
    }),
  );
};

// The states of the load site of arr[i].x as V8 logged them: the symbol after the arrow of every line of a section.
// The number of shapes and the flag of V8, when it is given, name the section of the record.
function cacheStates(kinds, flag) {
  const path = 'extra/howto-node-ic.txt';
  const rows = lines(path);
  const heading = `форм объектов: ${kinds}${flag ? `, ${flag}` : ''}`;
  const start = rows.indexOf(heading);
  if (start < 0) throw new Error(`Нет раздела «${heading}» в ${RESULTS}/${path}. Перемерьте: ${targetOf(path)}`);
  const states = [];
  for (const row of rows.slice(start + 1)) {
    const match = row.match(/^ {2}arr\[i\]\.x: (\S) -> (\S)$/);
    if (!match) break;
    states.push(match[2]);
  }
  return states.join('');
}

// The flag of V8 that raises the limit of shapes per load site from four to five
const LIMIT_FLAG = '--max-valid-polymorphic-map-count=5';
// The heading that node/shapes.js prints before its runs with this flag
const RAISED_LIMIT = `С флагом ${LIMIT_FLAG}`;
// A time in whole hundredths of a nanosecond.
// The scripts print times with two decimals, and whole numbers keep the comparisons exact at their thresholds.
const hundredths = ns => Math.round(ns * 100);
// The same for a time in milliseconds
const msHundredths = ms => hundredths(ms * 1e6);
// Whether two whole times differ by less than a percentage of the shorter one
const within = ([a, b], percent) => Math.max(a, b) * 100 < Math.min(a, b) * (100 + percent);
// The number of objects in the array of node/shapes.js
const SHAPES_SAMPLE = 1000;
// The time per object that node/shapes.js printed for a number of shapes, in nanoseconds
const shapesNs = (shapes, section = 'Суммируем') => node('shapes', `форм объектов: ${shapes}`, section);
// Nanoseconds per object for five and six shapes with the V8 limit raised to five
const raisedNs = () => [5, 6].map(shapes => shapesNs(shapes, RAISED_LIMIT));
// The time per object that node/shapes-real.js printed for a variant, in nanoseconds
const realShapesNs = variant => node('shapes-real', variant);
// The number of objects in the array of node/shapes-real.js
const REAL_SAMPLE = 1000;

charts['19-node-shapes'] = () => {
  const header = lines('node/shapes.txt')[0];
  expect('19', header.startsWith(`Суммируем x у ${SHAPES_SAMPLE} объектов`),
    `в замере складывают значения поля x у ${SHAPES_SAMPLE} объектов`, header);
  const [one, four, five, eight] = [1, 4, 5, 8].map(shapes => {
    const ns = shapesNs(shapes);
    const label = `${shapes} ${plural(shapes, 'форма', 'формы', 'форм')}`;
    return { label, ns, hundredths: hundredths(ns) };
  });
  const timed = variant => `${variant.label}: ${ru(variant.ns, 2)} нс на объект`;
  expect('19', one.hundredths < four.hundredths, 'с 4 формами обход дольше, чем с одной', timed(one), timed(four));
  expect('19', five.hundredths * 2 > four.hundredths * 3,
    'при переходе от 4 форм к 5 время обхода превышает 150 % исходного', timed(four), timed(five));
  expect('19', Math.abs(eight.hundredths - five.hundredths) * 10 < five.hundredths,
    'при переходе от 5 форм к 8 время обхода меняется меньше чем на 10 %', timed(five), timed(eight));

  // 1 is monomorphic, P is polymorphic and N is megamorphic
  expect('19', cacheStates(4) === '1PPP' && cacheStates(8) === '1PPPNNNN',
    'с 4 формами место чтения остаётся полиморфным, а с 8 на пятой форме становится мегаморфным',
    cacheStates(4), cacheStates(8));
  expectMeasuredNode('19', lines('extra/howto-node-ic.txt')[0],
    'состояния места чтения записаны той же версией Node.js');

  // The bars of the control share the scale and the baseline of the other bars, so their heights can be compared
  const raised = raisedLimitClaims();
  const scale = Math.max(one.ns, four.ns, five.ns, eight.ns, ...raised);
  const base = 475;
  // The left and the right bound of the area of the control bars
  const control = [940, 1500];
  const [askFour, askFive, askEight] = [1, 3, 5];
  return frame(
    `Сумма полей arr[i].x у ${SHAPES_SAMPLE} объектов, время на объект. ${nodeVersion()}, ${machine()}`,
    vbars({
      digits: 2,
      unit: 'нс',
      x0: 40,
      x1: 860,
      base,
      share: 0.5,
      scale,
      bars: [
        { label: one.label, value: one.ns, color: C.blue },
        { label: four.label, value: four.ns, color: C.dark, askStep: askFour, step: askFour + 1 },
        { label: five.label, value: five.ns, color: C.red, askStep: askFive, step: askFive + 1 },
        { label: eight.label, value: eight.ns, color: C.red, askStep: askEight, step: askEight + 1 },
      ],
    }),
    // The chart shows the first shape on opening and reveals the other shapes with their questions
    text(940, 250, 'Объекты в массиве:', { size: 38 }),
    text(940, 312, '{ x, y }', { size: 44, weight: 700, mono: true, fill: C.blue }),
    step(
      askFour,
      text(1240, 312, '{ y, x }', { size: 44, weight: 700, mono: true }),
      text(940, 368, '{ x, z }', { size: 44, weight: 700, mono: true }),
      text(1240, 368, '{ z, x }', { size: 44, weight: 700, mono: true }),
      text(940, 526, 'Другой порядок или набор полей —', { size: 32, fill: C.muted }),
      text(940, 564, 'другая форма', { size: 32, fill: C.muted }),
    ),
    step(askFive, text(940, 424, '{ a, x }', { size: 44, weight: 700, mono: true, fill: C.red })),
    step(
      askEight,
      text(1240, 424, '{ x, a }', { size: 44, weight: 700, mono: true, fill: C.red }),
      text(940, 480, '{ b, x }', { size: 44, weight: 700, mono: true, fill: C.red }),
      text(1240, 480, '{ x, b }', { size: 44, weight: 700, mono: true, fill: C.red }),
    ),
    step(
      askEight + 2,
      // The bars of the control take the place of the shapes
      rect(900, 200, 700, 376, '#fff'),
      vbars({
        digits: 2,
        unit: 'нс',
        x0: control[0],
        x1: control[1],
        base,
        share: 0.5,
        scale,
        bars: [
          { label: '5 форм', value: raised[0], color: C.dark },
          { label: '6 форм', value: raised[1], color: C.red },
        ],
      }),
      text((control[0] + control[1]) / 2, base + 90, `контроль: порог подняли до ${LIMIT_FLAG.split('=')[1]} флагом`,
        { size: 32, anchor: 'middle', fill: C.muted }),
      text((control[0] + control[1]) / 2, base + 130, LIMIT_FLAG,
        { size: 30, anchor: 'middle', fill: C.muted, mono: true }),
    ),
  );
};

// Checks the control with the V8 limit raised to five shapes. Returns its times per object for five and for six shapes.
function raisedLimitClaims() {
  const raised = raisedNs();
  const four = shapesNs(4);
  const [raisedFive, raisedSix, defaultFour] = [...raised, four].map(hundredths);
  expect('19', Math.abs(raisedFive - defaultFour) * 100 < defaultFour * 15,
    'время на объект при 5 формах и пороге V8 в 5 форм отличается от времени при 4 формах и пороге по умолчанию'
      + ' меньше чем на 15 %',
    `${ru(raised[0], 2)} нс с порогом 5`, `${ru(four, 2)} нс по умолчанию`);
  expect('19', raisedSix * 2 > raisedFive * 3,
    'с порогом V8 в 5 форм при переходе от 5 форм к 6 время на объект превышает 150 % исходного',
    `${ru(raised[1], 2)} нс при шести формах`, `${ru(raised[0], 2)} нс при пяти`);

  // With the raised limit the load site stays polymorphic at the fifth shape and gets megamorphic at the sixth
  for (const [shapes, states] of [[5, '1PPPP'], [6, '1PPPPN']]) {
    const logged = cacheStates(shapes, LIMIT_FLAG);
    expect('19', logged === states,
      `с порогом V8 в 5 форм состояния места чтения при ${shapes} формах объектов: ${states}`, logged);
  }
  return raised;
}

charts['24-node-shapes-real'] = () => {
  const ns = realShapesNs;
  const variants = ['все поля заданы сразу', 'поле не задано сразу', 'поле удалено через delete'];
  const values = variants.map(ns);
  const [whole, without, deleted] = values.map(hundredths);
  expect('24', deleted * 2 > whole * 3, 'после delete время обхода выросло более чем в 1,5 раза', values[2], values[0]);
  expect('24', deleted * 2 > without * 3,
    'время обхода после delete превышает 150 % времени обхода массива, где половину объектов создали без b',
    values[2], values[1]);

  // Two variants leave every second object without b
  const half = REAL_SAMPLE / 2;
  const header = lines('node/shapes-real.txt')[0];
  expect('24', header.startsWith(`Суммируем a у ${REAL_SAMPLE} объектов`),
    `в замере складывают значения поля a у ${REAL_SAMPLE} объектов`,
    header);

  const counts = variants.map(dictionaryCounts);
  expectMeasuredNode('24', lines('extra/howto-node-dictionary.txt')[0],
    'режим словаря проверен той же версией Node.js, что и замеры');
  expect('24', counts.join('; ') === `0,0,0; 0,0,${half}; ${half},${half},${half}`,
    `в режиме словаря все ${half} объектов после delete и только они. В первом варианте b есть у всех объектов,`
      + ` а в каждом из двух последних b нет у ${half}`,
    ...variants.map((label, i) =>
      `${label}: в режиме словаря ${counts[i][0]}, из них без b ${counts[i][1]}, всего без b ${counts[i][2]}`));

  const width = i => 330 * values[i] / Math.max(...values);
  return frame(
    `Суммирование полей arr[i].a у ${REAL_SAMPLE} объектов, нс на объект. ${nodeVersion()}, ${machine()}`,
    // Every row has the code that makes the objects, what the code does and the time per object.
    // The first row is on the first picture, and each of the other two rows appears at its own click.
    [
      ['o = { a: i, b: 1, c: undefined }', 'все поля заданы сразу', C.blue],
      ['o = i % 2 ? { a: i, c: undefined } : { a: i, b: 1, c: undefined }', 'у каждого второго b нет с самого начала',
        C.dark],
      ['o = { a: i, b: 1, c: undefined };  if (i % 2) delete o.b', 'у каждого второго b удалено', C.red],
    ].map(([code, what, color], i) => {
      const y = 160 + i * 133;
      return step(
        i || undefined,
        text(60, y + 30, code, { size: 26, weight: 700, mono: true }),
        text(60, y + 76, what, { size: 32, fill: C.muted }),
        rect(1110, y, width(i), 84, color),
        text(1110 + width(i) + 16, y + 58, `${ru(values[i], 2)} нс`, { size: 42, weight: 700 }),
      );
    }),
  );
};

// Reads the three counts that node/howto-dictionary.js prints for this variant
const dictionaryCounts = variant => recordCounts(
  'extra/howto-node-dictionary.txt', variant, `в режиме словаря N из ${REAL_SAMPLE}, из них без b N, всего без b N`);

charts['20-node-branch'] = () => {
  const header = lines('node/branch.txt')[0];
  expect('20', header.startsWith('1 млн чисел '), 'в опыте Node.js 1 млн чисел', header);
  const java = [false, true].map(sorted => branchBench('sumIfLarge', sorted) / 1e6);
  const ms = label => node('branch', label) / 1e6;
  const branch = [ms('случайный, с if'), ms('отсортированный, с if')];
  const branchless = [ms('случайный, без if'), ms('отсортированный, без if')];
  expect('20', branch[0] > branch[1] * 2, 'в Node сортировка ускоряет цикл с условием больше чем вдвое', ...branch);
  const unaffected = within(branchless.map(msHundredths), NODE_SPREAD_PERCENT);
  const unaffectedClaim = `в Node без if времена на двух порядках данных различаются меньше чем на ${
    NODE_SPREAD_PERCENT} %`;
  expect('20', unaffected, unaffectedClaim, ...branchless);
  expectNoGainFromSorting('20', 'в Java', java);
  const group = (label, values, step) => ({ label, bars: orderPair(values), step });
  // The Java result on sorted data answers the vote, so a click of its own reveals it
  const javaBars = orderPair(java).map((bar, i) => ({ ...bar, step: i || undefined }));
  return frame(
    `1 млн чисел. Java: JMH, ${nodeVersion()}: лучший из 15. Сравниваем порядки данных`,
    legend(60, 150, ORDER_LEGEND, { step: 420 }),
    unitLabel(1560, 150, 'время прохода', 'end'),
    groupedBars({
      digits: 2,
      unit: 'мс',
      top: 240,
      base: 478,
      groups: [
        { label: 'Java', bars: javaBars },
        group('Node.js, if', branch, 2),
        group('Node.js, без if', branchless, 3),
      ],
    }),
  );
};

// The number of objects that node/howto-young.js samples
const YOUNG_SAMPLE = 10000;
// The size of each semi-space of the large young generation of node/locality.js and node/howto-young.js, in megabytes
const NODE_SEMI_SPACE_MB = 512;
// The counts that node/howto-young.js reports for the default settings and for a semi-space of 512 MB.
// A pair holds the numbers of sampled objects in the young generation: after the sort and after the young collection.
function nodeYoung() {
  const form = `в молодом поколении после сортировки N из ${YOUNG_SAMPLE}, после сборки N из ${YOUNG_SAMPLE}`;
  return ['настройки по умолчанию', `semi-space ${NODE_SEMI_SPACE_MB} МБ`]
    .map(label => recordCounts('extra/howto-node-young.txt', label, form));
}

// The counts on the record line that starts with a label. N in the form of the line stands for a count.
// When no line has this form, the error shows the line with the label if the record holds one.
function recordCounts(path, label, form) {
  const rows = lines(path);
  const pattern = new RegExp(`^${label} +${form.replaceAll('N', '(\\d+)')}$`);
  const found = rows.map(row => row.match(pattern)).find(Boolean);
  if (!found) {
    const row = rows.find(each => each.startsWith(label));
    throw new Error(`В results/${path} нет строки «${label} ${form}»${row ? `, есть «${row}»` : ''}.`
      + ` Перезапишите: ${targetOf(path)}`);
  }
  return found.slice(1).map(Number);
}

charts['21-node-gc'] = () => {
  const defaults = 'Настройки по умолчанию';
  const young = 'Молодое поколение увеличено';
  // The slide names the flags of the large young generation
  const youngFlags = `${young}: --min-semi-space-size=${NODE_SEMI_SPACE_MB}`
    + ` --max-semi-space-size=${NODE_SEMI_SPACE_MB}`;
  const youngHeading = lines('node/locality.txt').find(row => row.startsWith(young));
  expect('21', youngHeading === youngFlags,
    `в опыте Node.js у большого молодого поколения semi-space ${NODE_SEMI_SPACE_MB} МБ`,
    youngHeading ?? `нет строки «${young}»`);
  const ms = (label, section) => nodePassMs('21', label, section);
  const group = (label, section, step) => ({
    label,
    step,
    bars: [
      { value: ms('объекты в порядке создания', section), color: C.dark },
      { value: ms('объекты после сортировки', section), color: C.red },
      { value: ms('после сборки мусора', section), color: C.green },
    ],
  });
  const groups = [
    group('по умолчанию', defaults),
    group('большое молодое поколение', young, 1),
  ];
  const [oldBefore, oldAfter] = [groups[0].bars[1].value, groups[0].bars[2].value];
  const [youngBefore, youngAfter] = [groups[1].bars[1].value, groups[1].bars[2].value];
  const youngCreated = groups[1].bars[0].value;
  expect('21', Math.abs(msHundredths(youngAfter) - msHundredths(youngCreated)) * 5 < msHundredths(youngCreated),
    'с большим молодым поколением после сборки и в порядке создания времена различаются меньше чем на 20 %',
    youngAfter, youngCreated);
  expect(
    '21',
    youngAfter < youngBefore / 2,
    'с большим молодым поколением обход после сборки больше чем вдвое быстрее',
    youngBefore,
    youngAfter,
  );
  expect('21', oldAfter > oldBefore / 2, 'по умолчанию время обхода после сборки больше половины времени до неё',
    oldBefore, oldAfter);

  const inYoung = nodeYoung();
  expectMeasuredNode('21', lines('extra/howto-node-young.txt')[0],
    'молодое поколение проверено той же версией Node.js, что и замеры');
  // With the large young generation a few of the sampled objects may already be old
  expect(
    '21',
    inYoung[0].join(' и ') === '0 и 0' && inYoung[1].every(count => count * 100 >= YOUNG_SAMPLE * 99),
    'объектов выборки в молодом поколении после сортировки и после сборки: с настройками по умолчанию ни одного,'
      + ' с большим молодым поколением не меньше 99 %',
    `по умолчанию ${inYoung[0].join(' и ')} из ${YOUNG_SAMPLE}`,
    `с большим молодым поколением ${inYoung[1].join(' и ')} из ${YOUNG_SAMPLE}`,
  );
  const colors = [[C.dark, 'порядок добавления'], [C.red, 'после сортировки'], [C.green, 'после сборки мусора']];
  return frame(
    `10 млн объектов. ${nodeVersion()}, ${machine()}`,
    legend(60, 140, colors, { step: 460 }),
    unitLabel(60, 92, 'время прохода'),
    groupedBars({ digits: 1, unit: 'мс', top: 230, base: 428, width: 140, groups }),
  );
};

charts['22-node-stride'] = () => {
  const steps = [1, 2, 4, 8, 16, 32, 64, 128];
  const ms = nodeStrides('100 млн чисел', steps).map(ns => ns / 1e6);
  const [near, far] = [NODE_NEAR_STRIDE, NODE_FAR_STRIDE].map(stride => ms[steps.indexOf(stride)]);
  expect('22', msHundredths(far) * 100 > msHundredths(near) * 115,
    `время шага ${NODE_FAR_STRIDE} превышает время шага ${NODE_NEAR_STRIDE} более чем в 1,15 раза`, far, near);
  return frame(
    `Int32Array на 100 млн, мс. В int 4 байта: 128 байт — шаг 32. ${nodeVersion()}, ${machine()}`,
    forecastLegend(760, 170),
    vbars({
      digits: 1,
      unit: 'мс',
      base: 583,
      bars: steps.map((step, i) => ({
        label: `шаг ${step}`,
        value: ms[i],
        mark: ms[0] / step,
        // Blue as on the chart of the strides of Java: the red mark of the forecast stays seen on the bar
        color: step === 32 ? C.blue : C.bar,
      })),
    }),
  );
};

// The opening of a block of the class answer in slides.md, whatever quotes, spaces, line breaks and other classes it
// has. HTML ignores the case of the name of an attribute, but not of the name of a class.
const ANSWER_BLOCK = /\b[Cc][Ll][Aa][Ss][Ss]\s*=\s*(?:(["'])(?:[^"']*\s)?answer(?:\s[^"']*)?\1|answer(?=[\s>]))/;

// The titles of the slides that show the measurements of the votes and the right option of each vote.
// The option follows from the measurement, and its letter is the one on the slide of the question.
function voteAnswers() {
  const big = 10000000;
  const list = (method, order) => jmh('LocalityBench', method, { size: big, order });
  const toggle = method => jmh('TogglesBench', method, { weight: 0, size: big });
  // The factor of an option, such as 4 for «Примерно в 4 раза».
  // Only the known phrases have one, as other words around a number may change its meaning.
  const factor = text => {
    if (text === 'Время одинаковое') return 1;
    if (text === 'В миллионы раз') return 1e6;
    const phrase = /^(?:(?:Тоже )?[Пп]римерно )?[Вв] (\d+)( миллион(?:а|ов)?)? раза?$/;
    const [, count, millions] = text.match(phrase) ?? [];
    return count ? Number(count) * (millions ? 1e6 : 1) : NaN;
  };
  // The one option that the measurement fits: the ratio lies within one and a half times of its factor.
  // «В миллионы раз» fits a ratio from a million to a billion.
  const fitting = (question, ratio) => {
    const options = voteOptions(question);
    const unread = options.find(option => Number.isNaN(factor(option.text)));
    if (unread) throw new Error(`«${question}»: проверке незнаком вариант «${unread.text}»`);
    const found = options.filter(option => (option.text === 'В миллионы раз' ? ratio >= 1e6 && ratio < 1e9
      : Math.abs(Math.log(ratio / factor(option.text))) <= Math.log(1.5)));
    const measured = `«${question}»: замер ${ratio.toPrecision(3)}`;
    if (found.length === 0) throw new Error(`${measured} не подтверждает ни одного варианта`);
    if (found.length > 1) {
      const letters = found.map(option => option.letter).join(' и ');
      throw new Error(`${measured} подтверждает сразу варианты ${letters}`);
    }
    return found[0].letter;
  };
  // Options «faster, the same, slower», each known by its whole text: the time must change by more than the bound
  const change = (question, ratio, bound, texts) => {
    const options = voteOptions(question);
    // An unknown option may say the opposite with the same words
    const unknown = options.find(option => !texts.includes(option.text));
    if (unknown) throw new Error(`«${question}»: проверке незнаком вариант «${unknown.text}»`);
    const wrong = texts.find(text => options.filter(option => option.text === text).length !== 1);
    if (wrong !== undefined) throw new Error(`«${question}»: вариант «${wrong}» должен стоять ровно один раз`);
    const [faster, same, slower] = texts;
    const text = ratio > bound ? slower : ratio < 1 / bound ? faster : same;
    return options.find(option => option.text === text).letter;
  };
  const inMemory = javaStrides(MEMORY_LONGS);
  const q1 = toggle('beanField') / toggle('staticFinal');
  const q3 = list('sum', 'SORTED') / list('sum', 'ALLOCATION');
  const q6 = inMemory[0] / inMemory[3];
  // One question gets an answer for each of the two runtimes, and «в разы» in its options means more than twice
  const sortedIf = (label, ratio) => `${label} — ${change('## Отсортируем числа. Ускорится ли цикл с if?', ratio, 2,
    ['Станет в разы быстрее', 'Почти не изменится', 'Станет в разы медленнее'])}`;
  const nodeBranch = ['отсортированный, с if', 'случайный, с if'].map(label => node('branch', label));
  return [
    ['## Обход списка до и после сортировки',
      change('## Список отсортировали. Что станет с его обходом?', q3, 1.25,
        ['Станет быстрее', 'Не изменится', 'Станет медленнее'])],
    ['## Шаг 1 и шаг 8 на 100 млн чисел',
      fitting('## Тот же код на 100 млн чисел: насколько быстрее?', q6)],
    ['## Цикл с if до и после сортировки',
      `${sortedIf('Java', branchBench('sumIfLarge', true) / branchBench('sumIfLarge', false))},`
        + ` ${sortedIf('Node.js', nodeBranch[0] / nodeBranch[1])}`],
    ['## Вес 0: static final и обычное поле',
      fitting('## Тот же вес в static final: насколько быстрее?', q1)],
  ];
}

// Each question title maps to the option lines parsed by voteOptions()
const votedQuestions = new Map();

// The letter and the text of every option of the slide with the given title
function voteOptions(title) {
  const rows = slidesWithoutComments().split('\n');
  const found = slideRanges().map(([start, end]) => rows.slice(start, end)).filter(slide => slide.includes(title));
  if (found.length !== 1) throw new Error(`Слайдов с заголовком «${title}»: ${found.length}`);
  const listed = found[0].filter(row => /^\s*[-*] /.test(row));
  // A line right after an item would continue its text, so the generator would check only a part of the option
  const continued = found[0].find((row, i) => i > 0 && /^\s*[-*] /.test(found[0][i - 1]) && row.trim() !== ''
    && !/^\s*[-*] /.test(row));
  if (continued !== undefined) {
    throw new Error(`На слайде «${title}» строка после варианта ответа продолжает его: «${continued}».`
      + ' Отделите список пустой строкой');
  }
  const options = listed.map(row => {
    const option = row.match(/^- \*\*([A-D])\*\* (.+)$/);
    if (!option) throw new Error(`На слайде «${title}» строка списка не вариант ответа: «${row}»`);
    return { letter: option[1], text: option[2] };
  });
  if (options.length < 2) throw new Error(`На слайде «${title}» меньше двух вариантов ответа`);
  if (new Set(options.map(option => option.letter)).size !== options.length) {
    throw new Error(`На слайде «${title}» буквы вариантов повторяются`);
  }
  votedQuestions.set(title.replace(/^## /, ''), listed);
  return options;
}

// ---------- Numbers in the slide text ----------

// Returns answers and numbered.
// The generator looks on the slides for every item of answers, a title with its answer, word for word.
// In the texts of numbered it compares only the numbers with their units.
function slideLines() {
  const list = (method, order, size) => jmh('LocalityBench', method, { size, order });
  const big = 10000000;
  const q3 = list('sum', 'SORTED', big) / list('sum', 'ALLOCATION', big);
  // The argument of the call on which V8 deoptimizes score, from the output of node/howto-deopt.js
  const trapped = lines('extra/howto-node-deopt.txt').map(row => row.match(/^call with (\d+): /)?.[1]).find(Boolean);
  const slowTrace = slowWindowTrace();

  const inCache = javaStrides(CACHE_LONGS);
  const inMemory = javaStrides(MEMORY_LONGS);
  const q5 = times(inCache[0] / inCache[3]);
  const q6 = times(inMemory[0] / inMemory[3]);
  const stepSixteenLine = '**Что видим.** Шаг 16 читает из каждых 128 байт один `long` вместо двух, а идёт даже'
    + ' медленнее шага 8.';

  const periodRow = probeLookup('extra/cache-probe.txt');
  // In the run with the period 16384 and the offset of 64 bytes CacheProbe.extra reads one long per block of 128 bytes,
  // skips the first block and the last one and once in extraPeriod blocks reads one more long, 64 bytes further
  const extraPeriod = 16384;
  // The shortest recorded period of the extra read, for comparison
  const shortPeriod = 64;
  const probe = ['never', `period ${extraPeriod}`, `period ${shortPeriod}`]
    .map(name => periodRow(PERIOD_TITLE, name).ms);
  const mainReads = Math.floor((MEMORY_LONGS - NEIGHBOUR_BYTES / 8 - LINE_LONGS - 1) / LINE_LONGS);
  const extraReads = Math.floor(mainReads / extraPeriod);

  // The fifth row uses fresh random values
  const fills = ['random', 'zeros', 'small numbers', 'address-like', 'random again']
    .map(kind => periodRow('content of the array', `${kind}, 128 B`).ms);
  // The least and the greatest time of the fills or one time when they round alike
  const fillTimes = [...new Set([Math.min(...fills), Math.max(...fills)].map(ms => ru(ms, 1)))].join('–');
  const otherArray = ['extra read at +64 B of the other array', 'no extra read']
    .map(name => periodRow('step of 128 bytes and one read every 64 iterations from another array', name).ms);

  const q4 = ['SORTED', 'ALLOCATION'].map(order => short(list('sumIfLargeBranchy', order, big) / 1e6));

  const longSize = Number(lines('extra/howto-jol.txt').join('\n').match(/^Instance size: (\d+) bytes$/m)?.[1]);
  expect('slides', longSize > 0, 'в выводе JOL есть размер объекта Long', longSize);
  const longBytes = `${longSize} ${plural(longSize, 'байт', 'байта', 'байт')}`;

  const gcRun = order => jmhIn('extra/GcDefault.json', 'LocalityBench', 'sum', { size: big, order }) / 1e6;
  const afterGc = gcRun('SORTED_THEN_YOUNG_GC');
  expect('slides', afterGc < gcRun('SORTED') && afterGc > gcRun('ALLOCATION') * 2,
    'с G1 обход после сборки быстрее, чем после сортировки, но более чем вдвое дольше, чем в порядке добавления',
    gcRun('ALLOCATION'), gcRun('SORTED'), gcRun('SORTED_THEN_YOUNG_GC'));

  const demo = demoRun('live/toggle.txt');
  const lagging = slowWindows(demo.windows)[0];
  const slowEnd = lagging?.end ?? 0;
  expect('slides', slowEnd === 9.5, 'в демо медленное окно заканчивается на отметке 9,5 с', slowEnd);

  const nodeBranch = ['случайный, с if', 'отсортированный, с if'].map(label => node('branch', label));

  const serial = gcLayout('serialLarge');
  // A whole number with spaces between its groups of three digits
  const spaced = count => String(count).replace(/\B(?=(\d{3})+$)/g, ' ');

  // A ratio as a multiplier: "×13", "×2,1"
  const multiplier = ratio => times(ratio).replace(/^в /, '×').replace(/ раза?$/, '');
  const votes = voteAnswers();
  const answers = votes.map(([title, letter]) => `${title}\n\n<div class="answer">Ответ: ${letter}</div>`);
  // Two answers of one slide cover each other, so the viewer reads the last one
  const rows = slidesWithoutComments().split('\n');
  const answered = slideRanges().map(([start, end]) => rows.slice(start, end))
    .flatMap(slide => [...slide.join('\n').matchAll(new RegExp(ANSWER_BLOCK.source, 'g'))]
      .map(() => slide.find(row => row.startsWith('## '))));
  const titles = votes.map(([title]) => title);
  expect('slides', answered.toSorted().join('\n') === titles.toSorted().join('\n'),
    'каждый слайд результата называет один ответ, а другие слайды ответов не называют', ...answered);

  const repeated = `Тоже примерно ${q5}`;
  const options = voteOptions('## Тот же код на 100 млн чисел: насколько быстрее?').map(option => option.text);
  expect('slides', options.includes(repeated), `в вопросе про 100 млн чисел есть вариант «${repeated}»`, ...options);

  const lineBytes = Number(cacheLineBytes());
  expect('slides', lineBytes >= 128, 'шаг 16 не пропускает линии, которые читает шаг 8', lineBytes);

  const level1 = cacheSize('perflevel0.l1d');
  const smallLevel1 = cacheSize('perflevel1.l1d');
  // A long takes 8 bytes
  const cacheBytes = CACHE_LONGS * 8;
  expect('slides', Math.min(level1, smallLevel1) >= cacheBytes, 'массив из 4000 чисел помещается в L1 любого ядра',
    level1, smallLevel1);

  // The reference of the list takes 4 bytes with compressed references
  const listBytes = (longSize + 4) * 10000;
  const level2 = cacheSize('perflevel1.l2');
  expect('slides', listBytes < level2, 'список на 10 тыс. объектов меньше кэша L2 любого ядра', listBytes, level2);

  const collectedBranchy = list('sumIfLargeBranchy', 'SORTED_THEN_YOUNG_GC', big) / 1e6;
  const native = steadyMain('native');
  const baked = steadyMain('native-baked');
  expect('slides', native.staticWeight === 0 && baked.staticWeight === 0, 'вес обоих образов Native Image равен 0',
    native.staticWeight, baked.staticWeight);

  const chains = parallelChains();

  const nodeZero = node('constant', 'литерал 0 в коде') / 1e6;
  const storeAfterZero = node('constant', 'литерал 0 и запись в массив') / 1e6;

  const secondGain = inMemory[0] / inMemory[1];
  expect('slides', secondGain > 1.8 && secondGain < 2.2,
    'на 100 млн чисел шаг 2 быстрее шага 1 больше чем в 1,8 раза и меньше чем в 2,2 раза',
    `быстрее в ${ru(secondGain, 2)} раза`);
  expect('slides', Math.abs(inMemory[2] / inMemory[3] - 1) < 0.05,
    'на 100 млн чисел времена шагов 4 и 8 различаются меньше чем на 5 %', inMemory[2], inMemory[3]);
  // The time of the step 4 per cache line of 128 bytes, in whole nanoseconds
  const nsPerLine = Math.round(inMemory[2] / (MEMORY_LONGS / LINE_LONGS));

  // The time of one number of the plain pass in the cache and in memory
  const perNumber = [inCache[0] / CACHE_LONGS, inMemory[0] / MEMORY_LONGS];
  expect('slides', perNumber[1] < perNumber[0] * 1.1,
    'на 100 млн чисел время на число у шага 1 превышает время в L1 меньше чем на 10 %', ...perNumber);

  // The pass with step 1 without the vectorizer and the listings of the sums without vector registers
  const scalar = jmh('StrideBench', 'stride1NoSimd', { size: MEMORY_LONGS });
  expect('slides', ru(scalar / 1e6, 1) === ru(inMemory[0] / 1e6, 1),
    'без векторизации шаг 1 на 100 млн чисел идёт столько же', scalar, inMemory[0]);
  const vector = ['asm-sum-one.s', 'asm-sum-four.s']
    .filter(name => /\b(v\d+\.|[qdz]\d+\b|ld1|addv)/i.test(lines(`extra/${name}`).join('\n')));
  expect('slides', vector.length === 0, 'в листингах сумм нет векторных регистров', ...vector);

  // The passes over the large array with one sum of longs and with one sum of vectors of two longs, in milliseconds
  const [plainSum, pairSum] = ['oneSum', 'oneVectorSum'].map(loop => vectorSum(loop, MEMORY_LONGS) / 1e6);
  expect('slides', Math.abs(pairSum / plainSum - 1) < 0.01,
    'на 100 млн чисел времена одной векторной и одной обычной суммы различаются меньше чем на 1 %',
    ru(plainSum, 2), ru(pairSum, 2));

  // Nanoseconds per element for each loop over 100 million longs
  const sumTimes = sums().large;

  const weighed = (method, weight) => jmh('TogglesBench', method, { weight, size: WEIGHT_TABLE_SIZE });
  const staticWithWeight3Ms = weighed('staticFinal', 3) / 1e6;
  expect('slides', staticWithWeight3Ms > 1, 'с весом 3 вызов со static final на 10 млн элементов дольше 1 мс',
    staticWithWeight3Ms);

  const slowdowns = TOGGLE_SIZES.map(size => staticTimeChangePercent('jmh/TogglesBench.json', { weight: 3, size }));
  expect('slides', slowdowns.every(percent => percent > WEIGHT_3_MIN_SLOWDOWN_PERCENT),
    'в основном замере с весом 3 время обхода с полем static final превышает время с полем объекта более чем на'
      + ` ${WEIGHT_3_MIN_SLOWDOWN_PERCENT} % при каждом размере массива`,
    ...TOGGLE_SIZES.map((size, at) =>
      `${size} элементов: изменение времени относительно поля объекта ${precise(slowdowns[at])} %`));

  const toplevelPath = 'extra/v8-toplevel.txt';
  const toplevelRows = lines(toplevelPath);
  const toplevel = toplevelSeries(toplevelRows);
  const best = times => Math.min(...times);
  const worst = times => Math.max(...times);
  const bounds = times =>
    [`лучшее время ${ru(best(times) / 100, 2)} нс`, `худшее время ${ru(worst(times) / 100, 2)} нс`];

  for (const [shapes, [atTop, withFlag, inFunction]] of toplevel) {
    expect('slides', worst(atTop) * 100 > best(atTop) * (100 + UNSTEADY_PERCENT),
      `на верхнем уровне скрипта без флага разброс больше ${UNSTEADY_PERCENT} % от лучшего времени`
        + ` (форм объектов: ${shapes})`,
      ...bounds(atTop));
    expect('slides', worst(withFlag) * 100 < best(withFlag) * (100 + STEADY_PERCENT),
      `с флагом --no-use-osr разброс меньше ${STEADY_PERCENT} % от лучшего времени (форм объектов: ${shapes})`,
      ...bounds(withFlag));
    expect('slides', worst(inFunction) * 100 < best(inFunction) * (100 + STEADY_PERCENT),
      `в функции разброс меньше ${STEADY_PERCENT} % от лучшего времени (форм объектов: ${shapes})`,
      ...bounds(inFunction));
  }
  expectMeasuredNode('slides', toplevelRows[0],
    `версия Node.js в записи ${targetOf(toplevelPath)} совпадает с версией основного замера`);

  const numbered = [
    on('Шаг 1 и шаг 8 на маленьком массиве'),
    `Шаг 8: чисел в 8 раз меньше, идёт ${q5} быстрее`,
    on('Шаг 1 и шаг 8 на 100 млн чисел'),
    `- Шаг 2 вдвое быстрее шага 1, а шаги 4 и 8 идут почти одинаково:`
      + ` ${ru(inMemory[2] / 1e6, 1)} и ${ru(inMemory[3] / 1e6, 1)} мс`,
    on('Большой массив: куда делся выигрыш шага 8?'),
    `- Память отдаёт данные в кэш линиями: в линии ${lineBytes} байт — это ${lineBytes / 8} чисел \`long\``,
    on('Большой массив: куда делся выигрыш шага 8?'),
    '**Вывод.** Шаги 4 и 8 читают одни и те же линии — и идут почти одинаково.',
    on('Большой массив: куда делся выигрыш шага 8?'),
    `<span class="ask">Почему шаг 8 читает в 8 раз меньше чисел, а идёт лишь ${q6} быстрее?</span>`,
    on('Время на 128 байт массива при разных шагах'),
    `- 100 млн чисел: шаг 2 вдвое быстрее шага 1, а дальше время держится около ${nsPerLine} нс`,
    on('Время на 128 байт массива при разных шагах'),
    '**Вывод.** На 100 млн чисел шаги 1 и 2 идут почти как в кэше: дело не в памяти.'
      + '<br>Шаги 4 и 8 медленнее, чем в кэше: похоже, их ограничивает чтение из памяти.',
    on('Четыре суммы в машинном коде'),
    `**одна сумма: ${sumLoop('sum-one').step} чисел за итерацию**`,
    on('Четыре суммы в машинном коде'),
    `**четыре суммы: ${sumLoop('sum-four').step} чисел за итерацию**`,
    on('Вес задан при запуске: JIT и AOT'),
    `**AOT, вес зашит при сборке образа:** цикла нет, ${ru(baked.big.staticFinal, 1)} нс на вызов`,
    on('Node.js: поле нужно не всем объектам'),
    '**Вывод.** После `delete` обход'
      + ` ${times(realShapesNs('поле удалено через delete') / realShapesNs('поле не задано сразу'))}`
      + ' дольше, чем если те же объекты сразу создать без `b`.'
      + '<br>Если поле не понадобится, создавайте объект сразу без него.',
    on('Сколько ждать одно чтение: кэш и память'),
    `**Вывод.** Одно чтение из памяти — как ${memoryReadInCacheReads()} чтений из кэша L1.`,
    on('Осталась одна загадка'),
    `**Загадка.** Шаг 1 ждёт из памяти те же линии, что и шаг 8.<br>Почему он ${q6} медленнее?<br>Ответ в акте 2.`,
    on('Как увидеть: размер объекта (Java)'),
    `**Итог.** \`long\` в массиве: 8 байт.<br>Объект \`Long\`: ${longBytes} и ещё ссылка на него.`,
    on('Список с if до и после сортировки'),
    `**Вывод.** Только сортировка: ${q4[1]} → ${q4[0]} мс.`
      + `<br>Сортировка и сборка мусора: ${q4[1]} → ${ru(collectedBranchy, 1)} мс.`,
    // The picture of an act, the ratio and what was changed stand in one column
    on('Три акта в числах'),
    `<span class="part memory"></span>\n\n**${multiplier(q3)} медленнее**\n\nотсортировали список объектов`,
    on('Три акта в числах'),
    `<span class="part cpu"></span>\n\n**${multiplier(nodeBranch[0] / nodeBranch[1])} быстрее**`
      + '\n\nотсортировали числа в Node.js',
    on('Три акта в числах'),
    '<span class="part compiler"></span>\n\n**O(n) → O(1)**\n\nC2 убрал цикл с весом 0',
    on('Проверим по машинному коду'),
    'Вес 0 в `static final`: машинный код метода после C2.',
    on('Вес 0.0 в static final double'),
    '**Вопрос залу.** С весом 0 в `static final long` C2 убрал цикл. А с весом `0.0` в `static final double`?',
    // The slide compares two strides of node/stride.js and gives each of them in bytes of an Int32Array
    on('В Node.js на 100 млн чисел шаг 32 медленнее шага 16'),
    `То же поведение, что в Java: шаг в ${NODE_FAR_STRIDE * Int32Array.BYTES_PER_ELEMENT} байт идёт медленнее`
      + ` шага в ${NODE_NEAR_STRIDE * Int32Array.BYTES_PER_ELEMENT} байта.`
      + `<br>В \`Int32Array\` число занимает ${Int32Array.BYTES_PER_ELEMENT} байта:`
      + ` ${NODE_FAR_STRIDE * Int32Array.BYTES_PER_ELEMENT} байт — это шаг ${NODE_FAR_STRIDE},`
      + ` а ${NODE_NEAR_STRIDE * Int32Array.BYTES_PER_ELEMENT} байта — шаг ${NODE_NEAR_STRIDE}.`,
    on('Вес уже 0, а вызов ещё дорогой'),
    on('Что HotSpot записал во время медленного окна'),
    `**Через ${Math.round((slowTrace.fresh - slowTrace.dropped) * 1000)} мс после сброса новый код C2 установлен:**`,
    on('Что изменится, если переставить сложение и XOR?'),
    [
      '<th>Цикл, 100 млн чисел</th><th>нс на число</th>',
      `<td>\`s += a[i]\`</td><td>${ru(sumTimes.pair, 3)}</td>`,
      `<td>\`s += a[i] ^ m\`</td><td>${ru(sumTimes.xorOutside, 3)}</td>`,
      `<td>\`s = (s + a[i]) ^ m\`</td><td>${ru(sumTimes.xorInside, 3)}</td>`,
      `<td>две независимые суммы</td><td>${ru(sumTimes.two, 3)}</td>`,
    ].join('\n'),
    on('Контроль: тот же код с весом 3'),
    '**Вопрос залу.** А если вес не 0, а 3: `static final` ускорит цикл?',
    on('Контроль: тот же код с весом 3'),
    '- С весом 3 результат `mix` нужен: цикл остался и со `static final`',
    on('Контроль: тот же код с весом 3'),
    `- С весами ${inARow(SHIFT_WEIGHTS)} C2 заменяет умножение сдвигом со сложением или вычитанием — и вызов со`
      + ` \`static final\` на ${increaseRange()} % дольше.<br>С весами ${inARow(MADD_WEIGHTS)} умножение остаётся — и`
      + ` времена различаются меньше чем на ${MADD_MAX_DELTA_PERCENT} %.`,
    on('Контроль: тот же код с весом 3'),
    [
      '| Вес, массив на 10 млн | Обычное поле | `static final` |',
      '|---|---|---|',
      `| 0 | ${short(weighed('beanField', 0) / 1e6)} мс | <mark>${short(weighed('staticFinal', 0))} нс</mark> |`,
      `| 3 | ${short(weighed('beanField', 3) / 1e6)} мс | ${short(staticWithWeight3Ms)} мс |`,
    ].join('\n'),
    // In doubles 100 * (1 - 12.72 / 16) is 20.499999999999996, so the percent is settled before it is rounded
    on('Чего мы пока не знаем'),
    `Проход по массиву на ${MEMORY_LONGS / 1e6} млн чисел с шагом ${LINE_LONGS}:`
      + ` одно чтение на каждые ${LINE_BYTES} байт.\n\n`
      + `<p class="riddle" data-marpit-fragment>Добавили ${extraReads}`
      + ` ${plural(extraReads, 'чтение', 'чтения', 'чтений')}`
      + ` к ${ru(mainReads / 1e6, 2)} млн.<br>Проход стал короче на`
      + ` ${Math.round(settled(100 * (1 - probe[1] / probe[0])))} %.<br>Почему?</p>`,
    `Раз в ${spaced(extraPeriod)} ${plural(extraPeriod, 'итерацию', 'итерации', 'итераций')} читали ещё один`
      + ` \`long\` на ${NEIGHBOUR_BYTES} байта дальше: ${ru(probe[0], 1)} → ${ru(probe[1], 1)} мс.`,
    on('Куда сборка мусора перенесла объекты'),
    `**Вывод.** После сборки все ${serial.objects / 1e6} млн объектов лежат в порядке списка.`,
    on('Куда сборка мусора перенесла объекты'),
    '- Условия: Serial GC, молодое поколение 2 ГБ, пауза сборки в замер не входит',
    on('Тот же вес в static final: насколько быстрее?'),
    `Массив на ${big / 1e6} млн.`,
    on('Фича выключена: вес 0 в обычном поле'),
    on('Вызываем score(42)'),
    'Перед именем метода указан уровень компиляции: 4 у C2 и 3 у C1',
    on('Как увидеть: что скомпилировано и отброшено (Java)'),
    '**Уровень:** 3 — C1, 4 — C2',
    on('Что JIT считает константой'),
    'JEP 500',
    on('Node.js: а что сделает V8?'),
    `Тот же сценарий: прогрев без ${trapped}, вызов \`score(${trapped})\` и снова много вызовов.`,
    on('Как увидеть: размер линии кэша'),
    `- **macOS:** \`sysctl hw.cachelinesize\`, на этом M3 — ${lineBytes} байт: это линия кэша L2`,
    on('Время на 128 байт массива при разных шагах'),
    `- ${CACHE_LONGS} чисел: шаг вдвое больше — и сложений, и времени примерно вдвое меньше`,
    on('В Java на 100 млн чисел шаг 16 медленнее шага 8'),
    stepSixteenLine,
    on('На 100 млн чисел шаг 16 медленнее шага 8: что мы знаем'),
    `**Что помогает.** Изредка читать и вторую ${LINE_BYTES / 2}-байтную половину`
      + ` тех же ${LINE_BYTES} байт:<br>${ru(probe[0], 1)} → ${ru(probe[1], 1)} мс`
      + ` при одном таком чтении на ${spaced(extraPeriod)} ${plural(extraPeriod, 'итерацию', 'итерации', 'итераций')}`
      + ` и ${ru(probe[2], 1)} мс при чтении раз в ${shortPeriod}`
      + ` ${plural(shortPeriod, 'итерацию', 'итерации', 'итераций')}.`,
    on('На 100 млн чисел шаг 16 медленнее шага 8: что мы знаем'),
    '**Проверили и отбросили:**\n- дело в значениях массива: с нулями, случайными и малыми числами'
      + ` и со значениями, похожими на адреса, — ${fillTimes} мс`
      + `\n- ускоряет любой дополнительный доступ к памяти: с чтением из другого массива — ${ru(otherArray[0], 1)} мс`
      + ` против ${ru(otherArray[1], 1)} мс без него`,
    on('Сколько цепочек чтений идёт одновременно'),
    `- 32 цепочки читают ${times(chains[0] / chains[CHAIN_COUNTS.indexOf(32)])} быстрее одной,`
      + ' а 48 — почти с той же скоростью',
    ...branchSlideLines(),
    ...overlapSlideLines(q5),
    // The first N in the record of the states marks the megamorphic load site,
    // and its index is the number of shapes before it
    on('Node.js: один цикл, разные формы объектов'),
    `- По умолчанию V8 запоминает здесь до ${cacheStates(8).indexOf('N')} форм. С пятой он ищет в общей таблице,`
      + ` как прочитать \`x\`. Обход ${times(shapesNs(5) / shapesNs(4))} дольше, чем с четырьмя формами.`,
    on('Node.js: зачем V8 считает mix'),
    'TurboFan хранит счётчик `i` как 32-битное целое',
    on('Node.js: зачем V8 считает mix'),
    `- Время прохода: ${ru(nodeZero, 2)} → ${ru(storeAfterZero, 2)} мс.`
      + ' Чтения элемента и умножений в цикле больше нет.',
  ];
  return { answers, numbered };
}

// Returns the range of percentage increases in call time for SHIFT_WEIGHTS, rounded to whole numbers
function increaseRange() {
  const increases = SHIFT_WEIGHTS.map(weight => controlTimeChangePercent(weight));
  expect('slides', increases.every(increase => increase > 0),
    `в контрольном замере с весами ${inARow(SHIFT_WEIGHTS)} обход со static final занимает больше времени, чем с полем`
      + ' объекта',
    ...SHIFT_WEIGHTS.map((weight, at) => `вес ${weight}: изменение времени ${precise(increases[at])} %`));

  const rounded = increases.map(increase => lastDigits(increase, 0));
  return `${Math.min(...rounded)}–${Math.max(...rounded)}`;
}

// Spread is the difference between the worst and best times as a percentage of the best time
const UNSTEADY_PERCENT = 10;
const STEADY_PERCENT = 5;

// The series follow the order in make node-toplevel: top level, top level with --no-use-osr and inside a function.
// Times are in hundredths of a nanosecond per object.
function toplevelSeries(rows) {
  const series = new Map();
  for (const row of rows) {
    const shapes = row.match(/^форм объектов: (\d+)$/)?.[1];
    if (shapes) series.set(Number(shapes), []);
    const times = row.match(/^ {2}\S.*? {2,}((?:\d+\.\d\d ?){9})$/)?.[1];
    if (times) [...series.values()].at(-1)?.push(times.trim().split(' ').map(time => hundredths(Number(time))));
  }

  for (const shapes of [1, 5]) {
    const found = series.get(shapes)?.length ?? 0;
    if (found !== 3) {
      throw new Error(`В results/extra/v8-toplevel.txt для числа форм ${shapes} найдено серий по девять замеров:`
        + ` ${found}. Нужно три`);
    }
  }
  return series;
}

// Checks what the slides and the documents say about the passes of make probe-overlap.
// fasterInJmh is the speedup from stride 1 to stride 8 in JMH, formatted for the slide.
function overlapSlideLines(fasterInJmh) {
  const passes = overlapPasses();
  const title = lines('extra/overlap-probe.txt')[0];
  expect('overlap', title.startsWith(`Array of ${CACHE_LONGS} longs`),
    `проба проходов снята на массиве из ${CACHE_LONGS} чисел`, title);

  // How many times the pass with the step 8 is faster than the pass with the step 1
  const eighth = kind => settled(passes.get(1)[kind] / passes.get(8)[kind]);
  expect('overlap', Math.round(eighth('independent')) === 9 && Math.round(eighth('chained')) === 8,
    'при независимых проходах шаг 8 быстрее шага 1 в 9 раз, при сцепленных — в 8 раз',
    eighth('independent'), eighth('chained'));
  for (const step of [1, 8]) {
    const probed = passes.get(step).independent;
    const measured = jmh('StrideBench', `stride${step}`, { size: CACHE_LONGS });
    expect('overlap', Math.abs(probed / measured - 1) < 0.1,
      `при шаге ${step} время независимого прохода в пробе отличается от времени StrideBench.stride${step}`
        + ' меньше чем на 10 %',
      `${precise(probed)} нс в пробе`, `${precise(measured)} нс в StrideBench`);
  }

  // By how many tenths of a nanosecond an independent pass is shorter than a chained one at every step.
  // The generator subtracts whole tenths of a nanosecond, so the difference has no rounding error.
  const gains = OVERLAP_STEPS
    .map(step => Math.round(passes.get(step).chained * 10) - Math.round(passes.get(step).independent * 10));
  expect('overlap', gains.every(gain => gain > 0), 'независимый проход короче сцепленного на каждом шаге',
    ...gains.map((gain, i) => `шаг ${OVERLAP_STEPS[i]}: ${precise(gain / 10)} нс`));

  const row = (label, kind) => `| ${label} | ${ru(passes.get(1)[kind], 1)} нс | ${ru(passes.get(8)[kind], 1)} нс`
    + ` | ${times(eighth(kind))} |`;
  const [least, most] = [Math.min(...gains), Math.max(...gains)].map(gain => Math.round(gain / 10));
  return [
    on('Почему шаг 8 быстрее в 9 раз, а не в 8'),
    `| Время прохода, ${CACHE_LONGS} чисел | шаг 1 | шаг 8 | шаг 8 быстрее |\n`
      + `${row('независимые проходы', 'independent')}\n${row('сцепленные проходы', 'chained')}`,
    on('Почему шаг 8 быстрее в 9 раз, а не в 8'),
    `- Независимый проход короче сцепленного на ${least === most ? least : `${least}–${most}`} нс`
      + ` при шагах ${OVERLAP_STEPS.slice(0, -1).join(', ')} и ${OVERLAP_STEPS.at(-1)}`,
    on('Почему шаг 8 быстрее в 9 раз, а не в 8'),
    `В JMH проходы тоже независимы. Шаг 8 быстрее ${fasterInJmh}, а не в 8.`,
  ];
}

// Reads the times of independent and chained passes in nanoseconds for each step of make probe-overlap
function overlapPasses() {
  const path = 'extra/overlap-probe.txt';
  const passes = new Map();
  for (const row of lines(path)) {
    const match = row.match(/^ +step (\d+) +independent passes +(\S+) ns +chained passes +(\S+) ns$/);
    if (match) {
      passes.set(Number(match[1]), { independent: tenths(match[2], path), chained: tenths(match[3], path) });
    }
  }

  const missing = OVERLAP_STEPS.filter(step => !passes.has(step));
  if (missing.length > 0) {
    throw new Error(`В ${path} не найдены данные для шагов: ${missing.join(', ')}. Перемерьте: make measure-extra`);
  }
  return passes;
}

// Percentage change in TogglesBench time from beanField to staticFinal
function staticTimeChangePercent(path, params) {
  const time = method => jmhIn(path, 'TogglesBench', method, params);
  return 100 * (time('staticFinal') / time('beanField') - 1);
}

// Lines of the speaker notes with hand-written numbers: the generator looks for each whole line in slides.md
function noteLines() {
  const pass = order => jmh('LocalityBench', 'sum', { size: 10000, order });
  // How many times longer the pass over the list of 10 thousand objects takes after the sort
  const longer = ru(pass('SORTED') / pass('ALLOCATION'), 1);
  // How many of the sampled objects of Node.js stay in the large young generation after the sort
  const [, [young]] = nodeYoung();
  const slower = weight3SlowdownPercent();
  return [
    `Если спросят про объём: на списке из 10 тыс. объектов сортировка замедлила обход только в ${longer} раза,`,
    `а с большим молодым поколением их там ${young} из ${YOUNG_SAMPLE / 1000} тысяч.`,
    `В этом замере вызов со static final на ${slower} % дольше вызова с полем объекта.`,
    `С весами ${inARow(MADD_WEIGHTS)} в обоих циклах есть \`madd\`. В контрольном замере времена двух вызовов`
      + ` различаются меньше чем на ${MADD_MAX_DELTA_PERCENT} %.`,
    ...listBranchNoteLines(),
    frameStateNoteLine(),
    ...movedNoteLines(),
  ];
}

const inARow = values => `${values.slice(0, -1).join(', ')} и ${values.at(-1)}`;

// Compare the call times of staticFinal and beanField at weight 3 for the array size shown on the slide
function weight3SlowdownPercent() {
  return lastDigits(staticTimeChangePercent('jmh/TogglesBench.json', { weight: 3, size: WEIGHT_TABLE_SIZE }), 0);
}

// For adjacent objects, `after` counts pairs in list order and `ahead` counts pairs in reverse order
function movedNoteLines() {
  const run = gcLayout('g1');
  const { sort, collected } = run;
  return [
    `Сборка, которую мы вызвали после сортировки, перенесла только ${movedPercent(run)} % объектов списка.`,
    `После сборки у ${ru(collected.ahead / 1e6, 1)} млн пар соседних элементов списка второй объект лежит вплотную`
      + ' перед первым.',
    `До сборки в ${sort.after + sort.ahead} парах соседи по списку лежали вплотную: в ${sort.ahead} второй объект шёл`
      + ` перед первым, в ${sort.after} — за ним.`,
  ];
}

// Round the percentage of list objects moved by the forced collection to the nearest integer
const movedPercent = run => lastDigits(100 * run.collected.moved / run.objects, 0);

// Formats the three sumIfLarge timings with default C2 settings for the speaker notes
function listBranchNoteLines() {
  const [inOrder, sorted, collected] = ['ALLOCATION', 'SORTED', 'SORTED_THEN_YOUNG_GC']
    .map(order => short(localityMs('sumIfLarge', order)));
  return [
    `Если спросят, что будет без флага: с настройками C2 по умолчанию обход занял ${inOrder} мс в порядке добавления,`,
    `${sorted} мс после сортировки и ${collected} мс после сортировки и сборки мусора.`,
  ];
}

// Formats the two bytecode offsets for the speaker notes. v8Claims checks the recorded instructions and values.
function frameStateNoteLine() {
  const [kept, dropped] = ['literalZero', 'zeroAndStore']
    .map(name => [...new Set(frameStates(name).map(check => check.offset))].join(' и '));
  return `В байткоде literalZero команда BitwiseAndSmi стоит по смещению ${kept}, а в zeroAndStore команда Inc —`
    + ` по смещению ${dropped}.`;
}

// Results from the output of a probe in results: group title -> name of the loop -> total time in milliseconds, of a
// pass or of a series of passes, and the time of a block or of a read in nanoseconds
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
    } else if ((row.trim() && row.startsWith(' ')) || / ns per (block|read)$/.test(row)) {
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

// Joins the numbers of labels such as '72 B' for the message of a claim
const listed = labels => labels.map(label => label.split(' ')[0]).join(', ');

// Claims of RESEARCH.md about the step of 16 that rest on the output of StrideProbe
function probeClaims() {
  const result = probeLookup('extra/stride-probe.txt');
  const time = (title, name) => result(title, name).ms;
  const nearlyEqual = (a, b) => a < b * 1.1 && b < a * 1.1;

  const bytes = name => time('step in bytes, one read per step', name);
  const fastSteps = ['72 B', '80 B', '96 B', '112 B', '120 B'];
  const slowSteps = ['128 B', '136 B', '160 B'];
  const [fast, slow] = [fastSteps, slowSteps].map(steps => steps.map(bytes));
  const base = bytes('64 B');
  const same = fast.every(ms => ms < base * 1.15 && ms > base / 1.15);
  const sameClaim = `времена шагов ${listed(fastSteps)} байт отличаются от времени шага 64 байта меньше чем в`
    + ' 1,15 раза';
  expect('probe', same, sameClaim, base, ...fast);
  const slowClaim = `времена шагов ${listed(slowSteps)} байт превышают время шага 64 байта более чем в 1,3 раза`;
  expect('probe', slow.every(ms => ms > base * 1.3), slowClaim, base, ...slow);
  const wideStep = `шаг 192 байта быстрее каждого из шагов ${listed(slowSteps)} байт`;
  expect('probe', bytes('192 B') < Math.min(...slow), wideStep, bytes('192 B'), ...slow);

  const coded = name => time('the same step as a literal and as a variable', name);
  const literal = [coded('64 B literal'), coded('128 B literal')];
  const claim = 'с шагом-литералом время шага 128 байт превышает время шага 64 байта более чем в 1,2 раза';
  expect('probe', literal[1] > literal[0] * 1.2, claim, ...literal);

  const block = name => time('step of 128 bytes, which longs of the block are read', name);
  const both = block('128 B, both halves');
  const oneHalf = block('128 B literal');
  const halvesClaim = 'чтение a[i] и a[i + 8] занимает меньше 90 % времени чтения одного a[i]';
  expect('probe', both < oneHalf * 0.9, halvesClaim, both, oneHalf);
  const second = block('128 B, second half only');
  const secondHalf = 'времена чтения a[i + 8] и чтения a[i] различаются меньше чем в 1,1 раза';
  expect('probe', nearlyEqual(second, oneHalf), secondHalf, second, oneHalf);

  const streams = name => time('one stream and two independent streams', name);
  const [wide, wideTwo] = [streams('128 B'), streams('128 B, two streams')];
  const wideClaim = 'при шаге 128 байт обход двух половин массива занимает меньше 90 % времени последовательного'
    + ' обхода всего массива';
  expect('probe', wideTwo < wide * 0.9, wideClaim, wideTwo, wide);
  const [narrow, narrowTwo] = [streams('64 B'), streams('64 B, two streams')];
  const narrowClaim = 'при шаге 64 байта времена обхода двух половин массива и последовательного обхода всего массива'
    + ' различаются меньше чем в 1,1 раза';
  expect('probe', nearlyEqual(narrowTwo, narrow), narrowClaim, narrowTwo, narrow);

  const direction = name => time('forward and backward', name);
  const [forward, backward] = [direction('128 B'), direction('128 B, backward')];
  const backClaim = 'у шага 128 байт времена обхода назад и вперёд различаются меньше чем в 1,1 раза';
  expect('probe', nearlyEqual(forward, backward), backClaim, forward, backward);

  const extra = name => time('step of 128 bytes and one extra read every 64 iterations', name);
  const alone = extra('128 B, no periodic read');
  const oddOffsets = ['64 B', '-64 B', '192 B', '320 B', '8256 B'];
  const evenOffsets = ['32 B', '128 B', '256 B', '8192 B'];
  const [odd, even] = [oddOffsets, evenOffsets]
    .map(offsets => offsets.map(offset => extra(`128 B, extra read at ${offset}`)));
  const slower = 'без лишнего чтения время цикла с условным чтением превышает время простого цикла с шагом 128 байт'
    + ' более чем в 1,3 раза';
  expect('probe', alone > bytes('128 B') * 1.3, slower, alone, bytes('128 B'));
  // The first four offsets of the odd blocks reach the full speed. The fifth one reaches only part of it.
  const twice = `времена с чтением на ${listed(evenOffsets)} байт превышают времена с чтением на`
    + ` ${listed(oddOffsets.slice(0, 4))} байт более чем в 1,8 раза`;
  expect('probe', even.every(ms => ms > Math.max(...odd.slice(0, 4)) * 1.8), twice, ...even, ...odd);
  const evenClaim = `с чтением на ${listed(evenOffsets)} байт проход занимает 80–90 % времени цикла без лишних`
    + ' чтений';
  expect('probe', even.every(ms => ms > alone * 0.8 && ms < alone * 0.9), evenClaim, alone, ...even);
  const oddClaim = `с чтением на ${listed(oddOffsets)} байт проход занимает меньше 70 % времени цикла без лишних`
    + ' чтений';
  expect('probe', odd.every(ms => ms < alone * 0.7), oddClaim, alone, ...odd);

  const chase = bytes => result('dependent reads, every read waits for the previous one', `step ${bytes} B`).ns;
  const dense = [chase(64), chase(120)];
  const sparse = [chase(128), chase(136), chase(192)];
  const denseClaim = 'зависимое чтение при шаге 120 байт занимает меньше 200 % времени чтения при шаге 64 байта';
  expect('probe', dense[1] < dense[0] * 2, denseClaim, ...dense);
  const costly = 'зависимое чтение при шагах 128, 136 и 192 байта более чем вчетверо дольше, чем при шаге 64 байта';
  expect('probe', sparse.every(ns => ns > dense[0] * 4), costly, dense[0], ...sparse);

  const size = (megabytes, name) => time(`array of ${megabytes} MB`, name);
  const small = [size(8, '128 B'), size(8, '64 B')];
  const smallClaim = 'на массиве 8 МБ шаг 128 байт занимает меньше 60 % времени шага 64 байта';
  expect('probe', small[0] < small[1] * 0.6, smallClaim, ...small);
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
  const smallRead = 'на массивах 16, 32, 64 и 128 КБ зависимое чтение стоит меньше 2,5 нс';
  expect('probe', first.every(ns => ns < 2.5), smallRead, ...first);
  const second = ['256 KB', '512 KB', '1 MB', '2 MB', '4 MB', '8 MB'].map(latency);
  const secondClaim = 'на массивах 256 и 512 КБ, 1, 2, 4 и 8 МБ зависимое чтение стоит от 4 до 9 нс';
  expect('probe', second.every(ns => ns > 4 && ns < 9), secondClaim, ...second);
  const memory = ['128 MB', '512 MB'].map(latency);
  const memoryClaim = 'на массивах 128 и 512 МБ зависимое чтение стоит от 90 до 115 нс';
  expect('probe', memory.every(ns => ns > 90 && ns < 115), memoryClaim, ...memory);
  const edge = [latency('8 MB'), latency('16 MB'), latency('24 MB'), latency('32 MB')];
  expect('probe', edge[1] > edge[0] && edge[1] < edge[0] * 2.5,
    'зависимое чтение на 16 МБ дольше, чем на 8 МБ, но менее чем в 2,5 раза', edge[0], edge[1]);
  expect('probe', edge[2] > edge[0] * 3 && edge[3] > edge[1] * 3,
    'время зависимого чтения растёт более чем втрое при увеличении массива с 8 до 24 МБ и с 16 до 32 МБ', ...edge);

  const lineTitle = 'random cycle over 4 MB, what follows the first read of a block';
  const lineRows = ['one read per block', 'then a read at +64 B', 'then a read at +32 B']
    .map(name => result(lineTitle, name));
  expect('probe', lineRows.every(row => row.unit === 'read'), 'в группе второго чтения время дано на чтение',
    ...lineRows.map(row => row.unit));
  // A cycle has 32768 blocks, one or two reads per block
  const [alone, far, near] = lineRows.map((row, i) => perRead(row, chaseReads(i === 0 ? 32768 : 65536),
    ['one read per block', 'then a read at +64 B', 'then a read at +32 B'][i]));
  expect('probe', far > near * 1.2,
    'цепочка со вторым чтением через 64 байта медленнее цепочки со вторым чтением через 32 байта в 1,2 раза и больше',
    near, far);
  expect('probe', near < alone,
    'у цепочки со вторым чтением через 32 байта чтение в среднем дешевле, чем у цепочки с одним чтением на блок',
    alone, near);

  // An extra read that does not speed the stream up may still slow it down a little
  const notFaster = (ms, reference) => ms > reference * 0.95 && ms < reference * 1.2;
  const period = name => time(PERIOD_TITLE, name);
  const never = period('never');
  const full = [16384, 4096, 64].map(count => period(`period ${count}`));
  const fullClaim = 'с чтением раз в 16384, 4096 и 64 итерации проход занимает меньше 85 % времени'
    + ' без дополнительных чтений';
  expect('probe', full.every(ms => ms < never * 0.85), fullClaim, never, ...full);
  const part = period('period 65536');
  const partClaim = 'при периоде 65536 проход занимает больше 110 % времени при периоде 64'
    + ' и меньше 95 % времени без дополнительных чтений';
  expect('probe', part > full[2] * 1.1 && part < never * 0.95, partClaim, full[2], part, never);
  const rare = [262144, 1048576].map(count => period(`period ${count}`));
  const rareClaim = 'с чтением раз в 262144 и 1048576 итераций проход занимает 95–120 % времени без дополнительных'
    + ' чтений';
  expect('probe', rare.every(ms => notFaster(ms, never)), rareClaim, never, ...rare);

  const burstTitle = 'step of 128 bytes and a read at +64 B in the first `burst` iterations of a pass';
  const burst = name => time(burstTitle, name);
  const [noBurst, shortBurst] = [burst('no burst'), burst('burst of 1024 iterations')];
  const burstClaim = 'времена прохода с серией из 1024 чтений в начале и без неё различаются меньше чем в 1,1 раза';
  expect('probe', nearlyEqual(shortBurst, noBurst), burstClaim, noBurst, shortBurst);
  const everyClaim = 'с чтением в каждой итерации проход занимает меньше 85 % времени без дополнительных чтений';
  expect('probe', burst('read in every iteration') < noBurst * 0.85, everyClaim, noBurst,
    burst('read in every iteration'));

  const foreignTitle = 'step of 128 bytes and, every 1024 iterations, reads of random blocks of the same array';
  const foreign = name => time(foreignTitle, name);
  const [slow32, fast32] = [foreign('slow stream, 32 random reads'), foreign('fast stream, 32 random reads')];
  const [slow0, fast0] = [foreign('slow stream, 0 random reads'), foreign('fast stream, 0 random reads')];
  const foreignClaim = 'без случайных чтений быстрый поток занимает меньше 85 % времени медленного, а с чтениями 32'
    + ' случайных блоков меньше 80 %';
  expect('probe', fast0 < slow0 * 0.85 && fast32 < slow32 * 0.8, foreignClaim, slow0, fast0, slow32, fast32);
  const costClaim = 'быстрый поток с 32 случайными чтениями занимает меньше 115 % времени без них';
  expect('probe', fast32 < fast0 * 1.15, costClaim, fast0, fast32);

  const distanceTitle = 'step of 128 bytes and one read every 64 iterations at +distance';
  const distance = bytes => time(distanceTitle, `+${bytes} B`);
  const close = [64, 192, 2112, 4160].map(distance);
  const closeClaim = 'с чтением на 64, 192, 2112 и 4160 байт проход занимает меньше 85 % времени'
    + ' без дополнительных чтений';
  expect('probe', close.every(ms => ms < never * 0.85), closeClaim, never, ...close);
  const gap = [16448].map(distance);
  const gapClaim = 'с чтением на расстоянии 16448 байт проход занимает 95–120 % времени без дополнительных чтений';
  expect('probe', gap.every(ms => notFaster(ms, never)), gapClaim, never, ...gap);
  const faraway = [524352, 4194368, 33554496].map(distance);
  const farawayClaim = 'с чтением на 524352, 4194368 и 33554496 байт проход занимает 95–120 % времени'
    + ' без дополнительных чтений';
  expect('probe', faraway.every(ms => notFaster(ms, never)), farawayClaim, never, ...faraway);

  const secondTitle = 'step of 128 bytes and a second read in every iteration at +offset';
  const secondAt = bytes => time(secondTitle, `second read at +${bytes} B`);
  const single = time(secondTitle, 'single read');
  const sameBlock = [8, 16, 24, 32, 40].map(secondAt);
  const sameClaim = 'второе чтение на +8, +16, +24, +32 и +40 байт замедляет шаг 128 байт более чем в 1,3 раза';
  expect('probe', sameBlock.every(ms => ms > single * 1.3), sameClaim, single, ...sameBlock);
  const neighbours = [48, 56, 64, 72, 80, 96, 192].map(secondAt);
  const neighbourClaim = 'со вторым чтением на +48, +56, +64, +72, +80, +96 и +192 байта проход занимает меньше 85 %'
    + ' времени с одним чтением';
  expect('probe', neighbours.every(ms => ms < single * 0.85), neighbourClaim, single, ...neighbours);
  const sameParity = [120, 128, 136, 256].map(secondAt);
  const parityClaim = 'второе чтение на +120, +128, +136 и +256 байт замедляет шаг 128 байт более чем в 1,3 раза';
  expect('probe', sameParity.every(ms => ms > single * 1.3), parityClaim, single, ...sameParity);

  const parityTitle = 'step of 128 bytes and a second read of a block of the same parity in every iteration';
  const parity = blocks => time(parityTitle, `second read at ${blocks} blocks`);
  const slowed = ['-32', '-8', '-4', '-2', '-1', '+1', '+2', '+4', '+8'].map(parity);
  const slowedClaim = 'второе чтение на −32, −8, −4, −2, −1, +1, +2, +4 и +8 блоков замедляет шаг 128 байт более чем'
    + ' в 1,2 раза';
  expect('probe', slowed.every(ms => ms > single * 1.2), slowedClaim, single, ...slowed);
  const decayClaim = 'на расстояниях −1, −8, −32 и +1, +4, +8 блоков с каждым более близким вторым чтением цикл'
    + ' замедляется более чем на 3 %';
  const behind = ['-1', '-8', '-32'].map(parity);
  const ahead = ['+1', '+4', '+8'].map(parity);
  const decays = values => values[0] > values[1] * 1.03 && values[1] > values[2] * 1.03;
  expect('probe', decays(behind) && decays(ahead), decayClaim, ...behind, ...ahead);

  const workTitle = 'step of 128 bytes and more work in every iteration';
  const work = name => time(workTitle, name);
  const [workSingle, withRead, withTwo, withMath] = ['single read', 'plus a read of an unrelated small array',
    'plus two reads of the unrelated array', 'plus arithmetic'].map(work);
  const readClaim = 'чтение постороннего массива замедляет шаг 128 байт больше чем в 1,15 раза';
  expect('probe', withRead > workSingle * 1.15, readClaim, workSingle, withRead);
  const twoClaim = 'цикл с двумя чтениями постороннего массива более чем в 1,2 раза дольше цикла с одним';
  expect('probe', withTwo > withRead * 1.2, twoClaim, withRead, withTwo);
  const mathClaim = 'арифметика замедляет шаг 128 байт больше чем в 1,3 раза';
  expect('probe', withMath > workSingle * 1.3, mathClaim, workSingle, withMath);

  const shiftTitle = 'step of 128 bytes that starts at a shifted index, with a second read in every iteration';
  const shifted = (shift, offset) => time(shiftTitle, `stream shifted by ${shift} B, second read at ${offset} B`);
  const pairAt = shift => ['+64', '-64'].map(offset => shifted(shift, offset));
  for (const shift of [0, 32, 64, 96]) {
    const around = pairAt(shift);
    const wide = shifted(shift, '+128');
    const shiftClaim = `при сдвиге потока на ${shift} байт проход с чтением на +64 и −64 байта занимает меньше 60 %`
      + ' времени прохода с чтением на +128 байт';
    expect('probe', around.every(ms => ms < wide * 0.6), shiftClaim, wide, ...around);
  }
  const aroundZero = pairAt(0);
  const unchangedClaim = 'после сдвига потока времена с чтением на +64 и −64 байта отличаются от времён без сдвига'
    + ' меньше чем в 1,1 раза';
  for (const shift of [32, 64, 96]) {
    const moved = pairAt(shift);
    const same = moved.every((ms, index) => nearlyEqual(ms, aroundZero[index]));
    expect('probe', same, unchangedClaim, ...aroundZero, ...moved);
  }

  const otherTitle = 'step of 128 bytes and one read every 64 iterations from another array';
  const other = [time(otherTitle, 'no extra read'), time(otherTitle, 'extra read at +64 B of the other array')];
  const otherClaim = 'с чтением из другого массива проход занимает 95–120 % времени без него';
  expect('probe', notFaster(other[1], other[0]), otherClaim, ...other);

  const content = (kind, loop) => time('content of the array', `${kind}, ${loop}`);
  const chainTitle = 'dependent chain with a step of 128 bytes and an extra read in the hops';
  const chain = name => result(chainTitle, name).ns;
  const plainChain = chain('plain chain');
  const plainClaim = 'зависимая цепочка с шагом 128 байт стоит от 6 до 12 нс на шаг';
  expect('probe', plainChain > 6 && plainChain < 12, plainClaim, plainChain);
  const triggers = ['+64 B every hop', '-64 B every hop', '+64 B every 64 hops', '+192 B every hop']
    .map(name => chain(`extra read at ${name}`));
  const l1Claim = 'шаг цепочки с чтением на +64, −64 и +192 байта или на +64 раз в 64 шага стоит меньше 3 нс';
  expect('probe', triggers.every(ns => ns < 3), l1Claim, ...triggers);
  const silent = ['+32 B every hop', '+128 B every hop'].map(name => chain(`extra read at ${name}`));
  const silentClaim = 'с чтением на +32 и +128 байт шаг цепочки занимает больше 80 % времени без него';
  expect('probe', silent.every(ns => ns > plainChain * 0.8), silentClaim, plainChain, ...silent);

  const [step64, step128, neighbour] = ['64 B', '128 B', '128 B and neighbour'].map(loop => content('random', loop));
  const slowClaim = 'на случайных значениях шаг 128 байт медленнее шага 64 байта больше чем в 1,2 раза';
  expect('probe', step128 > step64 * 1.2, slowClaim, step64, step128);
  const fastClaim = 'на случайных значениях с соседним чтением проход занимает меньше 85 % времени без него';
  expect('probe', neighbour < step128 * 0.85, fastClaim, step128, neighbour);
  for (const kind of ['zeros', 'small numbers', 'address-like', 'random again']) {
    const times = ['64 B', '128 B', '128 B and neighbour'].map(loop => [content('random', loop), content(kind, loop)]);
    const same = times.every(([reference, value]) => reference < value * 1.05 && value < reference * 1.05);
    const contentClaim = `с содержимым «${kind}» времена циклов отличаются от времён на случайных значениях меньше`
      + ' чем в 1,05 раза';
    expect('probe', same, contentClaim, ...times.flat());
  }
}

// Claims that rest on the counts of the loads that missed the first level data cache
function missClaims() {
  const rows = new Map();
  for (const row of lines('extra/l1d-misses.txt').filter(line => line.trim())) {
    const match = row.match(/^ {2}(\S+)\s+(\d+) iterations\s+(\d+) cycles\s+(\d+) load misses$/);
    if (!match) throw new Error(`Непонятная строка в записи l1d-misses: «${row}»`);
    if (rows.has(match[1])) throw new Error(`Вариант «${match[1]}» повторяется в записи l1d-misses`);
    const [iterations, cycles, misses] = [match[2], match[3], match[4]].map(Number);
    rows.set(match[1], { cycles: cycles / iterations, misses: misses / iterations });
  }
  const row = name => {
    if (!rows.has(name)) throw new Error(`Нет варианта «${name}» в записи l1d-misses`);
    return rows.get(name);
  };
  const single = row('single');
  const fast = row('neighbour-every-64');
  const same = row('same-block');
  const slowClaim = 'в медленном режиме потока на итерацию приходится 0,9–1,1 события промаха L1D';
  expect('probe', single.misses > 0.9 && single.misses < 1.1, slowClaim, single.misses);
  const fastClaim = 'в быстром режиме событий промаха L1D на итерацию 90–110 % от их числа в медленном, а тактов'
    + ' меньше 80 %';
  const sameMisses = fast.misses > single.misses * 0.9 && fast.misses < single.misses * 1.1;
  const fewerCycles = fast.cycles < single.cycles * 0.8;
  expect('probe', sameMisses && fewerCycles, fastClaim, single.misses, fast.misses, single.cycles, fast.cycles);
  const sameClaim = 'при двух чтениях одного блока событий промаха L1D на итерацию больше 150 % от их числа'
    + ' при одном чтении';
  expect('probe', same.misses > single.misses * 1.5, sameClaim, single.misses, same.misses);
}

// ---------- Mispredicted branches ----------

// The documents write «меньше 0,001» for a small estimate of mispredicted branches per element.
// The difference of the counts of two runs can make an estimate negative, so its absolute value is compared.
const RARE_MISSES = 0.001;
const missShare = misses => (Math.abs(misses) < RARE_MISSES ? `меньше ${ru(RARE_MISSES, 3)}` : ru(misses, 2));

// Groups the recorded iterations, cycles and branch misses of the runs by variant of the probe
function branchRuns() {
  const runs = new Map();
  for (const row of lines('extra/branch-misses.txt').filter(line => line.trim())) {
    const match = row.match(/^ {2}(\S+)\s+(\d+) iterations\s+(\d+) cycles\s+(\d+) branch misses$/);
    if (!match) throw new Error(`Непонятная строка в записи branch-misses: «${row}»`);
    const [iterations, cycles, misses] = [match[2], match[3], match[4]].map(Number);
    runs.set(match[1], [...runs.get(match[1]) ?? [], { iterations, cycles, misses }]);
  }
  return runs;
}

// The second run of a variant in the record makes this many times the passes of the first one
const PASSES_FACTOR = 2;

// The estimates of the mispredicted branches and of the cycles per element of every variant.
// Each is the difference of the counts of two runs divided by the number of iterations that the longer run adds.
// The difference removes only what both processes share, such as the start of the JVM.
// What differs between the two processes stays in it.
function branchCounts() {
  const runs = branchRuns();
  return variant => {
    const found = runs.get(variant) ?? [];
    if (found.length !== 2 || found[1].iterations !== PASSES_FACTOR * found[0].iterations) {
      throw new Error(`У варианта «${variant}» в записи branch-misses нужны два запуска: с N и с ${PASSES_FACTOR}N`
        + ` проходов. Итераций в записи: ${found.map(run => run.iterations).join(', ') || 'нет'}`);
    }
    const [shorter, longer] = found;
    const elements = longer.iterations - shorter.iterations;
    return {
      misses: (longer.misses - shorter.misses) / elements,
      cycles: (longer.cycles - shorter.cycles) / elements,
    };
  };
}

// Checks the claims about the mispredicted branches and gives the estimates that branchCounts() computes
function checkedBranchCounts() {
  const counts = branchCounts();
  const random = counts('branch-random').misses;
  const randomClaim = 'с запретом cmov на случайных данных ошибок предсказателя от 0,40 до 0,55 на элемент';
  expect('probe', random > 0.4 && random < 0.55, randomClaim, random);
  const others = ['branch-sorted', 'cmov-random', 'cmov-sorted'].map(variant => counts(variant).misses);
  const rareClaim = 'на отсортированных данных и по умолчанию разность по модулю меньше одной ошибки на тысячу'
    + ' элементов (числа ниже даны на тысячу)';
  const perThousand = others.map(value => value * 1000);
  expect('probe', others.every(value => Math.abs(value) < RARE_MISSES), rareClaim, ...perThousand);
  return counts;
}

// The conclusion of the slide about cycles: a loop with cmov against a loop with a predictable branch
function cmovCost(counts) {
  const cycles = variant => ru(counts(variant).cycles, 1);
  expect('probe', cycles('cmov-random') === cycles('cmov-sorted'),
    'с cmov тактов на элемент одинаково на случайных и на отсортированных данных',
    counts('cmov-random').cycles, counts('cmov-sorted').cycles);
  return `**Вывод.** Цикл с cmov не угадывает исход \`if\`, но элемент стоит ему ${cycles('cmov-random')} такта`
    + `<br>против ${cycles('branch-sorted')} у цикла с предсказуемым переходом.`;
}

// Computes the cycles per misprediction for the slide about the branch predictor
// and the mispredictions and cycles per element for the slide with the counts
function branchSlideLines() {
  const counts = branchCounts();
  const row = (loop, order, variant) => {
    const { misses, cycles } = counts(variant);
    return `| ${loop} | ${order} | ${missShare(misses)} | ${ru(cycles, 1)} |`;
  };
  const [random, sorted] = ['branch-random', 'branch-sorted'].map(counts);
  const dearer = random.cycles - sorted.cycles;
  const exactPerMiss = dearer / (random.misses - sorted.misses);
  const perMiss = Math.round(exactPerMiss);
  const sortedElementsPerMiss = Math.round(exactPerMiss / sorted.cycles);
  // The comparison of the numbers skips 2N, so the generator looks for the passes of the two runs word for word
  const title = 'Цикл с переходом и цикл с cmov в тактах';
  const passes = `показаний за ${PASSES_FACTOR}N и N проходов`;
  expect('slides', visibleSlides().some(slide => slide.split('\n').includes(`## ${title}`) && slide.includes(passes)),
    `на слайде «${title}» есть слова «${passes}»`);
  return [
    on('Процессор угадывает переход по истории'),
    `**Вывод.** На одну лишнюю ошибку предсказания пришлось около ${perMiss}`
      + ` ${plural(perMiss, 'такта', 'тактов', 'тактов')} — столько же, сколько на ${sortedElementsPerMiss}`
      + ` ${plural(sortedElementsPerMiss, 'отсортированного элемента', 'отсортированных элементов',
        'отсортированных элементов')}.`,
    on(title),
    [
      '| Настройка C2 | Данные | Ошибок на элемент | Тактов на элемент |',
      '|---|---|---|---|',
      row('`if`: переход', 'случайные', 'branch-random'),
      row('`if`: переход', 'отсортированные', 'branch-sorted'),
      row('cmov (по умолчанию)', 'случайные', 'cmov-random'),
      row('cmov (по умолчанию)', 'отсортированные', 'cmov-sorted'),
    ].join('\n'),
    on(title),
    cmovCost(counts),
  ];
}

// Marks the slide of the next texts in numbered by its title.
// Exactly one slide must have this title, also when no text follows the mark.
const on = title => ({ slide: title });

// ---------- Passages of the documents ----------

// The passages of a document: a paragraph, an item of a list or a row of a table, each with its lines joined
function passages(path) {
  return passagesOf(readFileSync(path, 'utf8'));
}

// The passages of a Markdown text: paragraphs, items of lists, rows of tables and headings.
// An HTML comment that starts a line does not join the text around it.
function passagesOf(markdown) {
  const found = [];
  let current = null;
  let open = null;
  for (const line of markdown.split('\n')) {
    if (line.startsWith('<!--')) current = null;
    const before = open;
    open = afterFence(open, line);
    // A line of a fence, a line of a code block or an empty line ends a passage
    if (before !== null || open !== null || !line.trim()) {
      current = null;
    } else if (current && !current.table && !/^(\s*([-*+]|\d+[.)])\s|\||#)/.test(line)) {
      current.lines.push(line.trim());
    } else {
      current = { table: line.startsWith('|'), lines: [line.trim()] };
      found.push(current);
      // A heading stands alone. The next line starts a new passage.
      if (line.startsWith('#')) current = null;
    }
    if (line.includes('-->')) current = null;
  }
  return found.map(passage => passage.lines.join(' ').replace(/\s+/g, ' '));
}

// The value rounded to the digits after the comma, in units of the last digit. Ties are rounded up.
// A double stores a decimal fraction approximately, so the product may fall just below a tie:
// 1.005 * 100 gives 100.49999999999999.
// So the function keeps 15 significant digits of the product before it rounds.
function lastDigits(value, digits) {
  return Math.round(Number((value * 10 ** digits).toPrecision(15)));
}

// Compares beanField and staticFinal times for weights in MADD_WEIGHTS.
// For SHIFT_WEIGHTS the generator compares the endpoints of the measured range with the numbers on the slide.
function weightClaims() {
  for (const weight of MADD_WEIGHTS) {
    const change = controlTimeChangePercent(weight);
    expect('slides', Math.abs(change) < MADD_MAX_DELTA_PERCENT,
      `в контрольном замере с весом ${weight} времена обхода со static final и с полем объекта различаются меньше чем`
        + ` на ${MADD_MAX_DELTA_PERCENT} %`,
      `изменение времени относительно поля объекта: ${precise(change)} %`);
  }
}

const controlTimeChangePercent = weight => staticTimeChangePercent('extra/ToggleWeights.json',
  { weight, size: WEIGHT_TABLE_SIZE });

// Checks the claims of the slides and of RESEARCH.md that rest on the records of results/extra
function extraClaims() {
  probeDivisions();
  probeClaims();
  cacheClaims();
  missClaims();
  checkedBranchCounts();
  weightClaims();
  sumClaims('extra/asm-sums-log.txt', 'в запуске с листингами');
  const { eighth } = fullPasses();
  const eighthJmh = jmh('StrideBench', 'stride8', { size: MEMORY_LONGS }) / 1e6;
  const sameStep = 'шаг 8 в пробе и в JMH различается меньше чем на 10 %';
  expect('25', Math.abs(eighth / eighthJmh - 1) < 0.1, sameStep, eighth, eighthJmh);
  const gc = order => jmhIn('extra/GcDefault.json', 'LocalityBench', 'sum', { size: 10000000, order });
  const [inOrder, sorted, collected] = [gc('ALLOCATION'), gc('SORTED'), gc('SORTED_THEN_YOUNG_GC')];
  expect('slides', sorted > inOrder * 2, 'с G1 сортировка замедляет обход списка больше чем вдвое', sorted, inOrder);
  const part = (sorted - collected) / (sorted - inOrder);
  const claim = 'с G1 и молодым поколением по умолчанию возвращается 10–80 % времени, потерянного после сортировки';
  expect('slides', part > 0.1 && part < 0.8, claim, part);
  const slow = (path, after = 0) => slowWindows(demoRun(path).windows).filter(window => window.end > after).length;
  const controlClaim = 'в основном замере демо есть медленное окно после второго переключения на вес 0';
  // The second switch to the weight 0 comes at 9 s
  expect('slides', slow('live/toggle.txt', 9) > 0, controlClaim);
  for (const variant of ['no-osr', 'single-compiler', 'notify10']) {
    expect('slides', slow(`extra/demo-${variant}.txt`) === 0, `в варианте демо ${variant} медленного окна нет`);
  }
  gcLayoutClaims();
  slowWindowClaims();
  const model = slowCallModel();
  expect('demo', model.measured[0] < model.measured[1] && model.measured[1] < model.measured[2],
    'вызов в окне дорожает с ростом Tier0BackedgeNotifyFreqLog от 10 к 11 и к 12', ...model.measured);
  expect('demo', Math.abs(model.predicted / model.measured[1] - 1) < DEMO_FIT,
    'время вызова в окне при Tier0BackedgeNotifyFreqLog=11 отличается от прямой по 2^N через 10 и 12 меньше чем на'
      + ` ${100 * DEMO_FIT} %`,
    model.predicted, ...model.measured);
  const [unsorted, ordered] = [false, true].map(sortedData => {
    const params = { size: 1000000, sorted: sortedData };
    const without = jmhIn('extra/BranchNoSuperWord.json', 'BranchBench', 'sumIfLarge', params);
    const [row] = jmhRows('extra/BranchNoSuperWord.json').filter(each => each.benchmark.endsWith('.sumIfLarge')
      && each.params.size === '1000000' && each.params.sorted === String(sortedData));
    expect('slides', row.jvmArgs.findLast(arg => arg.endsWith('UseSuperWord')) === '-XX:-UseSuperWord',
      'замер без векторизации снят с -XX:-UseSuperWord', row.jvmArgs.join(' '));
    const same = branchBench('sumIfLarge', sortedData);
    expect('slides', without < same * 1.25 && without > same / 1.25,
      'без векторизации время отличается меньше чем в 1,25 раза', without, same);
    return without;
  });
  const noGain = `без векторизации сортировка не ускоряет цикл больше чем на ${100 * SORTED_GAIN} %`;
  expect('slides', ordered >= unsorted * (1 - SORTED_GAIN), noGain, unsorted, ordered);

  const records = ['jmh/StrideBench.json', 'extra/StrideVectorized.json'];
  for (const size of [CACHE_LONGS, MEMORY_LONGS]) {
    const [plain, forced] = records.map(path => jmhIn(path, 'StrideBench', 'stride1', { size }));
    const ratio = Math.max(forced, plain) / Math.min(forced, plain);
    expect('slides', ratio < 1.25,
      `с AutoVectorizationOverrideProfitability=2 время шага 1 на массиве из ${size} чисел отличается от времени без`
        + ' флага меньше чем в 1,25 раза',
      `отношение ${ru(ratio, 3)}`, `с флагом ${time(forced)}`, `без флага ${time(plain)}`);
  }
}

// Checks the slide titles that the documents quote.
// The quotations are in the command table of README.md and after the word «слайд» in the documents.
// The generator strips a trailing ellipsis and checks the remaining text against the start of the title.
// It checks other quotes against the full title.
function titleClaims() {
  const titles = visibleLines()
    .filter(line => /^##? /.test(line))
    .map(line => line.replace(/^##? /, ''));
  const rows = readFileSync('README.md', 'utf8').split('\n').filter(line => line.startsWith('| `make'));
  const inTable = rows.flatMap(row => [...row.split('|')[2].matchAll(/«([^»]+)»/g)].map(match => match[1]));
  const documents = ['README.md', 'RESEARCH.md', 'GLOSSARY.md', 'OPEN-QUESTIONS.md', 'AUTHORING.md', 'ANSWERS.md'];
  const inText = documents.flatMap(file => passages(file))
    .flatMap(passage => [...passage.matchAll(/(?<![\p{L}])[Сс]лайд\p{L}* «([^»]+)»(?: и «([^»]+)»)?/gu)])
    .flatMap(match => match.slice(1).filter(Boolean));
  if (inTable.length === 0) throw new Error('В таблице команд README нет названий слайдов');
  if (inText.length === 0) throw new Error('В тексте документов после слова «слайд» нет названий');
  const names = (quoted, title) => (quoted.endsWith('…')
    ? title.startsWith(quoted.replace(/ ?…$/, ''))
    : title === quoted);
  const missing = [...inTable, ...inText].filter(quoted => !titles.some(title => names(quoted, title)));
  if (missing.length > 0) throw new Error(`Документы называют слайды, которых нет: ${missing.join('; ')}`);
}

// ---------- Listings on the slides ----------

// A line of a listing for comparison, with one space between words.
// A line of assembly also loses its offset and its comment, and a jump loses its target, the last operand:
// the slide may name the target by a label where the file has an offset.
function listingLine(row, assembly) {
  if (!assembly) return row.trim().replace(/\s+/g, ' ');
  const code = row.replace(/^\s*\+0x[0-9a-f]+:/, '').replace(/\s*(\/\/|;).*$/, '').trim().replace(/\s+/g, ' ');
  const mnemonic = code.split(' ')[0];
  if (/^(b|b\.\w+|bl)$/.test(mnemonic)) return mnemonic;
  return /^(cbz|cbnz|tbz|tbnz)$/.test(mnemonic) ? code.replace(/, [^,]+$/, '') : code;
}

// Every listing of the slides that has a comment <!-- listing: path --> before it repeats lines of that file.
// A listing is a fenced block or an HTML block <pre><code class="language-text">,
// where <mark> highlights parts of lines.
// The lines of the slide go in the order of the file.
// A line that holds only «…» stands for any number of skipped lines,
// and lines of the slide without such a line between them are adjacent in the file.
// A «…» inside a line of the slide stands for a skipped part of the same line of the file.
// A label line of a listing has no counterpart.
function listingClaims() {
  const slides = readFileSync('slides/slides.md', 'utf8');
  const fenced = [...slides.matchAll(/<!-- listing: (\S+) -->\n```(\w+)\n([\s\S]*?)\n```/g)];
  const tagged = /<!-- listing: (\S+) -->\n<pre><code class="language-(\w+)">([\s\S]*?)<\/code><\/pre>/g;

  // Removes the marks of an HTML listing and restores its three escaped characters.
  // A raw < is refused, because a browser can take a part of the log for a tag.
  const plain = (path, html) => {
    const text = html.replace(/<\/?mark>/g, '');
    const raw = text.split('\n').find(row => row.includes('<'));
    if (raw !== undefined) {
      throw new Error(`В slides/slides.md HTML-листинг из ${path} содержит знак <: его нужно записать как &lt;.`
        + ` Получена строка: ${raw}`);
    }
    return text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  };

  const same = (row, line) => (row.includes('…')
    ? new RegExp(`^${row.split('…').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(line)
    : row === line);

  const blocks = [...fenced, ...[...slides.matchAll(tagged)].map(([all, path, language, body]) =>
    [all, path, language, plain(path, body)])];
  // A mark with other spaces counts too: it fails the check, so its block does not drop out of it silently
  const lone = [...slides.matchAll(/<!--\s*listing\b[^\n]*/g)]
    .find(mark => !blocks.some(([all]) => slides.startsWith(all, mark.index)));
  if (lone) {
    throw new Error('Пометка listing пишется как <!-- listing: путь -->, и сразу за ней без пустой строки идёт блок'
      + ` кода. В строке ${slides.slice(0, lone.index).split('\n').length} стоит «${lone[0]}»`);
  }
  if (blocks.length === 0) throw new Error('На слайдах нет листингов с пометкой listing');
  for (const [, path, language, body] of blocks) {
    const assembly = language === 'armasm';
    const shown = body.split('\n')
      .map(row => (row.trim() === '…' ? '…' : listingLine(row, assembly)))
      .filter(row => row && !(assembly && /^\S+:$/.test(row)));
    if (shown.every(row => row === '…')) {
      throw new Error(`В листинге из ${path} на слайде нет строк для сверки с файлом`);
    }
    const source = readFileSync(path, 'utf8').split('\n').map(row => listingLine(row, assembly)).filter(row => row);
    const matches = (from, at) => {
      if (from === shown.length) return true;
      if (shown[from] === '…') return Array.from({ length: source.length - at + 1 }, (_, skip) => skip)
        .some(skip => matches(from + 1, at + skip));
      return at < source.length && same(shown[from], source[at]) && matches(from + 1, at + 1);
    };
    const found = Array.from({ length: source.length }, (_, start) => start).some(start => matches(0, start));
    if (!found) throw new Error(`Листинг со строкой «${shown[0]}» не повторяет ${path}`);
  }
}

// The mnemonics of the jumps of a listing
const JUMP = /^(b|b\.\w+|cbz|cbnz|tbz|tbnz)$/;

// The instructions of a listing of hsdis: the offset, the mnemonic, the operands, the offset of the jump target and
// the comment of the line
function instructions(name) {
  return readFileSync(`results/extra/asm-${name}.s`, 'utf8').split('\n').flatMap((row, line) => {
    const match = row.match(/^\+0x([0-9a-f]+): (\S+) ?([^;]*?) *(?:;(.*))?$/);
    if (!match) return [];
    const target = match[3].match(/#\+0x([0-9a-f]+)$/);
    const at = parseInt(match[1], 16);
    const note = match[4] ?? '';
    return [{ at, op: match[2], args: match[3], line, note, target: target ? parseInt(target[1], 16) : null }];
  });
}

// The operands of an instruction of a listing
function operands(row) {
  return row.args.split(', ');
}

// The loads and the stores of a pair of registers
const PAIRS = /^(ldp|ldnp|ldpsw|stp|stnp)$/;

// The multiplications of integers, with or without an addition or a subtraction and with a long or a high result
const MULTIPLY = /^(mul|madd|msub|mneg|[su]mull|[su]maddl|[su]msubl|[su]mnegl|[su]mulh)$/;
// The multiplications that add their product to their last operand or subtract it from that operand
const ACCUMULATE = /^(madd|msub|[su]maddl|[su]msubl)$/;

// The registers that an instruction writes: both targets of a load of a pair and the first operand of the others that
// write. A load or a store with write-back, such as [x4, #4]! or [x4], #4, also writes the base register of its
// address.
function written(row) {
  const flagsOnly = /^(cmp|cmn|tst|ccmp|ccmn|fcmp|fcmpe|fccmp|fccmpe)$/;
  const targets = PAIRS.test(row.op) && /^ld/.test(row.op) ? operands(row).slice(0, 2)
    : flagsOnly.test(row.op) || /^(str\w*|stur\w*|stp|stnp|nop|ret|bl|blr|br|b|b\.\w+|cbz|cbnz|tbz|tbnz)$/.test(row.op)
      ? [] : operands(row).slice(0, 1);
  const base = row.args.match(/\[(\w+)(?:, [^\]]*)?\]!|\[(\w+)\], /);
  return base ? [...targets, base[1] ?? base[2]] : targets;
}

// The instructions that change only a part of the register they write: movk and the moves of bit fields.
// They read the value of that register too.
const KEEPS = /^(movk|bfi|bfxil|bfm|bfc)$/;

// The operands whose values an instruction reads besides its address: the ones after the first, and the first one
// too for the instructions that keep a part of it
function sources(row) {
  return operands(row).slice(KEEPS.test(row.op) ? 0 : 1);
}

// Whether two names are one register: w8 is the lower half of x8, and d16, q16, v16.2d and its lane v16.d[0] name
// one vector register
function sameRegister(a, b) {
  const plain = name => name.replace(/^[xw](\d+)$/, '$1').replace(/^[vqdshb](\d+)(\.\w+(\[\d+\])?)?$/, 'v$1');
  return plain(a) === plain(b);
}

// The instructions that may run right before a row: the one above it unless that one never goes on,
// and every jump to the row
function before(rows, i) {
  return [
    ...i > 0 && !/^(b|br|ret)$/.test(rows[i - 1].op) ? [i - 1] : [],
    ...rows.flatMap((each, j) => (JUMP.test(each.op) && each.target === rows[i].at ? [j] : [])),
  ];
}

// The instructions that may run right after a row: the one below it unless the row never goes on, and the target of
// a jump
function after(rows, i) {
  const target = JUMP.test(rows[i].op) ? rows.findIndex(row => row.at === rows[i].target) : -1;
  return [
    ...i + 1 < rows.length && !/^(b|br|ret)$/.test(rows[i].op) ? [i + 1] : [],
    ...target >= 0 ? [target] : [],
  ];
}

// Whether every way from one row to another passes a third row. The walk goes back from the second row along every
// way and stops at the third row or at the first one: a way that reaches the first row misses the third.
// From a row to itself the ways are the cycles through it, such as the iterations of a loop that reads an element.
function passes(rows, from, to, row) {
  return !reachingWhere(rows, to, each => each === row || each === from).includes(from);
}

// Whether a register keeps its value from one row to another: on every way back from the second row the walk meets
// the first row before any write of the register. A way that does not pass the first row fails.
function keeps(rows, register, from, to) {
  const found = reachingWhere(rows, to, row => row === from || written(row).some(each => sameRegister(each, register)));
  return found.length === 1 && found[0] === from;
}

// The rows on the ways from one row to another: the rows that the first one reaches before the second one and that
// reach the second one. From a row to itself these are the rows of the cycles through it. A way that meets one of
// the stop rows ends there, and the stop rows are not on the ways.
function between(rows, from, to, stops = []) {
  const walk = (start, next, stop) => {
    const seen = new Set();
    const queue = next(start);
    while (queue.length > 0) {
      const at = queue.pop();
      if (seen.has(at) || stops.includes(rows[at])) continue;
      seen.add(at);
      if (at !== stop) queue.push(...next(at));
    }
    return seen;
  };
  const [first, last] = [rows.indexOf(from), rows.indexOf(to)];
  const ahead = walk(first, i => after(rows, i), last);
  const behind = walk(last, i => before(rows, i), first);
  return rows.filter((row, i) => ahead.has(i) && behind.has(i) && row !== from && row !== to);
}

// Whether a way from one row reaches another one before it meets one of the stop rows
function reaches(rows, from, row, stops = []) {
  const seen = new Set();
  const queue = [rows.indexOf(from)];
  while (queue.length > 0) {
    const at = queue.pop();
    if (at < 0 || seen.has(at)) continue;
    if (rows[at] === row) return true;
    seen.add(at);
    if (!stops.includes(rows[at])) queue.push(...after(rows, at));
  }
  return false;
}

// Whether a jump goes around a row: no way from the target of the jump reaches the row before one of the stop rows,
// such as the read that starts the next turn of the loop. The order of the rows in the listing does not matter: code
// outside the loop may lead back in front of the row.
function skips(rows, jump, row, stops) {
  const target = rows.find(each => each.at === jump.target);
  return target !== undefined && !reaches(rows, target, row, stops);
}

// The instructions of the rows that reach a row and for which a test holds. The function walks back along every way
// to the row and stops each way at the first such instruction. A way to the first row without one gives null.
// The instructions on the ways for which the second test holds come too, and the ways go on past them.
function reachingWhere(rows, row, test, take = () => false) {
  const found = new Set();
  const seen = new Set();
  const back = at => {
    if (at === 0) found.add(null);
    return before(rows, at);
  };
  const queue = back(rows.indexOf(row));
  while (queue.length > 0) {
    const at = queue.pop();
    if (seen.has(at)) continue;
    seen.add(at);
    if (test(rows[at])) found.add(rows[at]);
    else {
      if (take(rows[at])) found.add(rows[at]);
      queue.push(...back(at));
    }
  }
  return [...found];
}

// The writes of a register that reach a row. A way to the entry of the method without a write gives null:
// the register holds an argument.
function reaching(rows, row, register) {
  return reachingWhere(rows, row, each => written(each).some(name => sameRegister(name, register)));
}

// A register operand: x0 or w0, or a register of the vector unit such as d0, s1, q2, v3.4s or its lane v3.s[1]
const REGISTER = /^([xw]\d+|[vqdshb]\d+(\.\w+(\[\d+\])?)?)$/;

// The bytes of the stack that a load or a store takes: the base register, sp or fp, and the offsets of the first byte
// and of the byte past the last one from that register. null for an access of other memory, undefined for an access
// of the stack whose bytes the function cannot tell: one by a register offset or with a write-back of the base, such
// as [sp, #-16]! or [sp], #16.
function stackBytes(row) {
  if (!/^(ld|st)/.test(row.op) || !/\[(sp|fp)\b/.test(row.args)) return null;
  const match = row.args.match(/\[(sp|fp)(?:, (#-?(?:0x[0-9a-f]+|\d+)))?\]$/);
  if (!match) return undefined;
  const [, base, offset] = match;
  const registers = operands(row).slice(0, PAIRS.test(row.op) ? 2 : 1);
  const named = registers[0].match(/^([xwdshbq])(?:\d+|zr)$/)?.[1];
  const width = /^(ld|st)u?rs?b$/.test(row.op) ? 1 : /^(ld|st)u?rs?h$/.test(row.op) ? 2
    : /^ld(u?rsw|psw)$/.test(row.op) ? 4 : { x: 8, d: 8, w: 4, s: 4, h: 2, b: 1, q: 16 }[named] ?? 8;
  const from = offset ? immediate(offset) : 0;
  return { base, from, to: from + width * registers.length };
}

// Whether two runs of bytes of the stack share a byte: they count from the same base register
function overlap(a, b) {
  return a.base === b.base && a.from < b.to && b.from < a.to;
}

// The stores that may give a load from the stack its value, and the other rows where the walk back from the load
// stops. The walk goes back along every way and takes every store whose bytes overlap the bytes of the load or whose
// bytes it cannot tell. A way ends at a store that covers all the bytes of the load, at a write of the base register
// of the load such as a change of sp, at a row that a test picks, or at the entry of the method, which gives null.
// V8 keeps registers in slots of the stack around a call of the runtime.
function stackStores(rows, load, stop = () => false, bytes = stackBytes(load)) {
  const put = row => (/^st/.test(row.op) ? stackBytes(row) : null);
  const covers = row => Boolean(put(row)) && put(row).base === bytes.base && put(row).from <= bytes.from
    && bytes.to <= put(row).to;
  const touches = row => put(row) === undefined || (Boolean(put(row)) && overlap(put(row), bytes));
  return reachingWhere(rows, load, row => stop(row) || written(row).includes(bytes.base) || covers(row), touches);
}

// The registers that a store puts into memory
function stored(row) {
  return operands(row).slice(0, PAIRS.test(row.op) ? 2 : 1);
}

// The bytes of the register at a position of an access of the stack, such as the second register of a pair
function slotAt(row, i) {
  const bytes = stackBytes(row);
  const registers = operands(row).slice(0, PAIRS.test(row.op) ? 2 : 1);
  if (!bytes) return bytes;
  const width = (bytes.to - bytes.from) / registers.length;
  return { base: bytes.base, from: bytes.from + i * width, to: bytes.from + (i + 1) * width };
}

// The bytes of a register that a load from the stack writes, such as one register of a pair. The bytes of the whole
// access when the register is not one of its registers or when the bytes of the access are not known.
function slotOf(row, register) {
  const i = operands(row).slice(0, PAIRS.test(row.op) ? 2 : 1).findIndex(each => sameRegister(each, register));
  return i < 0 ? stackBytes(row) : slotAt(row, i);
}

// The registers of a store whose bytes a register of a load from the stack takes: of a pair, only the register at the
// position whose slot holds those bytes, even when a pair stores one register twice. All of them when the bytes of
// either access are not known.
function storedInto(store, load, register) {
  const taken = slotOf(load, register);
  if (!stackBytes(store) || !taken) return stored(store);
  return stored(store).filter((each, i) => overlap(slotAt(store, i), taken));
}

// Whether a store that stackStores found for a load from the stack puts an x register into the very bytes that the
// load takes into an x register. Such a store overlaps the bytes of the load, so the same first byte is enough.
function sameSlot(store, load) {
  const [put, taken] = [store, load].map(row => (row === null ? null : stackBytes(row)));
  return /^stu?r$/.test(store?.op) && /^ldu?r$/.test(load.op) && Boolean(put) && Boolean(taken)
    && [store, load].every(row => /^x\d+$/.test(operands(row)[0])) && put.from === taken.from;
}

// Whether a load from the stack gives a register back the value that it had when a way left a loop at its jump back:
// on every way back from the load to that jump a store of the same x register into the same bytes comes first
function restores(rows, back, row) {
  const stores = stackBytes(row) ? stackStores(rows, row, each => each === back) : [];
  return stores.length > 0 && stores.every(store => sameSlot(store, row) && operands(store)[0] === operands(row)[0]);
}

// Whether a register keeps its value on the ways around a loop through code outside its body, such as the call of
// the runtime when the loop is interrupted: every write of the register there loads it back from the bytes of the
// stack where the way stored it
function keptAround(rows, body, register) {
  const back = body.at(-1);
  return between(rows, back, back)
    .filter(row => !body.includes(row) && written(row).some(each => sameRegister(each, register)))
    .every(row => restores(rows, back, row));
}

// The rows of the turns of a loop in the order of the listing: the range from the target of its jump back to the jump
// and the rows on the ways from the jump back to itself, such as a part of the body that the compiler moved before the
// loop or after the method. A way ends at code before the target that the method runs before it reaches the loop,
// such as the work of an outer loop before this one: a way from the start of the method reaches that code without
// passing the range of the loop.
function turnRows(rows, back) {
  const range = rows.filter(row => row.at >= back.target && row.at <= back.at);
  const early = new Set();
  const queue = [0];
  while (queue.length > 0) {
    const at = queue.pop();
    if (early.has(at) || range.includes(rows[at])) continue;
    early.add(at);
    queue.push(...after(rows, at));
  }
  const around = between(rows, back, back, rows.filter((row, i) => row.at < back.target && early.has(i)));
  return rows.filter(row => range.includes(row) || around.includes(row));
}

// An element of an array is a load of any width from the sum of two registers: in the address itself, or with the base
// of the address written by an add of two registers on one of the ways to the load, itself or through copies by mov,
// adds or subs of a number and loads or stores that move that base by a number, such as [x9], #4, with any offset and
// with or without a change of the base. An add or a sub that also sets the flags, such as adds, computes the same
// address. The second register of a sum may be shifted or extended, as a 32-bit index is by uxtw. The loads of fields,
// of the stack and of the byte of an interrupt take a number offset from a base that no such add writes.
const SUMMAND = '(?:x\\d+(?:, (?:lsl|lsr|asr) #\\d+)?|[xw]\\d+, [su]xt[bhwx](?: #\\d+)?)';
const SUMMED_ADDRESS = new RegExp(`\\[x\\d+, ${SUMMAND}\\]$`);
const SUMMED_BASE = new RegExp(`^x\\d+, x\\d+, ${SUMMAND}$`);
function summed(rows, row, register, seen = new Set()) {
  return reaching(rows, row, register).some(write => write !== null
    && !seen.has(write) && ((/^adds?$/.test(write.op) && SUMMED_BASE.test(write.args))
      || (((write.op === 'mov' && /^x\d+, x\d+$/.test(write.args))
        || (/^(adds?|subs?)$/.test(write.op) && /^x\d+, x\d+, #-?\w+(?: \(-?\d+\))?$/.test(write.args)))
        && summed(rows, write, operands(write)[1], new Set([...seen, write])))
      || (/^(ld|st)/.test(write.op) && new RegExp(`\\[${register}(?:, #-?\\w+\\]!|\\], #-?\\w+)$`).test(write.args)
        && summed(rows, write, register, new Set([...seen, write])))));
}
function arrayValue(rows, row) {
  if (!/^ld/.test(row.op)) return false;
  if (SUMMED_ADDRESS.test(row.args)) return true;
  const base = row.args.match(/\[(x\d+)(?:, #-?\w+)?\](?:!|, #-?\w+)?$/)?.[1];
  return base !== undefined && summed(rows, row, base);
}

// The instructions that set the flags which a conditional instruction reads
const FLAGS = /^(cmp|cmn|tst|ccmp|ccmn|adds|subs|ands|bics|negs|adcs|sbcs|ngcs|fcmp|fcmpe|fccmp|fccmpe)$/;

// The conditional selects: they give one of two registers, changed or not, by the flags
const SELECTS = /^(csel|csinc|csinv|csneg|fcsel)$/;

// The registers whose values an instruction takes: its sources without the condition of a conditional instruction.
// A zero register such as xzr stays in the list as a value that comes from nowhere.
function picked(row) {
  return sources(row).filter(operand => /^([xwdsqv]\d+|[xw]zr)$/.test(operand));
}

// The conditional instructions: they read the flags to pick or make a value or to set the flags anew
const CONDITIONAL =
  /^(cset|csetm|csel|csinc|csinv|csneg|cinc|cinv|cneg|fcsel|adc|adcs|sbc|sbcs|ngc|ngcs|ccmp|ccmn|fccmp|fccmpe)$/;

// The one instruction whose flags reach a conditional instruction along every way to it, or null
function flagsOf(rows, row) {
  const found = reachingWhere(rows, row, each => FLAGS.test(each.op));
  return found.length === 1 ? found[0] : null;
}

// The jumps of a listing that lead past one row up to another one, from anywhere in the listing.
// The code between the two rows that a check reads in the order of the listing must have none: a way that enters it
// in the middle skips its first part.
function entries(rows, from, to) {
  return rows.filter(row => JUMP.test(row.op) && row.target > from.at && row.target <= to.at);
}

// The innermost loops of a listing: for every jump back that makes a loop and holds no other loop, the instructions
// from its target to the jump. A jump back makes a loop when a way from its target comes back to it, through code
// outside the range too: C2 may put a block of the loop after it. A jump back to a block that never comes back, such
// as the return from an empty array, makes no loop. A jump back makes a loop inside another one when a way from its
// target comes back to it without leaving the code between them. A jump back to a block that leaves that code, such
// as a block of an if that C2 put before the check, makes no loop there, so it leaves the outer loop in the list.
function innermostLoops(rows) {
  const range = jump => rows.filter(row => row.at >= jump.target && row.at <= jump.at);
  const jumps = rows.filter(row => JUMP.test(row.op) && row.target !== null && row.target < row.at
    && reaches(rows, range(row)[0], row));
  const loops = jump => reaches(range(jump), range(jump)[0], jump);
  return jumps
    .filter(jump => !jumps.some(inner => inner !== jump && inner.target >= jump.target && inner.at <= jump.at
      && loops(inner)))
    .map(range);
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
// the counter moved by a constant or the result of an addition or of an XOR.
// A sum is a register whose value at the end is built from its own value at the start.
//
// The main loop is the innermost loop that loads the most longs.
// The function throws for an instruction that it does not know and for a jump inside the loop.
// It also throws for a load that is not a long of the array at the counter and
// for a condition of the loop that does not compare the counter.
// That differs from a loop that it reads and that has other sums than expected.
//
// A mask is any register that the loop leaves as it is.
// The function names the origins of the base of the array and of every mask as origin() describes them.
function sumLoop(name) {
  const rows = instructions(name);
  const fail = reason => new Error(`Цикл в asm-${name}.s не разобран: ${reason}`);
  const load = /^(ldr|ldur|ldp)$/;
  // The loop with the most loads is taken as the main one: a load of a pair counts as two
  // and any other mnemonic that starts with ld counts as one.
  // The count includes the loads that the code below does not parse:
  // without them a short tail could outrank a main loop that has such loads.
  const longs = body => body.reduce((total, row) => total + (row.op === 'ldp' ? 2 : /^ld/.test(row.op) ? 1 : 0), 0);
  // The main loop is chosen among all the innermost loops, whatever jump closes them. Only then the jump that closes
  // it must be b.lt, which reads the flags of the comparison just before it.
  const body = innermostLoops(rows).sort((a, c) => longs(c) - longs(a))[0];
  if (!body) throw fail('нет перехода назад');
  if (body.at(-1).op !== 'b.lt') throw fail(`цикл закрывает переход ${body.at(-1).op}, разбирается только b.lt`);
  if (body[0].at !== body.at(-1).target) throw fail('в листинге нет первой инструкции цикла');
  // An iteration must be a straight line, so the only jump is the one that closes the loop
  if (body.slice(0, -1).some(row => JUMP.test(row.op))) throw fail('переход внутри цикла');
  // No way leads into the iteration past its first instruction
  if (entries(rows, body[0], body.at(-1)).length > 0) throw fail('в середину цикла ведёт переход');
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
  if (loaded.length === 0) throw fail('в цикле нет загрузок');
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
    return [{ shape, longs: longsOf, masks: [...masks] }];
  });
  const taken = sums.flatMap(sum => sum.longs);
  const offsets = taken.map(long => long.offset).sort((a, c) => a - c);
  // The loop takes every long once when every load ends in a sum, the offsets go in steps of 8 bytes and their number
  // is the step of the counter
  const everyLong = taken.length === loaded.length && new Set(taken).size === loaded.length
    && offsets.length === step && offsets.every((offset, i) => offset === offsets[0] + 8 * i);
  const from = register => origin(rows, register, body[0].at, fail);
  return { step, everyLong, array: from(loaded[0].base.array.register),
    sums: sums.map(sum => ({ shape: sum.shape, masks: sum.masks.map(from) })) };
}

// Where the value of a register comes from at the given offset of a method.
// The result is the name of a register that no code before the offset sets, such as x1 with the first argument,
// the origin of an object with # and the offset of its field, such as x1#0x10,
// or the name of a class for the address of its java.lang.Class object.
// The code before the offset may set the register once: by a move, by the load of a field, by the decoding of a
// compressed reference or by the instructions that build the address of the object of a class. The code from which a
// way leads back to the offset, such as the end of an outer loop, must not set it at all.
// HotSpot keeps the base of compressed references in x27.
// The value of a 32-bit load is a compressed reference here, so the code must decode it before its use.
// The argument compressed says that the code decodes the value of the register.
function origin(rows, register, before, fail, compressed = false) {
  const earlier = rows.filter(row => row.at < before);
  if (earlier.some(row => /^blr?$/.test(row.op))) throw fail('вызов до цикла');
  // written() also takes both registers of a load of a pair and the base register of an address with a write-back
  const writes = earlier.filter(row => written(row).some(operand => operand.match(/^[xw](\d+)$/)?.[1] === register));
  const undecodable = () => fail(`декодируется значение x${register}, а это не сжатая ссылка`);
  // A way back from code at or after the offset may bring another value, also to a register that holds an argument
  const start = rows.find(row => row.at === before);
  if (start && reaching(rows, start, `x${register}`).some(row => row !== null && row.at >= before)) {
    throw fail(`регистр x${register} пишет и код, откуда путь ведёт назад, к +0x${before.toString(16)}`);
  }
  if (writes.length === 0) {
    if (compressed) throw undecodable();
    return `x${register}`;
  }
  if (writes.some(row => misses(rows, before, row.at))) {
    throw fail(`запись регистра x${register} можно обойти до чтения`);
  }

  // A mov writes the first part of the address of an object, and the movk instructions after it complete the address.
  // The comment of the mov names the object.
  const [{ op, args, at, note }, ...rest] = writes;
  const mirror = note.match(/\{oop\(a 'java\/lang\/Class'\{0x[0-9a-f]+\} = '([^']+)'\)\}/);
  if (op === 'mov' && mirror && rest.every(row => row.op === 'movk')) {
    if (compressed) throw undecodable();
    return mirror[1];
  }
  if (rest.length > 0) throw fail(`регистр x${register} до цикла записан несколько раз`);
  const move = op === 'mov' && args.match(/^x\d+, x(\d+)$/);
  if (move) return origin(rows, move[1], at, fail, compressed);
  const decoded = op === 'add' && args.match(/^x\d+, x27, x(\d+), lsl #3$/);
  if (decoded) {
    if (compressed) throw undecodable();
    return origin(rows, decoded[1], at, fail, true);
  }
  const field = op === 'ldr' && args.match(/^[wx]\d+, \[x(\d+), #(0x[0-9a-f]+|\d+)\]$/);
  if (field) {
    if (args.startsWith('w') !== compressed) {
      throw compressed ? undecodable() : fail(`сжатая ссылка в x${register} читается без декодирования`);
    }
    return `${origin(rows, field[1], at, fail)}#0x${Number(field[2]).toString(16)}`;
  }
  throw fail(`регистр x${register} задаёт инструкция ${op} ${args}`);
}

// Whether execution can reach the offset `to` from the start of the method without passing the offset `miss`
function misses(rows, to, miss) {
  const byOffset = new Map(rows.map(row => [row.at, row]));
  const seen = new Set();
  const queue = [rows[0].at];
  while (queue.length > 0) {
    const at = queue.pop();
    if (at === miss || seen.has(at) || !byOffset.has(at)) continue;
    if (at === to) return true;
    seen.add(at);
    const { op, target } = byOffset.get(at);
    // The instructions adr and ldr name data by an operand like #+0x40, so only the operand of a jump is a way to go on
    if (target !== null && JUMP.test(op)) queue.push(target);
    // A jump without a condition and a return do not go on to the next instruction
    if (!/^(b|br|ret)$/.test(op)) queue.push(at + 4);
  }
  return false;
}

// Claims of the slides about the machine code that TurboFan made of the loops of node/branch.js and about their times.
// The command make record-node-branch-asm saves both listings and a log that starts with the Node.js version.
function v8BranchClaims() {
  // The main loop is the code from the target of the first conditional jump back to that jump.
  // The loop keeps the whole listing in all: the checks follow every way to a row, from outside the loop as well.
  // It keeps in turn the rows on every way of a turn in the order of the listing: the loop and code outside it, such
  // as a part of the body that the compiler moved after the method.
  const loop = name => {
    const rows = instructions(name);
    const back = rows.find(row => /^(b\.\w+|cbz|cbnz|tbz|tbnz)$/.test(row.op) && row.target !== null
      && row.target < row.at);
    const body = rows.filter(row => row.at >= back?.target && row.at <= back?.at);
    return Object.assign(body, { all: rows, turn: back === undefined ? [] : turnRows(rows, back) });
  };
  // The comparisons of an element with 128, each with the instructions behind it.
  // The list also names the compared registers and tells whether each element of the loop is compared after its first
  // read, before the next element is read: the comparison takes the register that the read wrote, every way from the
  // read back to it passes the comparison, and the instruction right after the comparison reads its flags on every way
  // to it. The reads and the comparisons are those on every way of a turn.
  // A read of the element of another read of the loop, which sameElement tells, reads that element again, so it does
  // not count. A load of a pair reads two elements, which the check does not tell apart, so the loop fails.
  const compared = loopRows => {
    const rows = loopRows.turn;
    const at = rows.flatMap((row, i) => (row.op === 'cmp' && /^w\d+, #0x80\b/.test(row.args) ? [i] : []));
    const elementReads = rows.filter(row => arrayValue(loopRows.all, row));
    const again = row => elementReads.some(first => first !== row && sameElement(loopRows.all, first, row));
    const reads = rows.flatMap((row, i) => (elementReads.includes(row) && !again(row) ? [i] : []));
    const register = i => rows[i].args.split(', ')[0];
    // An element of Int32Array takes four bytes: a load of another width reads another number
    const fourBytes = row => (/^ldu?r$/.test(row.op) && /^w\d+, /.test(row.args))
      || (/^ldu?rsw$/.test(row.op) && /^x\d+, /.test(row.args));
    // No instruction between the read and the comparison writes the register of the element
    const each = !elementReads.some(row => PAIRS.test(row.op)) && elementReads.every(fourBytes)
      && reads.length === at.length
      && reads.every((read, n) => read < at[n] && !(reads[n + 1] < at[n])
        && sameRegister(register(read), register(at[n]))
        && keeps(loopRows.all, register(read), rows[read], rows[at[n]])
        && passes(loopRows.all, rows[read], rows[read], rows[at[n]])
        && rows[at[n] + 1] !== undefined && flagsOf(loopRows.all, rows[at[n] + 1]) === rows[at[n]]);
    return Object.assign(at.map(i => rows.slice(i + 1)),
      { elements: at.map(register), each, reads: reads.map(i => rows[i]) });
  };
  // The kind of a read of an element: the instruction, the kind of the register that it writes, such as w for 32 bits,
  // and the part of its address after the base register, such as x8, lsl #2]. The registers of the index in that part.
  const tail = read => read.args.replace(/^\w+, \[x\d+/, '');
  const form = read => `${read.op} ${read.args[0]}${tail(read)}`;
  const indexes = read => [...tail(read).matchAll(/[xw]\d+/g)].map(([name]) => name);

  // The registers that give the start of the array to a read of an element, and the row from which they must keep
  // their values. When the only write of the base register that reaches the read is an add of two other registers,
  // these are the two registers.
  const start = (rows, read) => {
    const [, base] = read.args.match(/\[(x\d+)/);
    const writes = reaching(rows, read, base);
    const add = writes.length === 1 ? writes[0] : null;
    const summed = /^adds?$/.test(add?.op) && add.args.match(/^x\d+, (x\d+), (x\d+)$/);
    return summed && !summed.slice(1).includes(base) ? { registers: summed.slice(1), from: add }
      : { registers: [base], from: read };
  };
  // A second read takes the element of the first one: a load of the same kind, the same start of the array and the
  // same rest of the address, with the same registers of the index, the same shift or extension and the same offset.
  // No instruction changes the registers of the index on any way between the reads. When one add gives the start of the
  // array to both reads, its result keeps its value between the reads. When each read has an add of its own, the two
  // registers that both add keep their values between the adds. A base that no add makes keeps its value between the
  // reads. The first read overwrites neither the index nor these registers.
  const sameElement = (rows, first, again) => {
    const [one, two] = [start(rows, first), start(rows, again)];
    const used = [...indexes(first), ...one.registers];
    const kept = one.from === two.from ? keeps(rows, operands(one.from)[0], first, again)
      : one.registers.every(register => keeps(rows, register, one.from, two.from));
    return form(again) === form(first) && !written(first).some(each => used.some(name => sameRegister(each, name)))
      && indexes(first).every(name => keeps(rows, name, first, again)) && one.registers.join() === two.registers.join()
      && kept;
  };
  // The jump b.lt after a comparison goes around an adds that adds the compared element read again, without a shift:
  // no way from the target of the jump reaches the adds before the first read of the element. The function gives that
  // adds.
  const elementAdd = (rows, first, [jump, ...behind]) => (jump.op !== 'b.lt' ? undefined : behind.find(add => add.op
    === 'adds' && skips(rows, jump, add, [first]) && behind.some(again => again.at < add.at && arrayValue(rows, again)
      && sameElement(rows, first, again) && operands(add).length === 3
      && sameRegister(operands(add)[2], operands(again)[0]) && keeps(rows, operands(again)[0], again, add))));
  // The second register of an adds of an element holds the sum: the result of the last adds of an element that ran,
  // which a mov of the same width copies there, or the value from before the loop while no adds ran. A way around the
  // loop through code outside it, such as the call of the runtime when the loop is interrupted, may write it only by
  // loading it back from the stack where it stored it. The result of every adds of an element reaches the sum: every
  // way from the adds around the loop back to it passes a mov that copies that result into the register of the sum.
  const toSum = (rows, add, adds) => {
    const register = operands(add)[1];
    const back = withIf.at(-1);
    const around = between(rows, back, back);
    const copied = write => write !== null && write.op === 'mov' && withIf.includes(write)
      && /^(x\d+, x\d+|w\d+, w\d+)$/.test(write.args)
      && reaching(rows, write, operands(write)[1]).every(each => adds.includes(each));
    const writes = reaching(rows, add, register);
    const kept = withIf.filter(row => copied(row) && sameRegister(operands(row)[0], register)
      && reaching(rows, row, operands(row)[1]).includes(add));
    return writes.some(copied) && kept.some(mov => passes(rows, add, add, mov))
      && writes.every(write => write !== null && (copied(write)
        || (!withIf.includes(write) && (!around.includes(write) || keptAround(rows, withIf, register)))));
  };
  const withIf = loop('v8-with-branch');
  const branched = compared(withIf);
  const elementAdds = branched.map((behind, n) => elementAdd(withIf.all, branched.reads[n], behind));
  expect('v8', branched.length > 0 && branched.each && elementAdds.every(add => add !== undefined
      && toSum(withIf.all, add, elementAdds)),
    'в цикле Node.js с if каждый элемент сравнивается с 128 после первого чтения, до чтения следующего, и за'
      + ' сравнением стоит переход через сложение, которое берёт этот элемент: его снова читают из того же массива'
      + ' по тому же индексу',
    branched.length);
  // cset turns the result of the comparison into 1 or 0, neg into a mask of all ones or zero, and puts the mask on
  // the element and adds adds the result to the sum. No jump stands between the comparison and the addition.
  const withoutIf = loop('v8-without-branch');
  const masked = compared(withoutIf);
  // The flag takes a register of its own, so and puts the mask on the element and not on the mask itself.
  // No jump leads past cset up to the addition, so every way runs the four instructions in a row.
  // No jump of the listing depends on an element of the array, the first one before the loop too: none reads an
  // element, the flags of its comparison or a value made from them. So a comparison with 128 in any form, such as with
  // 127, decides no jump. A value is made through the registers that an instruction reads, the registers of the vector
  // unit such as d0 included, through the flags that a conditional instruction such as cset reads and through the
  // stack: a load from the stack takes the values of the registers that the stores found by stackStores put there, and
  // a load from the stack whose bytes the generator cannot tell may take any value. The walk back stops at other loads
  // that are no elements and at the adds of the sum: a jump that reads the sum or the flags of its addition, such as
  // the jump on its overflow, checks the sum.
  const made = (rows, row, register, sums, seen) => reaching(rows, row, register).some(write => {
    if (write === null || sums.includes(write) || seen.has(write)) return false;
    const next = new Set([...seen, write]);
    if (arrayValue(rows, write)) return true;
    if (/^ld/.test(write.op)) {
      return stackBytes(write) === undefined || (stackBytes(write) !== null
        && stackStores(rows, write, () => false, slotOf(write, register))
        .some(store => store !== null && /^st/.test(store.op) && storedInto(store, write, register)
          .some(operand => REGISTER.test(operand) && made(rows, store, operand, sums, next))));
    }
    return sources(write).some(operand => REGISTER.test(operand) && made(rows, write, operand, sums, next))
      || (CONDITIONAL.test(write.op) && fromFlags(rows, write, sums, next));
  });
  const fromFlags = (rows, row, sums, seen) => reachingWhere(rows, row, each => FLAGS.test(each.op))
    .some(flag => flag !== null && !sums.includes(flag) && !seen.has(flag)
      && ((written(flag).length === 0 ? operands(flag) : sources(flag)).some(operand => REGISTER.test(operand)
        && made(rows, flag, operand, sums, new Set([...seen, flag])))
      || (CONDITIONAL.test(flag.op) && fromFlags(rows, flag, sums, new Set([...seen, flag])))));
  const decides = (rows, jump, sums) => (/^(cbz|cbnz|tbz|tbnz)$/.test(jump.op)
    ? made(rows, jump, operands(jump)[0], sums, new Set())
    : /^b\.\w+$/.test(jump.op) && fromFlags(rows, jump, sums, new Set()));
  const chained = ([set, negate, mask, add], element) => {
    const flag = set.args.match(/^x(\d+), ge$/)?.[1];
    return set.op === 'cset' && !sameRegister(`w${flag}`, element) && add !== undefined
      && entries(withoutIf.all, set, add).length === 0 && negate.op === 'neg'
      && negate.args === `w${flag}, w${flag}`
      && mask.op === 'and' && mask.args === `${element}, ${element}, w${flag}`
      && add.op === 'adds' && add.args.endsWith(`, ${element}`) && accumulates(add);
  };
  // An adds of the sum adds the element to the sum. Its second register holds the result of an adds of the sum on a
  // way around the loop through its body, and a value from before the loop on a way into it. A way around the loop
  // through code outside it, such as the call of the runtime when the loop is interrupted, may write the register only
  // by loading it back from the stack where it stored it: the way from the jump back of the loop brings the result of
  // an adds of the sum there, as the jump back itself brings it to the adds.
  const accumulates = add => {
    const register = operands(add)[1];
    const back = withoutIf.at(-1);
    const around = between(withoutIf.all, back, back);
    const kept = keptAround(withoutIf.all, withoutIf, register);
    const writes = reaching(withoutIf.all, add, register);
    return writes.some(write => sums.includes(write)) && writes.every(write => sums.includes(write)
      || (!withoutIf.includes(write) && (!around.includes(write) || kept)));
  };
  const sums = masked.map(behind => behind[3]).filter(add => add !== undefined);
  const deciding = withoutIf.all.filter(row => JUMP.test(row.op) && decides(withoutIf.all, row, sums));
  expect('v8', masked.length > 0 && masked.each && deciding.length === 0
      && masked.every(([set, ...rest], i) => chained([set, ...rest], masked.elements[i])),
    'в цикле Node.js с маской каждый элемент сравнивается с 128 после чтения, до чтения следующего, за сравнением'
      + ' стоят cset, neg и and, а сложение берёт элемент после маски: перехода между сравнением и сложением нет, и'
      + ' ни один переход листинга, кроме переходов по сумме, не зависит от элемента массива, его сравнения, флага,'
      + ' маски или элемента после маски',
    masked.length, ...deciding.map(row => `переход по элементу: +0x${row.at.toString(16)}: ${row.op} ${row.args}`));

  const logPath = 'extra/v8-branch-log.txt';
  const log = lines(logPath);
  expectMeasuredNode('v8', log[0],
    `журнал циклов с if и с маской снят той же версией Node, что и замеры. Перемерьте: ${targetOf(logPath)}`);
  for (const name of ['withBranch', 'withoutBranch']) {
    const optimized = log.filter(row => row.includes(`<JSFunction ${name} `) && row.includes('completed optimizing')
      && /\(target TURBOFAN_JS\)\]$/.test(row));
    expect('v8', optimized.length === 2, `TurboFan оптимизировал ${name} в обоих порядках данных`, optimized.length);
  }
  expect('v8', !log.some(row => /deoptimiz/.test(row)), 'в журнале циклов с if и с маской нет деоптимизации');
  const ms = label => Number(log.map(row => row.match(/^(.+?) {2,}([\d.]+) мс +медиана [\d.]+$/))
    .find(match => match?.[1] === label)?.[2]);
  const times = ['случайный, с if', 'отсортированный, с if', 'случайный, без if', 'отсортированный, без if'].map(ms);
  expect('v8', times[0] > times[1] * 2,
    'в журнале циклов с if и с маской сортировка ускорила цикл с переходом больше чем вдвое', times[0], times[1]);
  expect('v8', within([times[2], times[3]].map(msHundredths), NODE_SPREAD_PERCENT),
    'в журнале циклов с if и с маской времена цикла без перехода на двух порядках данных различаются меньше чем на'
      + ` ${NODE_SPREAD_PERCENT} %`, times[2], times[3]);
}

// Claims of the slides about the two calls where V8 throws the code of TurboFan away.
// The calls are score with an argument that the warm-up did not pass and getX with an object of another shape.
// The log comes from make record-howto.
function deoptClaims() {
  const log = lines('extra/howto-node-deopt.txt').filter(row => row.trim());
  // In the log TurboFan optimizes the function before the line of the warm-up.
  // V8 throws that code away once, between the warm-up and the result of the unexpected call.
  // Then TurboFan optimizes the function again.
  const thrownAway = (name, warmLine, resultLine, reason, what) => {
    const optimized = `[completed optimizing <JSFunction ${name}> (target TURBOFAN_JS)]`;
    const bailout = `[bailout (kind: deopt-eager, reason: ${reason}): begin. deoptimizing <JSFunction ${name}>,`
      + ' <Code TURBOFAN_JS>, ';
    const warm = log.findIndex(row => row.startsWith(warmLine));
    const result = log.indexOf(resultLine);
    const thrown = log.flatMap((row, at) => (row.includes(`deoptimizing <JSFunction ${name}>`) ? [at] : []));
    const order = [log.indexOf(optimized), warm, thrown[0], result, log.lastIndexOf(optimized)];
    expect('v8', thrown.length === 1 && log[thrown[0]].startsWith(bailout)
        && order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])),
      `V8 один раз выбросил код TurboFan функции ${name}: ${what}, с причиной «${reason}», и TurboFan оптимизировал`
        + ' её заново', ...order);
  };
  thrownAway('score', 'warm ', 'call with 42: -1', 'Insufficient type feedback for binary operation',
    'после прогрева, на вызове с 42');
  thrownAway('getX', 'warm getX ', 'call with another shape: 42', 'wrong map',
    'после прогрева, на объекте другой формы');
}

// Claims of RESEARCH.md about the machine code that TurboFan made of the loops of node/constant.js
function v8Claims() {
  const elementLoad = row => row.op === 'ldr' && /^w\d+, \[x\d+, [xw]\d+, (?:lsl|uxtw|sxtw) #2\]$/.test(row.args);
  const multiplication = row => MULTIPLY.test(row.op);
  // The loops of a listing: a jump back and the instructions from its target to it. A jump closes a loop when a way
  // from its target comes back to it. The main loop is closed by a conditional jump. The checks of every loop of a
  // listing also take the loops that b closes, such as a loop over the rest of an array with its check at the top, and
  // the return from the call of the runtime when the loop is interrupted, whose range holds the loop. Such a b from a
  // part of the body that the compiler moved after the method may lead into the middle of the main loop, so its range
  // is not the main loop. A loop has its reads and multiplications and their order: L for a read of an element, M for
  // a multiplication. They are counted on every way of a turn, as turnRows gives them. The loads of a loop come from
  // every way of a turn too. On the ways through a call, such as the call of the runtime when the loop is interrupted,
  // the loads from the stack and of the constants of the code do not count: there the code restores registers.
  const loops = (name, closing = /^(b\.\w+|cbz|cbnz|tbz|tbnz)$/) => {
    const rows = instructions(`v8-${name}`);
    return rows.filter(row => closing.test(row.op) && row.target !== null && row.target < row.at
      && reaches(rows, rows.find(each => each.at === row.target), row))
      .map(back => [back, rows.filter(inside => inside.at >= back.target && inside.at <= back.at),
        turnRows(rows, back)])
      .map(([back, body, turn]) => {
        const marked = turn.filter(row => elementLoad(row) || multiplication(row));
        // The rows of the turns that pass no call, such as the call of the runtime when the loop is interrupted
        const plain = between(rows, back, back, turn.filter(row => /^blr?$/.test(row.op)));
        return {
          rows,
          body,
          turn,
          start: body[0].at,
          elements: marked.filter(elementLoad).length,
          loads: turn.filter(row => /^ld/.test(row.op)
            && (plain.includes(row) || (stackBytes(row) === null && !/, pc[+-]\d+$/.test(row.args)))),
          multiplications: marked.filter(multiplication).length,
          order: marked.map(row => (elementLoad(row) ? 'L' : 'M')).join(''),
          length: body.length,
        };
      });
  };
  // The main loop is the shortest loop that reads elements: the other loops of a listing hold it
  const main = name => loops(name).filter(loop => loop.elements > 0).sort((a, c) => a.length - c.length)[0];
  const [literal, param] = ['literal-zero', 'from-param'].map(main);
  for (const [loop, name] of [[literal, 'literalZero'], [param, 'fromParam']]) {
    expect('v8', loop?.elements > 0 && loop.order === 'LMM'.repeat(loop.elements),
      `в основном цикле ${name} после каждого чтения элемента идут два умножения`, loop?.elements ?? 0,
      loop?.multiplications ?? 0);
    // The checks below read the loop in the order of the listing: no way enters the loop past the first read of an
    // element, and every way from that read back to it runs all the instructions after it. Such a way is a whole turn
    // of the loop: a way out of the loop in the middle of a turn, such as the end of the array, does not count.
    const first = loop?.body.find(elementLoad);
    const inside = first ? entries(loop.rows, first, loop.body.at(-1)) : [];
    const missed = first ? loop.body.filter(row => row.at > first.at && !passes(loop.rows, first, first, row)) : [];
    expect('v8', first !== undefined && inside.length === 0 && missed.length === 0,
      `в основной цикл ${name} после первого чтения элемента не ведут переходы, и каждый полный оборот цикла от этого`
        + ' чтения обратно к нему выполняет все инструкции цикла после чтения',
      ...inside.map(row => `переход в цикл: +0x${row.at.toString(16)}: ${row.op} ${row.args}`),
      ...missed.map(row => `обход: +0x${row.at.toString(16)}: ${row.op} ${row.args}`));
  }
  // Checks where the reads of a loop take their addresses from.
  // The function gives one result for every read of an element and one more for the other loads of the loop.
  // A read of an element passes when its base is the sum of two fields of one object and its index is a register
  // that the loop compares, right before a jump b.hs, with a length from a third field of that object.
  // The loop must not write the registers of the two fields and of the length. The add of the fields is the only write
  // of the base that reaches the read, and on every way back from the read the comparison comes before any write of
  // the index. The value of each field register at the add comes only from the load of the field, the value of the
  // length at the comparison only from a shift right of a register whose value at the shift comes only from the load
  // of the third field, and the register of the object has the same writes that reach each of the three loads.
  // The ways go through code outside the loop too.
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
    const moved = name => loop.body.some(row => writes(row, name));
    // The writes that give a register its value at a row. A load of an x register from the stack gives the value of
    // the x register that a store put into the same bytes, on every way to the load. A way back that meets a change of
    // sp, another store into these bytes or no store at all keeps the load as a write of its own.
    const valueWrites = (at, name, seen = new Set()) => reaching(loop.rows, at, `x${name}`).flatMap(write => {
      if (write === null || !/^ldu?r$/.test(write.op) || !/^x\d+$/.test(operands(write)[0]) || !stackBytes(write)) {
        return [write];
      }
      if (seen.has(write)) return [];
      return stackStores(loop.rows, write).flatMap(store => (sameSlot(store, write)
        ? valueWrites(store, register(operands(store)[0]), new Set([...seen, write])) : [write]));
    });
    // The field of an object that a register holds at a row: the load of the field is the only write that gives the
    // register its value there
    const field = (name, at) => {
      const writes = name === null ? [] : [...new Set(valueWrites(at, name))];
      const row = writes.length === 1 && writes[0] !== null && /^(ldr|ldur)$/.test(writes[0].op) ? writes[0] : null;
      const match = row?.args.match(/^x\d+, \[x(\d+), #(-?\d+)\]$/);
      return match ? { object: match[1], offset: Number(match[2]), load: row } : null;
    };
    // The writes of the register of the object that reach the load of a field
    const objectOf = each => reaching(loop.rows, each.load, `x${each.object}`);
    const objects = new Set();
    const results = loop.body.filter(elementLoad).flatMap(read => {
      const [, base, indexName] = read.args.match(/^w\d+, \[x(\d+), ([xw]\d+)/);
      const index = register(indexName);
      const behind = loop.body.filter(row => row.at < read.at);
      const sums = reaching(loop.rows, read, `x${base}`);
      const sum = sums.length === 1 && sums[0]?.op === 'add' ? sums[0] : undefined;
      const [, first, second] = sum?.args.match(/^x\d+, x(\d+), x(\d+)$/) ?? [];
      const compare = behind.findLast(row => row.op === 'cmp' && register(operands(row)[0]) === index);
      const length = register(compare ? operands(compare)[1] : null);
      const next = compare ? loop.body[loop.body.indexOf(compare) + 1] : null;
      const lengths = compare && length !== null ? [...new Set(valueWrites(compare, length))] : [];
      const shift = lengths.length === 1 && lengths[0]?.op === 'lsr' ? lengths[0] : undefined;
      const fields = sum ? [field(first ?? null, sum), field(second ?? null, sum),
        shift ? field(register(operands(shift)[1]), shift) : null] : [];
      objects.add(fields[0]?.object);
      const fromOneObject = fields.length === 3 && fields.every(Boolean)
        && new Set(fields.map(each => each.object)).size === 1 && new Set(fields.map(each => each.offset)).size === 3
        && fields.every(each => objectOf(each).length === objectOf(fields[0]).length
          && objectOf(each).every(write => objectOf(fields[0]).includes(write)));
      const stays = first && second && length && ![first, second, length].some(moved);
      // The comparison takes the index and the length as they are, without a shift or an extension
      const kept = Boolean(sum) && /^[xw]\d+, [xw]\d+$/.test(compare?.args ?? '')
        && keeps(loop.rows, indexName, compare, read);
      return [kept && fromOneObject && stays && next?.op === 'b.hs'];
    });
    const others = loop.loads.filter(row => !elementLoad(row));
    const byteBase = others[0]?.args.match(/\[x(\d+)(?:, #-?\d+)?\]$/)?.[1];
    // The loop does not write the base register of the ldurb, the code outside the loop on its ways around only loads
    // it back, and that register differs by number from the register of the object.
    // A copy of the object register under another number is not followed.
    return [...results, others.length === 1 && others[0].op === 'ldurb' && byteBase !== undefined
      && !moved(byteBase) && keptAround(loop.rows, loop.body, `x${byteBase}`) && !objects.has(byteBase)];
  };
  for (const [loop, name] of [[literal, 'literalZero'], [param, 'fromParam']]) {
    const checks = origin(loop);
    expect('v8', checks.length === loop.elements + 1 && checks.every(Boolean),
      `в основном цикле ${name} каждое чтение элемента берёт адрес из двух полей одного объекта и индекса`
        + ', индекс до чтения сравнён с длиной из третьего поля, других чтений кроме одного байта нет',
      checks.filter(Boolean).length, checks.length);
  }
  const emptyLoops = loops('empty-loop', JUMP);
  // Each update of a counter on the ways of a turn of a loop, paired with the instruction after it in the listing. The
  // counters are the registers that an increment by one reads or writes, with or without flags. An update is an
  // increment or an addition or a subtraction of a number that reads or writes a counter, with or without flags: an
  // update by another number counts too and shows its operands. The loop may reuse a register of a counter for other
  // values, such as the byte of an interrupt. The counter has the width of the register that the update writes.
  const increment = row => /^adds?$/.test(row.op) && /, #0x1 \(1\)$/.test(row.args);
  const counterSteps = turn => {
    const counters = turn.filter(increment).flatMap(row => operands(row).slice(0, 2));
    const update = row => increment(row) || (/^(adds?|subs?)$/.test(row.op) && /^[xw]\d+, [xw]\d+, #/.test(row.args)
      && operands(row).slice(0, 2).some(operand => counters.some(name => sameRegister(operand, name))));
    return turn.flatMap((row, index) => (update(row)
      ? [`${row.op}${increment(row) ? '' : ` ${row.args},`} ${row.args.startsWith('w') ? 32 : 64} бита, затем`
        + ` ${turn[index + 1]?.op ?? 'конец цикла'}`] : []));
  };
  const increments = emptyLoops.flatMap(loop => counterSteps(loop.turn));
  expect('v8', increments.length > 0 && increments.every(pair => pair === 'adds 32 бита, затем b.vs'),
    'в пустом цикле после каждого увеличения 32-битного счётчика стоит переход по переполнению',
    `циклов: ${emptyLoops.length}`, `увеличений счётчика: ${increments.length}`, ...increments);
  // The slide on why V8 computes mix says that the main loop of literalZero checks i++ for overflow
  const literalSteps = counterSteps(literal.turn);
  expect('v8', literalSteps.length === literal.elements
      && literalSteps.every(pair => pair === 'adds 32 бита, затем b.vs'),
    'в основном цикле literalZero 32-битный счётчик увеличивается один раз на каждое чтение элемента, и за каждым'
      + ' увеличением стоит переход по переполнению', `чтений элемента: ${literal.elements}`, ...literalSteps);
  expect('v8', emptyLoops.every(loop => loop.loads.map(row => row.op).join() === 'ldurb' && loop.multiplications === 0),
    'единственная загрузка в каждом цикле листинга пустого цикла — чтение байта, и умножений в циклах нет',
    `циклов: ${emptyLoops.length}`, ...emptyLoops.map(loop =>
      `загрузки: ${loop.loads.map(row => row.op).join(', ') || 'нет'}, умножений: ${loop.multiplications}`));
  // On entry the function loads the stack limit from a field and compares sp with it.
  // The byte that the loop reads has the same base register, and its address is 17 bytes after that field.
  const based = row => row.args.match(/^[xw]\d+, \[(x\d+), #(-?\d+)\]$/);
  const { rows: emptyRows, loads: [byteLoad] } = emptyLoops[0];
  const compared = emptyRows.find(row => row.op === 'cmp' && /^sp, x\d+$/.test(row.args));
  const limitLoad = compared && emptyRows.findLast(row => row.at < compared.at && row.op === 'ldur'
    && row.args.startsWith(`${compared.args.slice(4)}, `));
  const limit = limitLoad && based(limitLoad);
  const flag = based(byteLoad);
  const limitShown = !compared ? 'нет сравнения sp'
    : !limitLoad ? 'перед сравнением sp нет загрузки сравниваемого регистра'
      : limit?.[0] ?? `адрес загрузки предела стека не разобран: ${limitLoad.args}`;
  expect('v8', Boolean(limit && flag) && limit[1] === flag[1] && Number(flag[2]) - Number(limit[2]) === 17,
    'в листинге пустого цикла байт цикла читается от того же регистра, что предел стека на входе в функцию,'
      + ' и лежит на 17 байт дальше поля с пределом',
    limitShown, flag?.[0] ?? `адрес чтения байта не разобран: ${byteLoad.args}`);
  expect('v8', literal.elements === param.elements && literal.multiplications === param.multiplications,
    'в основных циклах literalZero и fromParam одинаковые числа чтений и умножений', literal.elements, param.elements);

  // The mask is an and. The accumulation is an eor of two registers without a shift: the eor of mix shift a register.
  // Both are searched on every way of a turn.
  const masks = loop => loop.turn.filter(row => row.op === 'and');
  const accumulations = loop => loop.turn.filter(row => row.op === 'eor' && /^w\d+, w\d+, w\d+$/.test(row.args));
  const named = row => `+0x${row.at.toString(16)}: ${row.op} ${row.args}`;
  // mix turns the element in the register of its read: eor with a shift by 16, mul, eor with a shift by 13, mul and
  // eor with a shift by 16. Whether these are the only writes of the register between the read and a row.
  const mixedBy = (loop, read, row) => {
    const [register] = operands(read);
    const steps = loop.body.filter(each => each.at > read.at && each.at < row.at
      && written(each).some(target => sameRegister(target, register)));
    // Each step starts with the expected text, and a mul may take any register of a multiplier
    const shifted = by => `eor ${register}, ${register}, ${register}, lsr #${by}`;
    const multiplied = `mul ${register}, ${register}, w`;
    const expected = [shifted(16), multiplied, shifted(13), multiplied, shifted(16)];
    return steps.length === expected.length
      && steps.every((each, i) => `${each.op} ${each.args}`.startsWith(expected[i]));
  };
  // After every read of an element and before the next one, and puts the mask on the result of mix in the register of
  // the read, and eor adds the result of and to the sum. All the reads share the mask and the sum.
  // No instruction between and and eor writes the register of the result of and.
  // No instruction of the loop writes the mask, and only these eor write the sum. On the ways around the loop through
  // code outside it the mask and the sum keep their values.
  const masked = loop => {
    const reads = loop.body.filter(elementLoad);
    const pieces = reads.map((read, i) => loop.body.filter(row => row.at > read.at && !(row.at >= reads[i + 1]?.at)));
    const pairs = pieces.map(piece => [piece.filter(row => row.op === 'and'), piece.filter(row => accumulations(loop)
      .includes(row))]);
    const [first] = pairs[0]?.[0] ?? [];
    const [, , mask] = first ? first.args.split(', ') : [];
    const [sum] = pairs[0]?.[1][0]?.args.split(', ') ?? [];
    return reads.length > 0 && masks(loop).length === reads.length && accumulations(loop).length === reads.length
      && pairs.every(([[and, ...moreAnds], [eor, ...moreEors]], i) => and && eor && !moreAnds.length && !moreEors.length
        && and.at < eor.at && and.args === `${eor.args.split(', ')[2]}, ${reads[i].args.split(', ')[0]}, ${mask}`
        && mixedBy(loop, reads[i], and)
        && eor.args.startsWith(`${sum}, ${sum}, `) && !loop.body.some(row => row.at > and.at && row.at < eor.at
          && written(row).some(each => sameRegister(each, operands(and)[0]))))
      && loop.body.every(row => !written(row).some(each => sameRegister(each, mask)
        || (sameRegister(each, sum) && !accumulations(loop).includes(row))))
      && [mask, sum].every(register => keptAround(loop.rows, loop.body, register));
  };
  expect('v8', masks(literal).length === 0 && accumulations(literal).length === 0 && masked(param),
    'в основном цикле literalZero нет and и накопления xor, а в основном цикле fromParam после каждого чтения'
      + ' элемента and накладывает маску на результат mix этого элемента и eor копит результат в одной сумме: цикл'
      + ' не меняет маску, а сумму меняют только эти eor',
    `literalZero: ${[...masks(literal), ...accumulations(literal)].map(named).join(', ') || 'нет'}`,
    `fromParam: ${[...masks(param), ...accumulations(param)].map(named).join(', ')}`);

  // The node-asm recipe sets MASK to zero for fromConst
  const constant = main('from-const')?.body ?? [];
  const command = row => (row ? `+0x${row.at.toString(16)} — ${row.op} ${row.args}` : 'команды нет');
  const differing = Array.from({ length: Math.max(constant.length, literal.body.length) }, (_, at) => at)
    .find(at => command(constant[at]) !== command(literal.body[at]));
  expect('v8', differing === undefined,
    'в основных циклах fromConst и literalZero совпадают все инструкции и их операнды',
    `fromConst: ${command(constant[differing])}`, `literalZero: ${command(literal.body[differing])}`);

  // Like emptyLoop, zeroAndStore has no multiplications in its loops and no loads but the read of a byte
  const storing = loops('zero-and-store', JUMP);
  const extra = storing
    .flatMap(loop => [...loop.loads.filter(row => row.op !== 'ldurb'), ...loop.turn.filter(multiplication)]);
  expect('v8', storing.length > 0 && extra.length === 0,
    'в листинге zeroAndStore найден цикл, и в циклах нет ни умножений, ни загрузок, кроме ldurb',
    `циклов ${storing.length}`, ...extra.map(row => `+0x${row.at.toString(16)}: ${row.op} ${row.args}`));
  const [withoutStore, withStore] = ['литерал 0 в коде', 'литерал 0 и запись в массив']
    .map(label => node('constant', label));
  expect('v8', withStore < withoutStore, 'цикл с литералом 0 и записью в другой массив быстрее цикла без записи',
    `с записью ${ru(withStore / 1e6, 2)} мс`, `без записи ${ru(withoutStore / 1e6, 2)} мс`);

  // What mix returns, as the record names it: the XOR of a product and a shift
  const mixed = 'BitwiseXor от Mul и ShiftRightLogical';
  const kept = frameStates('literalZero');
  expect('v8', kept.length > 0 && kept.every(check => check.bytecode.startsWith('BitwiseAndSmi [0]')
      && check.values.split(', ').some(item => item.startsWith(mixed))),
    'в literalZero проверки переполнения i++ ведут к команде BitwiseAndSmi [0] и хранят результат mix',
    `групп проверок в записи ${kept.length}`, ...kept.map(check => `${check.bytecode}: ${check.values}`));
  const dropped = frameStates('zeroAndStore');
  expect('v8', dropped.length > 0
      && dropped.every(check => check.bytecode.startsWith('Inc') && check.values && !/\bMul\b/.test(check.values)),
    'в zeroAndStore проверки переполнения i++ ведут к команде Inc, и среди значений состояния кадра нет Mul',
    `групп проверок в записи ${dropped.length}`, ...dropped.map(check => `${check.bytecode}: ${check.values}`));

  // The listings and the log come from the version of Node that made the times
  const versionPath = 'extra/v8-node-version.txt';
  expectMeasuredNode('v8', `Node ${lines(versionPath)[0]}`,
    `листинги и журнал V8 сняты на той же версии Node, что и замеры времени. Перемерьте: ${targetOf(versionPath)}`);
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

// Finds the section of a function in the record of tools/v8-frame-states.mjs.
// Returns one entry for every group of equal overflow checks of i++ in that section:
// the offset of the bytecode instruction to continue from, the instruction itself and the values of the frame state.
function frameStates(name) {
  const rows = lines('extra/v8-frame-states.txt');
  const start = rows.findIndex(row => row.startsWith(`${name}, граф `));
  const next = rows.findIndex((row, i) => i > start && !row.startsWith(' '));
  const own = start < 0 ? [] : rows.slice(start + 1, next < 0 ? rows.length : next);
  return own.flatMap((row, i) => {
    if (!/^ +\d+ × проверка переполнения i\+\+$/.test(row)) return [];
    const [, offset = '', bytecode = ''] = own[i + 1]?.match(/^ +откат к байткоду (\d+): (.+)$/) ?? [];
    return [{ offset, bytecode, values: own[i + 2]?.match(/^ +значения состояния кадра: (.+)$/)?.[1] ?? '' }];
  });
}

// Counts shape comparisons and checks for blr in the loop over objects.
// The listings from make record-node-asm show how TurboFan compiled passes() in node/shapes.js.
function shapeClaims() {
  // The loop loads each object reference from the array of objects: a load of an element, as arrayValue tells, of
  // eight bytes into an x register
  const objectLoad = (rows, row) => (/^ld(u?r|p)$/.test(row.op) && /^x\d+, /.test(row.args)) && arrayValue(rows, row);
  // In each listing the loop over objects is shorter than the outer loop that repeats the traversal.
  // The loop comes with the whole listing: the ways to a row of the loop may come from outside it.
  const loop = shapes => {
    const rows = instructions(`v8-shapes-${shapes}`);
    const body = rows.filter(row => /^(b\.\w+|cbz|cbnz|tbz|tbnz)$/.test(row.op) && row.target !== null
      && row.target < row.at)
      .map(row => rows.filter(inside => inside.at >= row.target && inside.at <= row.at))
      .sort((a, b) => a.length - b.length)[0] ?? [];
    return { rows, body };
  };
  // Whether a register at a row may hold the reference that a read loaded: on some way to the row, in the whole
  // listing, the register got it from the read itself or from a copy by mov
  const holds = (rows, row, register, read, seen = new Set()) => reaching(rows, row, register).some(write =>
    write === read || (write?.op === 'mov' && /^x\d+, x\d+$/.test(write.args) && !seen.has(write)
      && holds(rows, write, operands(write)[1], read, new Set([...seen, write]))));
  // A load at an offset from a register that may hold the reference of a read
  const loadFrom = (rows, read, offset) => row => {
    const base = row.op === 'ldur' && row.args.match(new RegExp(`\\[(x\\d+), #(${offset})\\]$`))?.[1];
    return Boolean(base) && holds(rows, row, base, read);
  };
  // A field load is ldur at a positive offset from the object reference or from its copy, and a shape load is ldur at
  // offset -1. Each way stops at its first field load because the loop can reuse the shape register for the index. The
  // generator takes the rows on the ways from the read to the field loads and counts the comparisons cmp, ccmp, cmn and
  // ccmn on the ways from the shape loads to the field loads, the code outside the loop too. A comparison counts when
  // either of its operands may hold the shape, from a shape load itself or from its copy: a way may load the shape more
  // than once. The loop and the rows on the ways from the read to the jump back tell whether the loop calls a function
  // through blr: the call of the runtime when the loop is interrupted stands after the jump back. A call runs in every
  // whole turn of the loop when every way from the read back to it passes the call: a way out of the loop in the middle
  // of a turn does not count. The rows on every way from the read back to it, through any code, tell whether the loop
  // loads the shape at all.
  const parsed = shapes => {
    const { rows, body } = loop(shapes);
    // The reads of object references come from every way of a turn, in code outside the loop too. A load of a pair
    // reads two objects, so no claim passes with it.
    const turnOf = body.length === 0 ? [] : turnRows(rows, body.at(-1));
    const objects = turnOf.filter(row => objectLoad(rows, row));
    const reads = objects.map(read => {
      const inner = [...new Set([...body, ...between(rows, read, body.at(-1))])];
      const turn = [...new Set([...inner, ...between(rows, read, read)])];
      const fields = inner.filter(loadFrom(rows, read, '\\d+'));
      // The rows on the ways from a row to the field loads
      const upTo = from => [...new Set(fields.length === 0 ? between(rows, from, body.at(-1))
        : fields.flatMap(field => between(rows, from, field, fields.filter(each => each !== field))))];
      const own = fields.length > 0 ? upTo(read) : inner;
      const loads = own.filter(loadFrom(rows, read, '-1'));
      const compared = [...new Set(loads.flatMap(load => upTo(load)))].filter(row => /^c?cm[pn]$/.test(row.op)
        && operands(row).slice(0, 2).some(operand => /^[xw]\d+$/.test(operand)
          && loads.some(load => holds(rows, row, operand, load)))).sort((a, b) => a.at - b.at);
      const calls = inner.filter(row => row.op === 'blr');
      return {
        at: read.at,
        pair: PAIRS.test(read.op),
        loaded: turn.some(loadFrom(rows, read, '-1')),
        compared: compared.length,
        // With four shapes, b.eq after the second comparison can take a way to a field load past the other two. The
        // second comparison is the one that every way from a load of the shape reaches past exactly one other
        // comparison, the same one on every way, wherever the compiler put their code. A way of another turn starts at
        // a load of the shape, so it does not count.
        skips: compared.length > 2 && own.some(row => {
          const flags = flagsOf(rows, row);
          if (row.op !== 'b.eq' || !compared.includes(flags)) return false;
          // A b.eq that another b.eq on the same flags comes before on every way never jumps
          if (own.some(other => other !== row && other.op === 'b.eq' && flagsOf(rows, other) === flags
            && passes(rows, flags, row, other))) return false;
          const earlier = compared.filter(each => each !== flags
            && loads.some(load => reaches(rows, load, each, [flags])) && reaches(rows, each, flags, loads));
          if (earlier.length !== 1 || !loads.every(load => passes(rows, load, flags, earlier[0]))) return false;
          // The other two come only after it: no way from a load of the shape reaches them past it
          const later = compared.filter(each => each !== flags && !earlier.includes(each));
          if (later.some(each => loads.some(load => reaches(rows, load, each, [flags])))) return false;
          // The way from the target reaches the field load in this turn: before the read of the next object
          const target = rows.find(each => each.at === row.target);
          return later.length === 2 && fields.some(field => reaches(rows, target, field, [...later, ...objects]));
        }),
        calls: calls.length > 0,
        called: calls.some(row => passes(rows, read, read, row)),
      };
    });
    return { reads, called: reads.some(read => read.calls) };
  };

  const shown = ({ reads }) => [
    `чтений объектов: ${reads.length}`,
    ...reads.map(read => `чтение +0x${read.at.toString(16)}${read.pair ? ', два объекта парной загрузкой' : ''}:`
      + ` форма ${read.loaded ? 'загружена' : 'не загружена'},`
      + ` сравнений: ${read.compared}${read.compared === 4
        ? `, b.eq после второго сравнения пропускает последние два: ${read.skips ? 'да' : 'нет'}` : ''},`
      + ` вызов blr: ${read.called ? 'в каждом полном обороте' : read.calls ? 'не в каждом полном обороте' : 'нет'}`),
  ];

  const [one, four, five] = [1, 4, 5].map(parsed);
  const single = ({ reads }) => reads.every(read => !read.pair);
  expect('v8', one.reads.length === 4 && single(one) && one.reads.every(read => read.compared === 1) && !one.called,
    'при одной форме в теле цикла четыре инструкции ldr читают ссылки на объекты, а вызовов blr нет. После каждого'
      + ' чтения одна инструкция сравнивает форму объекта', ...shown(one));
  expect('v8', four.reads.length === 1 && single(four) && four.reads[0].compared === 4 && four.reads[0].skips
    && !four.called,
    'при четырёх формах цикл читает один объект за итерацию без вызовов blr. Форму объекта сравнивают четыре'
      + ' инструкции, но переход b.eq после второй может пропустить последние две', ...shown(four));
  expect('v8', five.reads.length === 1 && single(five) && !five.reads[0].loaded && five.reads[0].called,
    'при пяти формах цикл читает один объект за итерацию и в каждом полном обороте вызывает функцию через blr, не'
      + ' загружая форму объекта',
    ...shown(five));
}

// The main loop is the innermost loop with the most mul instructions, whatever jump closes it: it handles two
// elements per iteration, so it has more of them than the tail loop
function scoringLoop(rows) {
  const multiplications = body => body.filter(row => row.op === 'mul').length;
  return innermostLoops(rows).reduce((main, body) => (multiplications(body) > multiplications(main) ? body : main), []);
}

// Claims about the machine code that the slides explain in words
function asmClaims() {
  const backward = row => JUMP.test(row.op) && row.target !== null && row.target < row.at;
  const folded = instructions('score-static');
  expect('asm', folded.length > 10, 'листинг scoreStatic прочитан', folded.length);
  expect('asm', !folded.some(row => MULTIPLY.test(row.op)), 'в scoreStatic с весом 0 нет умножений');
  const exit = folded.find(row => row.op === 'ret');
  expect('asm', exit !== undefined, 'в scoreStatic есть ret', folded.length);
  // A loop is a way back to a row, wherever C2 put its code: after ret too. The slide also says that no jump before ret
  // goes back, so a jump back that makes no loop does not pass there either.
  const shownLoop = body => `цикл +0x${body[0].at.toString(16)}..+0x${body.at(-1).at.toString(16)}`;
  const foldedLoops = innermostLoops(folded);
  const foldedBack = folded.filter(row => row.at < exit.at && backward(row));
  expect('asm', foldedBack.length === 0 && foldedLoops.length === 0,
    'в scoreStatic с весом 0 нет переходов назад до ret и нет циклов',
    ...foldedBack.map(row => `+0x${row.at.toString(16)}: ${row.op} ${row.args}`), ...foldedLoops.map(shownLoop));

  const looped = instructions('score');
  expect('asm', looped.some(row => row.op === 'mul') && looped.some(row => row.op === 'b.lt' && backward(row)),
    'в score цикл с умножением остался');

  // In score and in scoreStatic for weights in MADD_WEIGHTS, madd multiplies by the weight and adds to the sum
  const madds = body => body.filter(row => row.op === 'madd').length;
  const withParameter = scoringLoop(looped);
  expect('asm', madds(withParameter) === 2, 'в основном цикле score две инструкции madd', madds(withParameter));

  for (const { weight, product } of WEIGHTS) {
    const body = scoringLoop(instructions(`score-static-weight${weight}`));
    if (product === 'add') {
      // For x + (x << shift), both source operands of add must name the register that holds x
      const shift = Math.log2(weight - 1);
      const shifted = new RegExp(`^x\\d+, (x\\d+), \\1, lsl #${shift}$`);
      const shiftedAdds = body.filter(row => row.op === 'add' && shifted.test(row.args)).length;
      expect('asm', madds(body) === 0 && shiftedAdds === 2,
        `в основном цикле scoreStatic с весом ${weight} нет madd, а add с одним регистром в обоих входных операндах и`
          + ` lsl #${shift} встречается дважды`,
        `найдено madd: ${madds(body)}, add указанного вида: ${shiftedAdds}`);
    } else if (product === 'sub') {
      // The lsl and sub instructions compute (x << shift) - x. No instruction between them writes the result of the
      // shift or the value.
      const shift = Math.log2(weight + 1);
      const shifting = new RegExp(`^(x\\d+), (x\\d+), #${shift}$`);
      const shiftedSubs = body.filter(row => {
        const [, shifted, value] = row.op === 'lsl' ? row.args.match(shifting) ?? [] : [];
        const kept = next => !body.some(middle => middle.at > row.at && middle.at < next.at
          && written(middle).some(name => sameRegister(name, shifted) || sameRegister(name, value)));
        return shifted !== undefined && shifted !== value && body.some(next => next.at > row.at && next.op === 'sub'
          && new RegExp(`^x\\d+, ${shifted}, ${value}$`).test(next.args) && kept(next));
      }).length;
      expect('asm', madds(body) === 0 && shiftedSubs === 2,
        `в основном цикле scoreStatic с весом ${weight} нет madd. В двух парах инструкций lsl #${shift} пишет результат`
          + ' в другой регистр, а sub вычитает исходное значение из результата сдвига',
        `найдено madd: ${madds(body)}, пар указанного вида: ${shiftedSubs}`);
    } else {
      expect('asm', madds(body) === 2, `в основном цикле scoreStatic с весом ${weight} две инструкции madd`,
        madds(body));
    }
  }

  // Whether a jump leads past the return of the method, to a call of the trap blob of the JVM: the first jump, call or
  // return from the target of the jump on is that call
  const leadsToTrap = (name, rows, jump) => {
    const source = readFileSync(`results/extra/asm-${name}.s`, 'utf8').split('\n');
    const landingAt = rows.findIndex(row => row.at === jump?.target);
    const control = /^(b|b\.\w+|br|bl|blr|ret|cbz|cbnz|tbz|tbnz)$/;
    const call = rows.slice(landingAt, landingAt + 6).find(row => control.test(row.op));
    // The comments of the call stand on its line and the lines up to the next instruction
    const end = source.findIndex((text, line) => line > call?.line && /^\+0x/.test(text));
    return landingAt >= 0 && rows.find(row => row.op === 'ret')?.at < jump.target && call?.op === 'bl'
      && source.slice(call.line, end < 0 ? source.length : end).some(row => row.includes('UncommonTrapBlob'));
  };

  const guard = instructions('guard');
  const checkAt = guard.findIndex(row => row.op === 'cmp' && row.args === 'w1, #0x2a');
  const branch = guard[checkAt + 1];
  expect('asm', checkAt >= 0 && branch?.op === 'b.eq', 'в ловушке JIT сразу за сравнением с 42 стоит b.eq', checkAt);
  expect('asm', leadsToTrap('guard', guard, branch), 'переход проверки ведёт за ret, в вызов UncommonTrapBlob',
    branch?.target ?? 0);

  // The method with the flag in a plain field. The flag is a boolean, which takes a byte, so ldrb reads it.
  const flag = instructions('flags-plain');
  const flagLoads = flag.filter(row => row.op === 'ldrb');
  const flagCheck = flag[flag.indexOf(flagLoads[0]) + 1];
  expect('asm', flagLoads.length === 1 && flagCheck?.op === 'cbnz'
      && flagCheck.args.startsWith(`${flagLoads[0].args.split(',')[0]},`),
    'в plainField флаг загружен один раз, и сразу за загрузкой стоит cbnz по нему', flagLoads.length);
  expect('asm', leadsToTrap('flags-plain', flag, flagCheck),
    'в plainField переход для включённого флага ведёт за ret, в вызов UncommonTrapBlob', flagCheck?.target ?? 0);
  const flagLoops = innermostLoops(flag);
  expect('asm', flag.some(row => row.op === 'ret') && flagLoops.length === 0
      && !flag.some(row => MULTIPLY.test(row.op)),
    'в plainField с выключенным флагом нет умножений и нет циклов', ...flagLoops.map(shownLoop));

  const log = readFileSync('results/extra/asm-guard-log.txt', 'utf8');
  const warm = log.indexOf('warm');
  const trapped = log.indexOf('made not entrant: uncommon trap');
  const called = log.indexOf('call with 42');
  expect('asm', warm >= 0 && warm < trapped && trapped < called, 'ловушка сработала на вызове с 42, после прогрева');

  // A counter of ints moves over the array: an add of an address takes it as the index of a long, and a load of the
  // rows takes its address from that add
  const counters = rows => rows.flatMap(row => {
    const [, address, index] = (row.op === 'add' && row.args.match(/^(x\d+), x\d+, (w\d+), sxtw #3$/)) || [];
    return index && rows.some(load => /^ld/.test(load.op) && load.args.match(/\[(x\d+)/)?.[1] === address
      && reaching(rows, load, address).includes(row)) ? [index] : [];
  });
  // The rows on the ways around a loop: its body and the code outside it that a way from a jump back of the body
  // passes on its way back to that jump
  const aroundOf = (rows, body) => new Set([...body, ...body.filter(row => JUMP.test(row.op) && row.target !== null
    && row.target < row.at).flatMap(jump => between(rows, jump, jump))]);
  // The number of elements that the instructions move the counter by in a turn of a loop. Other registers that a loop
  // moves by numbers do not count: no read takes its address from them. Every turn moves the counter by each of the
  // instructions: every way from a jump back of the loop around to that jump passes each of them, through code outside
  // the loop too, and no other instruction on these ways writes the counter. A loop with two counters, with a move of
  // the counter that some turn misses or with another write of the counter has no one step: the step is null, and the
  // checks reject the loop.
  const counted = (rows, body) => {
    const names = [...new Set(counters(body))];
    const moves = body.filter(row => row.op === 'add' && /^(w\d+), \1, #\w+$/.test(row.args)
      && names.includes(operands(row)[0]));
    const backs = body.filter(row => JUMP.test(row.op) && row.target !== null && row.target < row.at);
    const always = moves.every(move => backs.every(back => passes(rows, back, back, move)));
    const others = [...aroundOf(rows, body)].filter(row => !moves.includes(row)
      && written(row).some(each => names.some(name => sameRegister(each, name))));
    return names.length > 1 || !always || others.length > 0 ? null
      : moves.reduce((total, row) => total + immediate(operands(row)[2]), 0);
  };
  // The step of a loop in words
  const stepOf = elements => elements ?? 'неизвестно: у цикла несколько счётчиков, не каждый оборот сдвигает'
    + ' счётчик, или счётчик меняет другая инструкция';
  // An add that makes the address of a long of the array: the start of the array plus the counter shifted by 3 bits.
  // A loop over the array holds the add. No way around the loop, through code outside it too, writes the start of the
  // array, and the loop changes the counter only by adding numbers to it, at least once: so every iteration reads
  // another part of one array. The other writes of the counter on the ways around the loop are left to counted.
  const loopsOf = new WeakMap();
  const indexed = (rows, row) => {
    const [, start, counter] = (row.op === 'add' && row.args.match(/^x\d+, (x\d+), (w\d+), sxtw #3$/)) || [];
    if (!start) return false;
    // The start of the array comes from the code of the method or from an argument in x0 to x7. A register that no code
    // of the method writes on a way to the add, such as the thread in x28, holds no array.
    if (!/^x[0-7]$/.test(start) && reaching(rows, row, start).includes(null)) return false;
    if (!loopsOf.has(rows)) loopsOf.set(rows, arrayLoops(rows));
    const writes = (body, register) => body.filter(each => written(each).some(name => sameRegister(name, register)));
    const step = each => each.op === 'add' && each.args.startsWith(`${counter}, ${counter}, #`);
    return loopsOf.get(rows).some(body => {
      const around = [...aroundOf(rows, body)];
      return body.includes(row) && writes(around, start).length === 0 && writes(body, counter).length > 0
        && writes(body, counter).every(step);
    });
  };
  // A load from the array. On every way to the load its base register holds the address that such an add made.
  // Before a loop the first element may be read right from the array, past its header of 16 bytes: then the base
  // register holds an argument that such an add takes as the start of the array.
  const fromArray = (rows, row) => {
    const address = /^\w+, (?:\w+, )?\[(x\d+), #(0x[0-9a-f]+|\d+)\]$/;
    const [, base, offset] = (/^ld(r|p|ur)$/.test(row.op) && row.args.match(address)) || [];
    if (!base) return false;
    const starts = reaching(rows, row, base);
    // A load on no way back to itself stands outside the loops
    return starts.length === 1 && starts[0] === null
      ? rows.some(each => indexed(rows, each) && operands(each)[1] === base) && Number(offset) >= 0x10
        && between(rows, row, row).length === 0
      : starts.length > 0 && starts.every(each => each !== null && indexed(rows, each));
  };
  // A read of longs of the array: every register that it writes has 64 bits, so it takes whole elements
  const arrayRead = (rows, row) => written(row).every(register => /^x\d+$/.test(register)) && fromArray(rows, row);
  // A read that may take an element of the array: a load from anywhere but the frame on the stack, the thread in x28
  // and the page that a safepoint poll reads into wzr
  const dataRead = row => /^ld/.test(row.op) && !/^wzr, /.test(row.args) && !/\[(sp|x28)\b/.test(row.args);
  // The innermost loops that read data or move the counter, whether or not the checks know the form of their reads.
  // A jump back to the end of the method does neither and is no loop.
  // The innermost loops whose code overlaps make one loop: C2 may turn a loop so that its jumps back lead to different
  // rows and the check of a safepoint stands in an outer part of the loop.
  const arrayLoops = rows => innermostLoops(rows).sort((a, b) => a[0].at - b[0].at).reduce((all, body) => {
    const last = all.at(-1);
    if (last && body[0].at <= last.at(-1).at) {
      const end = Math.max(last.at(-1).at, body.at(-1).at);
      all[all.length - 1] = rows.filter(row => row.at >= last[0].at && row.at <= end);
    } else {
      all.push(body);
    }
    return all;
  }, []).filter(body => counted(rows, body) > 0 || body.some(dataRead));

  // The key of the value that a read wrote into a register
  const element = (read, register) => `${read.at}:${register.replace(/^[xw]/, '')}`;
  // The keys of what the value of a register at a row is made from. The walk follows the writes that reach the row
  // back through the registers that every instruction but a load reads, the kept part of the register of movk too.
  // A read of the array gives the key of its element, another load gives a key memory with the place of the load in
  // the listing, and a way to the entry of the method gives the key entry: there the register holds an argument.
  // Numbers in the instructions give no key. A value made from a sum names all the elements of the sum.
  // A conditional instruction such as cinc makes its value from the flags too: the walk follows the instructions that
  // set the flags which reach it, and the registers that they compare or compute from.
  const origins = (rows, row, register) => {
    const keys = new Set();
    const seen = new Set();
    const queue = [[row, register]];
    while (queue.length > 0) {
      const [at, name] = queue.pop();
      const writes = name === 'flags' ? reachingWhere(rows, at, each => FLAGS.test(each.op)) : reaching(rows, at, name);
      for (const write of writes) {
        if (write === null) {
          keys.add('entry');
        } else if (!seen.has(element(write, name))) {
          seen.add(element(write, name));
          if (name !== 'flags' && arrayRead(rows, write)) keys.add(element(write, name));
          else if (name !== 'flags' && /^ld/.test(write.op)) keys.add(`memory:${write.at}`);
          else {
            const values = name === 'flags' && written(write).length === 0 ? operands(write) : sources(write);
            queue.push(...values.filter(operand => REGISTER.test(operand)).map(operand => [write, operand]));
            if (CONDITIONAL.test(write.op)) queue.push([write, 'flags']);
          }
        }
      }
    }
    return keys;
  };
  // Whether the value of a register at a row comes from the read with a key on every way: each write that reaches the
  // row is that read or takes a value that comes from it on one of its operands. A way where the register gets only a
  // number or a value without the read breaks it.
  // A conditional select such as csel gives one of two values, so the value comes from the read only when both do.
  const onlyFrom = (rows, row, register, key, seen = new Set()) => {
    const writes = reaching(rows, row, register);
    return writes.length > 0 && writes.every(write => write !== null && !seen.has(write)
      && ((element(write, register) === key && arrayRead(rows, write))
        || (!/^ld/.test(write.op) && picked(write)[SELECTS.test(write.op) ? 'every' : 'some'](operand =>
          /^[xwdsqv]\d+$/.test(operand) && onlyFrom(rows, write, operand, key, new Set([...seen, write]))))));
  };
  // The one read of the array in the body that the value of an operand is made from on every way, or null. Numbers
  // in the instructions may enter the value, but no other read, no other load and no argument of the method.
  const elementOf = (rows, body, row, operand) => {
    const keys = [...origins(rows, row, operand)];
    return keys.length === 1 && body.some(each => keys[0].startsWith(`${each.at}:`))
      && onlyFrom(rows, row, operand, keys[0]) ? keys[0] : null;
  };
  // The key of the read of the array whose value a register holds at a row: that read is the only write of the
  // register that reaches the row
  const loadedAt = (rows, row, register) => {
    const writes = reaching(rows, row, register);
    return writes.length === 1 && writes[0] !== null && arrayRead(rows, writes[0]) ? element(writes[0], register)
      : null;
  };
  // Where a load reads: the writes of its base register that reach it, and the offset from the base
  const place = (rows, read) => {
    const [, base, offset = '#0'] = read.args.match(/\[(x\d+)(?:, (#[^\]]+))?\]$/);
    const from = reaching(rows, read, base).map(write => (write === null ? 'entry' : write.at)).sort().join('/');
    return { base: `${base}:${from}`, offset: immediate(offset) };
  };
  // The address of the element that a key names: the place of its read and the offset of the element in it.
  // The second register of ldp takes the long after the first one.
  const address = (rows, key) => {
    const [at, number] = key.split(':');
    const read = rows.find(row => row.at === Number(at));
    const slot = written(read).findIndex(register => register.replace(/^[xw]/, '') === number);
    const { base, offset } = place(rows, read);
    return { base, offset: offset + 8 * slot };
  };
  // Whether every instruction of a list takes an element of its own and together they take neighbouring elements: all
  // the reads take their address from the same value of the base register, and their offsets go one long after another.
  // With as many instructions as the counter moves by, the turns of the loop then take no element twice and miss none
  // between their first and last elements.
  const distinct = (rows, keys) => {
    if (!keys.every(key => key !== null)) return false;
    const addresses = keys.map(key => address(rows, key));
    const offsets = addresses.map(each => each.offset).sort((a, b) => a - b);
    return new Set(addresses.map(each => each.base)).size <= 1
      && offsets.every((offset, i) => offset === offsets[0] + 8 * i);
  };

  // The weight 0.0 of the double is in the code, and every loop over the array still multiplies each element by it:
  // each fmul by the zero takes a value made from one read of the loop, and no two of them take the same element.
  // The only write of the zero register that reaches each fmul is the movi, under any name of the register.
  const trusted = instructions('trust-double');
  const zeros = trusted.filter(row => row.op === 'movi' && /^d\d+, #0+$/.test(row.args));
  const [zero] = zeros.map(row => row.args.split(',')[0]);
  const trustLoops = arrayLoops(trusted);
  const zeroMuls = body => body.filter(row => row.op === 'fmul' && row.args.endsWith(`, ${zero}`));
  const byZero = body => zeroMuls(body).map(row => elementOf(trusted, body, row, operands(row)[1]));
  const keptZero = body => zeroMuls(body).every(row => {
    const writes = reaching(trusted, row, zero);
    return writes.length === 1 && writes[0] === zeros[0];
  });
  // Every whole turn of the loop that reads the element of an fmul runs the fmul: no way from the read back to it
  // misses the fmul. A way out of the loop in the middle of a turn does not count.
  const readOf = key => trusted.find(row => row.at === Number(key.split(':')[0]));
  const always = body => zeroMuls(body).every((row, i) => {
    const key = byZero(body)[i];
    return key !== null && passes(trusted, readOf(key), readOf(key), row);
  });
  expect('asm', zeros.length === 1 && trustLoops.length > 0 && trustLoops.every(body => counted(trusted, body) > 0
      && byZero(body).length === counted(trusted, body) && distinct(trusted, byZero(body)) && keptZero(body)
      && always(body)),
    'в staticFinalDouble умножение на константу 0.0 осталось в цикле: в каждом цикле по массиву по одному fmul на'
      + ' элемент, каждое умножает свой элемент, каждый полный оборот цикла, прочитавший элемент, выполняет его fmul,'
      + ' и до каждого fmul доходит только запись 0.0',
    `констант 0.0: ${zeros.length}`,
    ...trustLoops.map(body => `умножений на 0.0 ${byZero(body).length},`
      + ` элементов за итерацию ${stepOf(counted(trusted, body))},`
      + ` свои элементы подряд: ${distinct(trusted, byZero(body)) ? 'да' : 'нет'},`
      + ` множитель только из movi: ${keptZero(body) ? 'да' : 'нет'},`
      + ` обхода fmul нет: ${always(body) ? 'да' : 'нет'}`));

  // The loops of BranchBench add an element to a sum of longs: an add of three registers of 64 bits
  const sumAdd = row => row.op === 'add' && /^x\d+, x\d+, x\d+$/.test(row.args);
  // Whether the value of a register at a row comes from the elements with these keys: every write that reaches the
  // row is one of their reads, or an instruction that takes such a value from one of its operands.
  // A load and an add of a sum make no such value: an element passes only through the other instructions. A
  // conditional select such as csel gives one of two values, and both must come from the elements.
  const fromElement = (rows, row, register, elements, seen = new Set()) => {
    const writes = reaching(rows, row, register);
    return writes.length > 0 && writes.every(each => each !== null && (elements.has(element(each, register))
      || (!/^ld/.test(each.op) && !sumAdd(each) && !seen.has(each)
        && picked(each)[SELECTS.test(each.op) ? 'every' : 'some'](operand => /^[xw]\d+$/.test(operand)
          && fromElement(rows, each, operand, elements, new Set([...seen, each]))))));
  };
  // The element that an add of a sum takes, or null. The add reads the sum and one value made from exactly one
  // read of the array in the body. The sum is the register that the add writes, unless the caller names another one.
  const addedElement = (rows, body, row, sum = operands(row)[0]) => {
    const other = operands(row).slice(1).filter(operand => operand !== sum);
    return sumAdd(row) && other.length === 1 ? elementOf(rows, body, row, other[0]) : null;
  };
  // The loops of BranchBench compare an element with Data.THRESHOLD, MIN + RANGE / 2
  const THRESHOLD = 1000n + 2n ** 20n / 2n;
  // The number that all the writes of a register that reach a row put into it, or null. A write is mov of a number,
  // or movk that changes 16 bits of a register that holds such a number itself. A w register keeps 32 bits.
  const valueOf = (rows, row, register, seen = new Set()) => {
    const values = reaching(rows, row, register).map(write => {
      const [, number, shift = '0'] = write?.args.match(/^[xw]\d+, (#-?\w+)(?:, lsl #(\d+))?$/) ?? [];
      if (number === undefined || seen.has(write)) return null;
      const bits = write.args.startsWith('w') ? 32 : 64;
      const part = BigInt(immediate(number)) << BigInt(shift);
      if (write.op === 'mov' && shift === '0') return BigInt.asUintN(bits, part);
      const kept = write.op === 'movk' ? valueOf(rows, write, register, new Set([...seen, write])) : null;
      return kept === null ? null : BigInt.asUintN(bits, (kept & ~(0xffffn << BigInt(shift))) | part);
    });
    return values.length > 0 && values.every(value => value !== null && value === values[0]) ? values[0] : null;
  };
  // The comparisons of the elements of a loop that take another number than the threshold, for the messages of the
  // claims
  const thresholds = (rows, body) => {
    const wrong = body.filter(row => row.op === 'cmp' && /^x\d+, x\d+$/.test(row.args)
        && reaching(rows, row, operands(row)[0]).some(each => each !== null && arrayRead(rows, each)))
      .map(row => [row, valueOf(rows, row, operands(row)[1])]).filter(([, bound]) => bound !== THRESHOLD)
      .map(([row, bound]) => `+0x${row.at.toString(16)} с ${bound ?? 'неизвестным числом'}`);
    return wrong.length > 0 ? `элемент сравнивают не с ${THRESHOLD}: ${wrong.join(', ')}`
      : 'других порогов в сравнениях элементов нет';
  };
  // In a loop with csel every element passes through add and csel: add makes the new sum,
  // and csel picks the earlier sum or the new one. The earlier sum is the one that the csel before picked:
  // for the first add of the loop, the last csel of the loop.
  const select = row => row.op === 'csel' && /^x\d+, x\d+, x\d+, lt$/.test(row.args);
  // The values follow the registers: the earlier sum that csel reads is the one that the csel before wrote,
  // and no other instruction writes it on any way between them, through code outside the loop too. Another write
  // that reaches csel stands outside the loop: the sum before the loop. The add between the two csel reads the same
  // register, so it reads the same sum. Only add writes the new sum that csel reads. Every add takes an element of its
  // own besides the sum, and the flags that its csel reads on every way to it come from a comparison of the register
  // into which that element was read with the threshold.
  const pairs = (rows, body) => {
    const adds = body.filter(row => sumAdd(row) && operands(row).slice(1)
      .some(operand => elementOf(rows, body, row, operand) !== null));
    const selects = body.filter(select);
    const taken = adds.map((add, i) => addedElement(rows, body, add, operands(selects.at(i - 1) ?? add)[0]));
    const linked = adds.length === selects.length && distinct(rows, taken) && adds.every((add, i) => {
      const [fresh, ...read] = operands(add);
      const [, earlier, picked] = operands(selects[i]);
      const [previous] = operands(selects.at(i - 1));
      const made = reaching(rows, selects[i], picked);
      const kept = reaching(rows, selects[i], earlier);
      const flags = flagsOf(rows, selects[i]);
      const [value, bound] = flags?.op === 'cmp' && /^x\d+, x\d+$/.test(flags.args) ? operands(flags) : [];
      return selects[i].at > add.at && !(selects[i].at > adds[i + 1]?.at) && read.includes(previous)
        && earlier === previous && picked === fresh && made.length === 1 && made[0] === add
        && kept.includes(selects.at(i - 1)) && kept.every(each => each === selects.at(i - 1) || !body.includes(each))
        && !between(rows, selects.at(i - 1), selects[i])
          .some(row => written(row).some(each => sameRegister(each, earlier)))
        && value !== undefined && valueOf(rows, flags, bound) === THRESHOLD
        && loadedAt(rows, flags, value) === taken[i];
    });
    // No jump of the loop depends on an element: every jump is a conditional one that reads the flags of
    // a comparison of the counter with a number or with a register that the loop does not write
    const fixed = bound => !body.some(row => written(row).some(each => sameRegister(each, bound)));
    const onCounter = body.filter(row => JUMP.test(row.op)).every(jump => {
      const compare = flagsOf(rows, jump);
      const [counter, bound] = compare?.op === 'cmp' ? operands(compare) : [];
      return /^b\.\w+$/.test(jump.op) && counters(body).includes(counter) && bound !== undefined && fixed(bound);
    });
    return { adds: adds.length, selects: selects.length, elements: counted(rows, body), linked, onCounter,
      bounds: thresholds(rows, body) };
  };
  for (const [name, data] of [['sum-cmov', 'случайных'], ['sum-cmov-sorted', 'отсортированных']]) {
    const rows = instructions(name);
    const loops = arrayLoops(rows).map(body => pairs(rows, body));
    expect('asm', loops.length > 0 && loops.every(loop => loop.elements > 0 && loop.linked && loop.onCounter
        && loop.adds === loop.selects && loop.adds === loop.elements),
      `по умолчанию на ${data} данных в каждом внутреннем цикле C2 на каждый элемент приходятся add и csel: add`
        + ' прибавляет элемент к сумме, csel выбирает прежнюю или новую сумму, а следующее add читает выбранную.'
        + ' Переходы цикла идут только по сравнению счётчика',
      ...loops.map(loop => `сложений ${loop.adds}, csel ${loop.selects},`
        + ` элементов за итерацию ${stepOf(loop.elements)}, цепочка ${loop.linked ? 'сходится' : 'не сходится'},`
        + ` ${loop.bounds}, переходы ${loop.onCounter ? 'только по счётчику' : 'не только по счётчику'}`));
  }

  // Whether a comparison of an element decides if the instruction runs.
  // Either the block of the instruction follows a jump b.lt that reads the flags of the comparison, and the jump goes
  // around the instruction: no way from its target reaches the instruction before a read of the element again.
  // Or the block follows a jump without condition and a jump b.ge that reads them is the only way into it.
  // The flags of the jump come from the comparison on every way to the jump.
  // The comparison of an element compares a register that a read of the array wrote with the threshold.
  // Every write of these registers that reaches the comparison must be such a read and give the threshold.
  // The jumps of the loop bring the read to the comparison, so the read may stand after it in the listing.
  // The instruction works on the compared element: one of the registers it reads holds the element or a value made
  // from it.
  const decided = (rows, row) => {
    const targets = new Set(rows.filter(each => JUMP.test(each.op)).map(each => each.target));
    let start = rows.indexOf(row);
    while (start > 0 && !JUMP.test(rows[start - 1].op) && !targets.has(rows[start].at)) start--;
    const before = rows[start - 1];
    const into = rows.filter(each => JUMP.test(each.op) && each.target === rows[start].at);
    // The reads of the element when a jump reads the flags of its comparison, or null
    const readsOf = jump => {
      const compared = flagsOf(rows, jump);
      const [value, bound] = compared?.op === 'cmp' && /^x\d+, x\d+$/.test(compared.args) ? operands(compared) : [];
      if (!value) return null;
      const loads = reaching(rows, compared, value);
      const read = loads.length > 0 && loads.every(each => each && arrayRead(rows, each));
      if (!read || valueOf(rows, compared, bound) !== THRESHOLD) return null;
      const elements = new Set(loads.map(each => element(each, value)));
      // A multiplication with an addition, such as madd, takes the element as a multiplier and not as its last operand
      const taken = ACCUMULATE.test(row.op) ? operands(row).slice(1, 3) : operands(row).slice(1);
      return taken.some(operand => /^[xw]\d+$/.test(operand) && fromElement(rows, row, operand, elements))
        ? loads : null;
    };
    const loads = into.length === 0 && before?.op === 'b.lt' ? readsOf(before) : null;
    const skipped = loads !== null && skips(rows, before, row, loads);
    const entered = before?.op === 'b' && into.length === 1 && into[0].op === 'b.ge' && readsOf(into[0]) !== null;
    return skipped || entered;
  };
  const shown = row => `+0x${row.at.toString(16)}: ${row.op} ${row.args}`;
  const kept = instructions('sum-if');
  expect('asm', !kept.some(row => row.op === 'csel' && row.args.startsWith('x')),
    'при запрете cmov csel для суммы нет');
  // For every loop over the array: the number of additions of an element and the number of elements of a step.
  // An addition of an element adds a value made from one read of the loop to the sum in the register that it writes,
  // and no two additions take the same element. All the additions write one sum, and no other instruction writes it
  // on a way around the loop: in the body or in the code outside it that a way from a jump back of the body passes on
  // its way back to that jump.
  const steps = rows => arrayLoops(rows).map(body => {
    const adds = body.filter(row => sumAdd(row) && addedElement(rows, body, row) !== null);
    const sums = [...new Set(adds.map(row => operands(row)[0]))];
    const stray = [...aroundOf(rows, body)].filter(row => !adds.includes(row)
      && written(row).some(each => sums.some(sum => sameRegister(each, sum))));
    return {
      adds: adds.length,
      own: distinct(rows, adds.map(row => addedElement(rows, body, row))),
      chained: sums.length === 1 && stray.length === 0,
      elements: counted(rows, body),
      bounds: thresholds(rows, body),
    };
  });
  const stepped = loops => loops.length > 0
    && loops.every(loop => loop.elements > 0 && loop.adds === loop.elements && loop.own && loop.chained);
  const stepsShown = loops => loops.map(loop => `сложений ${loop.adds}, сдвиг счётчика ${stepOf(loop.elements)},`
    + ` свои элементы подряд: ${loop.own ? 'да' : 'нет'}, сумму меняют только они: ${loop.chained ? 'да' : 'нет'},`
    + ` ${loop.bounds}`);
  const keptAdds = kept.filter(sumAdd);
  const free = keptAdds.filter(row => !decided(kept, row));
  const keptLoops = steps(kept);
  expect('asm', keptAdds.length > 0 && stepped(keptLoops) && free.length === 0,
    'при запрете cmov в каждом цикле по массиву сложений элементов столько, на сколько элементов цикл сдвигает'
      + ' счётчик, сумму меняют только они, и каждое сложение выполняется, только если переход по сравнению элемента'
      + ' его не обходит',
    ...stepsShown(keptLoops), ...free.map(shown));

  // The same steps of a chain, a given number of times
  const repeated = (count, ...steps) => Array.from({ length: count }, () => steps).flat().join('; ');
  // The loop has exactly the sums with these chains and uses this number of unchanged registers in them
  const built = (loop, masks, ...chains) => loop.sums.length === chains.length
    && loop.sums.every((sum, i) => sum.shape.join('; ') === chains[i] && sum.masks.length === masks);
  const stride = sumLoop('stride1');
  expect('asm', stride.everyLong && built(stride, 0, repeated(stride.step, 'add long')),
    'в цикле шага 1 одна сумма: между её значениями столько сложений, сколько элементов читает итерация',
    stride.step, ...stride.sums.map(sum => sum.shape.length));
  expect('asm', stride.array === 'x1#0x10',
    'цикл шага 1 читает массив из поля объекта, который метод получает в x1', stride.array);

  const vectorAdd = row => row.op === 'add' && /^v\d+\.2d, v\d+\.2d, v\d+\.2d$/.test(row.args);
  // A read of a vector of two longs of the array into a q register
  const vectorRead = (rows, row) => row.op === 'ldr' && /^q\d+$/.test(operands(row)[0]) && fromArray(rows, row);
  // The main vector loop of a listing: the innermost loop with the most additions of vectors of two longs.
  // The additions form a chain only if each one reads the result of the previous addition and no other instruction
  // of the loop writes the register of the sum under any of its names, such as q16 for v16. No jump leads into the
  // loop past its first instruction, so every way runs all the additions.
  // The diagnostic lists the additions that do not read their destination register, the other writes of the sum and
  // the jumps into the loop.
  // Each addition adds the vector of one read of the loop: the only write of its other register that reaches it is
  // that read. The loop adds all the vectors of its part of the array when the reads of the additions take vectors
  // of 16 bytes in a row from one value of the base register: then no two additions take the same read.
  const vectorNumber = register => register.match(/^[vqdshb](\d+)\b/)?.[1];
  const vectorLoop = name => {
    const rows = instructions(name);
    const [body = []] = innermostLoops(rows)
      .sort((a, c) => c.filter(vectorAdd).length - a.filter(vectorAdd).length);
    const addRows = body.filter(vectorAdd);
    const adds = addRows.map(row => row.args.split(', '));
    const sums = new Set(adds.map(([written]) => vectorNumber(written)));
    const reads = addRows.map(row => {
      const others = operands(row).slice(1).filter(register => !sums.has(vectorNumber(register)));
      const writes = others.length === 1 ? reaching(rows, row, others[0]) : [];
      return writes.length === 1 && body.includes(writes[0]) && vectorRead(rows, writes[0]) ? writes[0] : null;
    });
    const places = reads.filter(Boolean).map(read => place(rows, read));
    const offsets = places.map(each => each.offset).sort((a, c) => a - c);
    return {
      adds: adds.length,
      sums: [...new Set(adds.map(([written]) => written))],
      stray: [
        ...adds.filter(([written, ...read]) => !read.includes(written)).map(args => `add ${args.join(', ')}`),
        ...body.filter(row => !vectorAdd(row) && written(row).some(register => sums.has(vectorNumber(register))))
          .map(row => `${row.op} ${row.args}`),
        ...(body.length > 0 ? entries(rows, body[0], body.at(-1)) : [])
          .map(row => `переход в цикл: +0x${row.at.toString(16)}: ${row.op} ${row.args}`),
      ],
      steps: body.filter(row => row.op === 'add' && /^(w\d+), \1, #\w+$/.test(row.args))
        .map(row => immediate(row.args.split(', ')[2])),
      reads: reads.map(read => (read ? `+0x${read.at.toString(16)}` : 'нет чтения')),
      own: reads.every(Boolean) && new Set(places.map(each => each.base)).size === 1
        && offsets.every((offset, i) => offset === offsets[0] + 16 * i),
    };
  };

  const [forced, manual] = [
    ['stride1-vectorized', 'с AutoVectorizationOverrideProfitability=2 цикл шага 1'],
    ['vector-sum', 'цикл с одной векторной суммой'],
  ].map(([name, title]) => {
    const loop = vectorLoop(name);
    expect('asm', loop.adds > 0 && loop.steps.length === 1 && loop.steps[0] === loop.adds * 2,
      `${title} складывает векторы из двух long: сложений вдвое меньше, чем элементов за итерацию`,
      loop.adds, ...loop.steps);
    expect('asm', loop.sums.length === 1 && loop.stray.length === 0,
      `${title} прибавляет все векторы к одному регистру`, ...loop.sums, ...loop.stray);
    expect('asm', loop.own,
      `${title} прибавляет векторы своих чтений: каждое сложение берёт вектор отдельного чтения массива в цикле, и`
        + ' чтения идут подряд по 16 байт', ...loop.reads);
    return loop;
  });
  expect('asm', manual.adds === forced.adds,
    'циклы одной векторной суммы и шага 1 с флагом делают поровну векторных сложений за итерацию',
    manual.adds, forced.adds);
  expect('asm', !instructions('stride1').some(vectorAdd), 'без этого флага в листинге шага 1 векторных сложений нет');
  // Chart 31 compares the vector sums with these two plain loops of VectorSumBench
  const [plainOne, plainTwo] = ['plain-sum-one', 'plain-sum-two'].map(sumLoop);
  expect('asm', ['plain-sum-one', 'plain-sum-two'].every(name => !instructions(name).some(vectorAdd))
      && plainOne.everyLong && built(plainOne, 0, repeated(plainOne.step, 'add long'))
      && plainTwo.everyLong && built(plainTwo, 0, ...Array(2).fill(repeated(plainTwo.step / 2, 'add long'))),
    'в листингах oneSum и twoSums VectorSumBench векторных сложений нет: в цикле oneSum одна сумма, в цикле twoSums'
      + ' две, и каждое сложение прибавляет один элемент', plainOne.step, plainOne.sums.length, plainTwo.step,
    plainTwo.sums.length);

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

  const [single, quad] = ['one', 'four'].map(loop => sumLoop(`sum-${loop}`));
  expect('asm', single.everyLong && built(single, 0, repeated(single.step, 'add long')),
    'в цикле с одной суммой по элементу за итерацию Java все сложения идут друг за другом в одну сумму',
    single.step, single.sums.length);
  expect('asm', quad.everyLong && built(quad, 0, ...Array(4).fill(repeated(quad.step / 4, 'add long'))),
    'в цикле с четырьмя суммами четыре независимые суммы, у каждой свои сложения', quad.step, quad.sums.length);

  const sumLoops = [pair, two, xorOutside, xorInside, single, quad];
  expect('asm', sumLoops.every(loop => loop.array === 'x1'),
    'циклы сумм читают массив, который метод получает первым аргументом', ...sumLoops.map(loop => loop.array));
  const masks = [xorOutside, xorInside].flatMap(loop => loop.sums.flatMap(sum => sum.masks));
  expect('asm', masks.every(mask => mask.startsWith('meetup/cpu/CacheProbe#')),
    'маска в циклах с xor прочитана из поля класса CacheProbe', ...masks);

  // In the loop with the heavy body of if a jump on the comparison of an element skips the code with the multiplication
  const mixed = instructions('sum-mixed');
  const products = mixed.filter(row => MULTIPLY.test(row.op));
  const unskipped = products.filter(row => !decided(mixed, row));
  const mixedLoops = steps(mixed);
  expect('asm', products.length > 0 && unskipped.length === 0 && stepped(mixedLoops),
    'в листинге цикла с тяжёлым телом if каждое умножение выполняется, только если переход по сравнению элемента'
      + ' его не обходит, а в каждом цикле по массиву сложений элементов столько, на сколько элементов цикл сдвигает'
      + ' счётчик, и сумму меняют только они',
    `умножений ${products.length}`, ...stepsShown(mixedLoops), ...unskipped.map(shown));
}

// ---------- Build ----------

// Text of slides.md without HTML comments. A comment turns into the same number of empty lines.
function slidesWithoutComments() {
  return readFileSync('slides/slides.md', 'utf8').replace(/<!--[\s\S]*?-->/g, comment => comment.replace(/[^\n]/g, ''));
}

// The fence at the start of a line of slides.md or null when the line has none.
// A fence is three or more backticks or tildes, indented by up to three spaces.
function fenceOf(row) {
  return row.match(/^ {0,3}(`{3,}|~{3,})/)?.[1] ?? null;
}

// The state is the opening fence of the current code block or null outside of a block.
// The function takes the state before a line and returns the state after it.
// A fence closes a block when it has the same character and is at least as long as the opening one.
function afterFence(open, row) {
  const fence = fenceOf(row);
  if (fence === null) return open;
  if (open === null) return fence;
  return fence[0] === open[0] && fence.length >= open.length ? null : open;
}

// Returns lines outside fenced code blocks. The first row must lie outside an open block.
function outsideCode(rows) {
  let open = null;
  return rows.filter(row => {
    const before = open;
    open = afterFence(open, row);
    return before === null && open === null;
  });
}

// Lines of slides.md outside HTML comments and fenced code blocks
function visibleLines() {
  return outsideCode(slidesWithoutComments().split('\n'));
}

// The units that numbersOf() reads after a number. It handles the percent sign separately.
const UNIT = 'нс|мкс|мс|секунд(?:а|у|ы)?|раза?|байт(?:а|ов)?|КБ|МБ|ГБ|млн|млрд|тыс|такт(?:а|ов)?';

// Extracts numbers with their units from the text of a slide: «56 мс», «×13», «47 %».
// These ways to write a number give the same result: with or without spaces between groups of digits,
// with or without a space after ×, with spaces or a tab before the unit, inside Markdown asterisks
// or inside the tags mark, strong, b, em and i.
// A hyphen between digits counts as the dash of a range.
// A unit on the next line does not belong to the number, because Marp shows that line break.
// Code spans and style blocks are skipped. A name such as L1 and a version such as 26.15.0 give no numbers.
// A decimal point between digits counts as a decimal comma.
function numbersOf(text) {
  const plain = text
    .replace(/<style[\s\S]*?<\/style>|`[^`]*`/g, '\n')
    .replace(/<\/?(?:mark|strong|b|em|i)(?:\s[^<>]*)?>|\*/g, '')
    .replace(/<\/?[a-z][^<>]*>|\|/gi, '\n')
    .replace(/(\d)\.(\d)/g, '$1,$2')
    .replace(/[\t\p{Zs}]+/gu, ' ')
    .replace(/(?<=\d)-(?=\d)/g, '–');

  const number = new RegExp(
    '(?<![\\p{L}\\d_.,\\-−+#])(?:(×) ?)?(\\d+(?: \\d{3})*(?:,\\d+)?)'
      + `(?: ?(%)| ?(${UNIT})(?!\\p{L})|(?![\\d\\p{L}_]|[.,-]\\d))`,
    'gu');
  return [...plain.matchAll(number)].map(([, sign = '', digits, percent, unit]) =>
    `${sign}${digits.replaceAll(' ', '')}${percent ? ' %' : unit ? ` ${unit}` : ''}`);
}

// Returns the expected and actual counts for missing and extra numbers
function differingNumbers(texts, slide) {
  const count = numbers => numbers.reduce((counts, each) => counts.set(each, (counts.get(each) ?? 0) + 1), new Map());
  const asked = count(texts.flatMap(numbersOf));
  const shown = count(numbersOf(slide));
  return new Map([...asked.keys(), ...shown.keys()]
    .map(number => [number, { asked: asked.get(number) ?? 0, shown: shown.get(number) ?? 0 }])
    .filter(([, counts]) => counts.asked !== counts.shown));
}

function countedText(slide) {
  const options = votedQuestions.get(slide.title) ?? [];
  return slide.text.split('\n').filter(row => !options.includes(row)).join('\n')
    .replace(/<div class="run">[\s\S]*?<\/div>|<pre>[\s\S]*?<\/pre>|`[^`]*`/g, '\n')
    .replace(/\]\([^)\n]*\)/g, ']')
    .replace(/https?:\/\/[^\s<"']+/g, '')
    .replace(/^\d+[.)] /gm, '')
    .replace(/^# Акт \d+\. /m, '# ');
}

// Returns one string per slide without front matter, HTML comments or fenced code blocks
function visibleSlides() {
  const rows = slidesWithoutComments().split('\n');
  return slideRanges().map(([start, end]) => outsideCode(rows.slice(start, end)).join('\n'));
}

// Compares the address in <desc> of slides/qr.svg with the line «Код и слайды: …»,
// which the slides must hold outside comments and fenced code blocks
function qrClaim() {
  if (!existsSync('slides/qr.svg')) throw new Error('Нет slides/qr.svg. Нарисуйте QR-код: make qr');
  const address = readFileSync('slides/qr.svg', 'utf8').match(/<desc>([^<]*)<\/desc>/)?.[1];
  if (address === undefined) throw new Error('В slides/qr.svg нет описания с адресом. Перерисуйте QR-код: make qr');

  const shown = visibleLines().filter(row => row.startsWith('Код и слайды: '));
  if (shown.length === 0) {
    throw new Error(`На слайдах нет строки «Код и слайды: ${address}» с адресом из описания slides/qr.svg.`
      + ' Генератор ищет её вне комментариев и блоков кода Markdown');
  }
  if (!shown.includes(`Код и слайды: ${address}`)) {
    throw new Error(`В описании slides/qr.svg стоит адрес ${address}, а на слайдах его нет.`
      + ` Найдено: «${shown.join('», «')}». Если адрес на слайде верен, перерисуйте QR-код: make qr`);
  }
}

// The slides that embed a picture, each with its number and title, by the path written in the Markdown.
// Slides are separated by a line of three dashes. The front matter does not count as a slide.
function slideIndex() {
  const text = slidesWithoutComments().split('\n');
  const index = new Map();
  // A Markdown image or an img tag. The text of the image may hold escaped brackets and pairs of brackets nested up to
  // three deep. The names of the tag and of the attribute may be in any case. The attributes of the tag may stand on
  // several lines, = may have spaces around it, and the value may stand in either quotes or in none.
  // A value in quotes may hold >, as in markdown-it, which passes such a tag to the slide. An image with an empty path
  // and a tag without src show no picture, so they get the empty path.
  const label = [1, 2, 3].reduce(inner => String.raw`(?:\\.|[^[\]\\]|\[${inner}\])*`, String.raw`(?:\\.|[^[\]\\])*`);
  const value = String.raw`(?:"[^"]*"|'[^']*'|[^\s"'=<>\`]+)`;
  const attribute = String.raw`\s+(?!src\s*=)[a-z_:][\w:.-]*(?:\s*=\s*${value})?`;
  const picture = new RegExp(String.raw`!\[${label}\]\(([^)]*)\)`
    + String.raw`|<img(?:${attribute})*\s+src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\`]+))`
    + String.raw`|<img(?:${attribute})*\s*\/?()>`, 'gi');
  slideRanges().forEach(([start, end], i) => {
    let title = '';
    let open = null;
    // The lines outside code blocks, each with the title above it
    const kept = [];
    for (const row of text.slice(start, end)) {
      const before = open;
      open = afterFence(open, row);
      if (before !== null || open !== null) continue;
      const heading = row.match(/^#{1,2} (.+)/);
      if (heading) title = heading[1];
      kept.push({ row, title });
    }
    const joined = kept.map(each => each.row).join('\n');
    // markdown-it takes the path of an image like ![text][label] from a definition [label]: path. The generator finds
    // no such image, so it refuses the definition. A selector of a style such as [data-x]:last-child is none.
    const unstyled = joined.replace(/<style[\s\S]*?<\/style>/gi, style => style.replace(/[^\n]/g, '')).split('\n');
    const defined = kept[unstyled.findIndex(row => /^ {0,3}\[(?:\\.|[^\\\]])+\]:/.test(row))];
    if (defined) {
      throw new Error(`На слайде ${i + 1} «${defined.title}» определена ссылка «${defined.row.trim()}»: генератор`
        + ' не находит картинки по таким ссылкам. Укажите путь картинки в круглых скобках');
    }
    for (const found of joined.matchAll(picture)) {
      const path = found.slice(1).find(each => each !== undefined);
      const line = joined.slice(0, found.index).split('\n').length - 1;
      index.set(path, [...index.get(path) ?? [], { number: i + 1, title: kept[line].title }]);
    }
  });
  return index;
}

// The ranges of the lines of the slides: a line --- outside comments and code blocks separates two slides.
// The front matter is not a slide.
function slideRanges() {
  const rows = slidesWithoutComments().split('\n');
  const ranges = [];
  let start = rows[0] === '---' ? rows.indexOf('---', 1) + 1 : 0;
  let open = null;
  for (let i = start; i < rows.length; i++) {
    const before = open;
    open = afterFence(open, rows[i]);
    if (before === null && open === null && rows[i] === '---') {
      ranges.push([start, i]);
      start = i + 1;
    }
  }
  return [...ranges, [start, rows.length]];
}

// The slides that embed the final picture of a chart, for the progress line. Empty when slides.md is not readable.
function slideNote(name) {
  try {
    const places = slideIndex().get(`charts/${name}.svg`);
    if (!places) return '  → нет на слайдах';
    return `  → ${places.map(where => `слайд ${where.number} «${where.title}»`).join(', ')}`;
  } catch {
    return '';
  }
}

const wanted = process.argv.slice(2);
// A full measurement that did not end may leave records that do not match the CPU and the version of Node in results/
if (existsSync(`${RESULTS}/incomplete`)) {
  console.error('Полный замер не закончен: повторите make measure. Подробности в README.md');
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });
let failed = 0;
// The pictures that this run drew. A chart that the generator no longer draws may still lie in the directory.
const drawn = new Set();
for (const [name, build] of Object.entries(charts)) {
  if (wanted.length && !wanted.some(prefix => name.startsWith(prefix))) continue;
  try {
    drawnTop = Infinity;
    drawnBottom = 0;
    const pictures = stages(build());
    pictures.forEach((picture, shown) => {
      const last = shown === pictures.length - 1;
      const path = `${OUT}/${name}${last ? '' : `.${shown + 1}`}.svg`;
      writeFileSync(path, picture);
      drawn.add(path);
    });
    // A chart that lost a click leaves no picture of it behind
    for (let extra = pictures.length; existsSync(`${OUT}/${name}.${extra}.svg`); extra++) {
      rmSync(`${OUT}/${name}.${extra}.svg`);
    }
    const clicks = pictures.length > 1 ? `, картинок по кликам: ${pictures.length}` : '';
    console.log(`готово   ${name}.svg${clicks}${slideNote(name)}`);
  } catch (error) {
    failed++;
    console.error(`ОШИБКА   ${name}: ${error.message}`);
  }
}
if (!wanted.length) {
  try {
    for (const [path, places] of slideIndex()) {
      // The page of make slides-fit takes a path from the root, such as /qr.svg, from the root of the file system and
      // not from the directory of the slides, so such a path may show another file or none
      if (posix.isAbsolute(path)) {
        for (const where of places) {
          failed++;
          console.error(`ОШИБКА   слайд ${where.number} «${where.title}» ссылается на путь от корня ${path}: страница`
            + ' make slides-fit ищет его от корня файловой системы. Укажите путь от каталога slides');
        }
        continue;
      }
      // A path like ./charts/name.svg names the same file as charts/name.svg. On a volume that ignores the case of
      // names Charts/name.svg names it too, so such a path counts as a chart and must match a drawn one exactly.
      const file = posix.join('slides', path);
      const chart = file.toLowerCase().startsWith(`${OUT.toLowerCase()}/`);
      // The path must name a file: an empty path or the path of a directory shows no picture
      const found = chart ? null : statSync(file, { throwIfNoEntry: false });
      if (chart ? drawn.has(file) : found?.isFile()) continue;
      const missing = chart ? `график, который этот запуск не построил: ${file}` : path === '' ? 'картинку без пути'
        : found ? `каталог ${file}, а не на файл` : `несуществующий файл: ${file}`;
      for (const where of places) {
        failed++;
        console.error(`ОШИБКА   слайд ${where.number} «${where.title}» ссылается на ${missing}`);
      }
    }
    const visible = visibleLines();
    const hasLinesInARow = piece => {
      const part = piece.split('\n');
      return visible.some((_, at) => part.every((line, i) => visible[at + i] === line));
    };
    // The generator identifies a slide by its title and counts numbers only in its body
    const slides = visibleSlides()
      .map(slide => ({ title: slide.match(/^## (.+)$/m)?.[1], text: slide.replace(/^## .+$/m, '') }));

    const written = readFileSync('slides/slides.md', 'utf8').split('\n');
    for (const expected of noteLines().filter(line => !written.includes(line))) {
      failed++;
      console.error(`ОШИБКА   в заметках slides/slides.md нет строки с числом из замера: ${expected}`);
    }

    const { answers, numbered } = slideLines();
    for (const expected of answers.filter(answer => !hasLinesInARow(answer))) {
      failed++;
      const [heading, , answer] = expected.split('\n');
      const found = slides.filter(slide => `## ${slide.title}` === heading)
        .flatMap(slide => slide.text.split('\n').filter(row => ANSWER_BLOCK.test(row)));
      console.error(`ОШИБКА   на слайде «${heading.slice(3)}» ${found.includes(answer)
        ? `ответ «${answer}» стоит не сразу после заголовка и пустой строки`
        : `вместо ответа «${answer}» стоит «${found.join('», «')}»`}`);
    }

    const wanted = new Map();
    let title;
    for (const item of numbered) {
      if (typeof item !== 'string') {
        title = item.slide;
        if (!wanted.has(title)) wanted.set(title, []);
        continue;
      }
      if (title === undefined) throw new Error(`Перед текстом нет заголовка слайда: ${item}`);
      if (numbersOf(item).length === 0) throw new Error(`В тексте нет чисел для сверки: ${item}`);
      wanted.get(title).push(item);
    }

    for (const heading of wanted.keys()) {
      const titled = slides.filter(slide => slide.title === heading).length;
      if (titled !== 1) {
        failed++;
        console.error(`ОШИБКА   слайдов с заголовком «${heading}»: ${titled}, нужен один`);
      }
    }

    const answered = new Set(answers.map(answer => answer.split('\n')[0].replace(/^## /, '')));
    for (const slide of slides) {
      const named = wanted.has(slide.title) || votedQuestions.has(slide.title) || answered.has(slide.title);
      if (!named && numbersOf(slide.title ?? '').length > 0) {
        failed++;
        console.error(`ОШИБКА   генератору неизвестен заголовок с числом «${slide.title}».`
          + ' Добавьте его в numbered вызовом on()');
      }

      // A slide without a ## title has no key, so the message shows its first line with text
      const name = slide.title === undefined
        ? `с первой строкой «${slide.text.split('\n').find(row => row.trim())}»` : `«${slide.title}»`;
      const texts = wanted.get(slide.title) ?? [];
      const differing = differingNumbers(texts, countedText(slide));
      const listed = numbers => [...numbers]
        .map(([number, { asked, shown }]) => `«${number}» (нужно ${asked}, есть ${shown})`).join(', ');

      const lacking = new Map([...differing].filter(([, { asked, shown }]) => shown < asked));
      if (lacking.size > 0) {
        failed++;
        const sources = texts.filter(text => numbersOf(text).some(number => lacking.has(number)));
        console.error(`ОШИБКА   на слайде ${name} не хватает чисел: ${listed(lacking)}.`
          + ` Тексты генератора:${sources.map(text => `\n  ${text}`).join('')}`);
      }

      const extra = new Map([...differing].filter(([, { asked, shown }]) => shown > asked));
      if (extra.size > 0) {
        failed++;
        console.error(`ОШИБКА   на слайде ${name} лишние числа: ${listed(extra)}.`
          + ' Уберите их или добавьте тексты с ними в список numbered функции slideLines() под on() с заголовком'
          + ' этого слайда. Слайду без заголовка ## сначала дайте заголовок');
      }
    }
  } catch (error) {
    failed++;
    console.error(`ОШИБКА   сверка текста слайдов: ${error.message}`);
  }
  try {
    qrClaim();
  } catch (error) {
    failed++;
    console.error(`ОШИБКА   QR-код: ${error.message}`);
  }
  try {
    jvmClaims();
  } catch (error) {
    failed++;
    console.error(`ОШИБКА   версии JVM: ${error.message}`);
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
    shapeClaims();
    v8BranchClaims();
    deoptClaims();
    listingClaims();
  } catch (error) {
    failed++;
    console.error(`ОШИБКА   машинный код и листинги на слайдах: ${error.message}`);
  }
  try {
    titleClaims();
  } catch (error) {
    failed++;
    console.error(`ОШИБКА   названия слайдов в документах: ${error.message}`);
  }
}
process.exit(failed ? 1 : 0);
