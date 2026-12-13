// Runs the generator of the charts on changed inputs.
// The generator must refuse records, listings and texts that do not confirm a conclusion of the talk.
// A case without an expected message changes a record or the slides so that every check still holds,
// and the generator must succeed.
// Every case changes one input file of a copy of the repository.
// A case with a chart that must stay also writes a marker into the chart, so a chart drawn anew is seen.
// The changes find their places by the structure of the files, so they survive a new measurement.
// Usage: node tests/generator-test.mjs. The exit code is 1 when a case fails.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const branches = 'results/extra/branch-misses.txt';
const slides = 'slides/slides.md';
const vectorized = 'results/extra/StrideVectorized.json';
const sums = 'results/extra/VectorSums.json';
const sumListing = { file: 'results/extra/asm-vector-sum.s', fixture: 'tests/fixtures/asm-vector-sum.s' };
const overlap = 'results/extra/overlap-probe.txt';
const storeListing = 'results/extra/asm-v8-zero-and-store.s';
const frameStates = 'results/extra/v8-frame-states.txt';
const qr = 'slides/qr.svg';
const slideText = readFileSync(join(root, slides), 'utf8');
// Finds the slide with a title and returns its text without comments. Without such a slide the text is empty.
const shownOn = title => slideText.split('\n---\n').find(part => part.includes(`\n## ${title}\n`))
  ?.replace(/<!--[\s\S]*?-->/g, '') ?? '';
// The rounding case picks a whole number that the slide about delete does not show:
// otherwise the generator would have nothing to report
const deleteSlide = shownOn('Node.js: delete у половины объектов');
const roundedUp = /(?<![\d,])7\s*раз/.test(deleteSlide) ? 8 : 7;

// Gives a change a description, which the report of a case shows
const named = (name, change) => Object.defineProperty(change, 'name', { value: name });

// Gives the change that keeps the first group of the match and replaces the rest of the match with the value
const after = (pattern, value) => named(
  `${pattern} → ${typeof value === 'function' ? 'a computed value' : value}`,
  text => text.replace(
    pattern,
    (match, before, ...groups) => before + (typeof value === 'function' ? value(...groups) : value)),
);

// The text where the number after the first group of the pattern has another last digit
const otherNumber = pattern => named(
  `${pattern} → another last digit`,
  text => text.replace(pattern, (match, before, number) => {
    const digit = (Number(number.at(-1)) + 1) % 10;
    return before + number.slice(0, -1) + digit + match.slice(before.length + number.length);
  }),
);

// Two times in nanoseconds: with all fields and after delete.
// The exact ratio of the second time to the first is key - 0.5, and the ratio of the two doubles is slightly less:
// 2.21 / 0.34 gives 6.499999999999999, and 2.55 / 0.34 gives 7.499999999999999.
const belowHalf = { 7: ['0.34', '2.21'], 8: ['0.34', '2.55'] };
const halfwaySlowdown = named(`time after delete = ${roundedUp - 0.5} × time with all fields`, text => {
  // Without the slide the case is stale
  if (!deleteSlide) return text;
  const [all, deleted] = belowHalf[roundedUp];
  return text.replace(/(все поля заданы сразу +)[\d.]+/, `$1${all}`)
    .replace(/(поле удалено через delete +)[\d.]+/, `$1${deleted}`);
});

// Scales the time of another variant, so the case survives a new measurement
const shapesTime = ({ of, from, times }) => named(`time[${of}] = ${times} × time[${from}]`, text => {
  const time = Number(text.match(new RegExp(`форм объектов: ${from} +([\\d.]+)`))[1]);
  return text.replace(new RegExp(`(форм объектов: ${of} +)[\\d.]+`), `$1${(time * times).toFixed(2)}`);
});

// Sets the three times in the record of node/shapes-real.js: all fields set, y absent from creation, y deleted
const realTimes = (name, { whole, created, deleted }) => named(name, text => text
  .replace(/(все поля заданы сразу +)[\d.]+/, `$1${whole}`)
  .replace(/(поле не задано сразу +)[\d.]+/, `$1${created}`)
  .replace(/(поле удалено через delete +)[\d.]+/, `$1${deleted}`));
const createdWithoutAsAfterDelete = named('time without y from creation = time after delete', text => text.replace(
  /(поле не задано сразу +)[\d.]+/, `$1${text.match(/поле удалено через delete +([\d.]+)/)[1]}`));
const storeTimeLowered = named('time of loop with store − 0.01 ms', text => text.replace(
  /(литерал 0 и запись в массив +)([\d.]+)/, (match, before, time) => before + (Number(time) - 0.01).toFixed(2)));

// Sets the mean time of every fast window with the weight 0 to 15 % above the cost of System.nanoTime() or below it.
// The direction is the one where the number on the slide must change.
// The demo prints numbers in the locale of the JVM, so the decimal separator may be a comma.
const fastWindowsMoved = named('fast windows with weight 0 = System.nanoTime() ± 15 %', text => {
  const footnote = slideText.match(/Шкала логарифмическая\.<br>(\d+(?:,\d+)?) нс/);
  if (!footnote) return text;
  const shown = Number(footnote[1].replace(',', '.'));
  const timer = Number(text.match(/^System\.nanoTime\(\): (\d+[.,]\d+)/m)[1].replace(',', '.'));
  const moved = timer * (shown > timer ? 0.85 : 1.15);
  return text.replace(/(weight=0 +)\d+([.,])\d( нс\/вызов)/g, (match, before, separator, unit) =>
    before + moved.toFixed(1).replace('.', separator) + unit);
});

// The highlighted time in nanoseconds: a call with the static final weight 0
const staticZero = slideText.match(/<mark>(\d+,\d+) нс<\/mark>/)?.[1];
// Applies a change to a text outside its comments, so a case cannot pass on the speaker notes alone
const outsideComments = change => text => text.split(/(<!--[\s\S]*?-->)/)
  .map((piece, index) => (index % 2 === 0 ? change(piece) : piece)).join('');
// Replaces a pattern on the slide with a title.
// The pattern must match the given number of times outside HTML comments.
// Otherwise the text stays as it is, and the test reports a stale case.
const onSlide = (title, pattern, to, times) => named(`${title}: ${pattern} → ${to}`, text => {
  const parts = text.split('\n---\n');
  const at = parts.findIndex(part => part.includes(`\n## ${title}\n`));
  if (shownOn(title).match(pattern)?.length !== times) return text;
  parts[at] = outsideComments(piece => piece.replace(pattern, to))(parts[at]);
  return parts.join('\n---\n');
});
// Moves a conclusion to the slide before its own: the number stays in the talk but leaves the checked slide.
// Without the slide or its conclusion the text stays as it is, and the test reports a stale case.
const conclusionOnPreviousSlide = named('conclusion of cache slide → slide before it', text => {
  const parts = text.split('\n---\n');
  const at = parts.findIndex(part => part.includes('\n## Сколько ждать одно чтение: кэш и память\n'));
  const conclusion = parts[at]?.match(/^\*\*Вывод\.\*\*[^\n]*\n/m)?.[0];
  if (at < 1 || !conclusion) return text;
  parts[at] = parts[at].replace(conclusion, '');
  parts[at - 1] += `\n${conclusion}`;
  return parts.join('\n---\n');
});
const noBreakSpacesInNumbers = named('no-break spaces inside numbers',
  outsideComments(text => text.replace(/(?<=\d) (?=\d{3}(?!\d))/g, '\u00a0')));
const noSpacesInNumbers = named('no spaces inside numbers',
  outsideComments(text => text.replace(/(?<=\d) (?=\d{3}(?!\d))/g, '')));
const hyphensInRanges = named('hyphens in ranges of numbers',
  outsideComments(text => text.replace(/(?<=\d)–(?=\d)/g, '-')));
// Puts a separator between the marked time of a call and its unit
const beforeUnit = (name, separator) => named(`${name} before unit`, text =>
  text.replace(/(<mark>\d+,\d+) нс(<\/mark>)/, `$1${separator}нс$2`));

// The rounding case picks a percent that the slide of the open question does not show
const riddleSlide = shownOn('Чего мы пока не знаем');
const shorterBy = /(?<![\d,])22\s*%/.test(riddleSlide) ? 23 : 22;
// The time of the pass with the extra read, in milliseconds, when the pass without it takes 16 ms.
// The exact gain is key - 0.5 percent, and the doubles give slightly less:
// 100 * (1 - 12.56 / 16) is 21.499999999999996, and 100 * (1 - 12.4 / 16) is 22.499999999999996.
const belowHalfPercent = { 22: '12.560', 23: '12.400' };
// Without the slide the case is stale
const halfwayGain = named(`extra read: pass ${shorterBy - 0.5} % shorter`, text => (!riddleSlide ? text : text
  .replace(/(\n {2}never +)[\d.,]+/, '$116.000')
  .replace(/(\n {2}period 16384 +)[\d.,]+/, `$1${belowHalfPercent[shorterBy]}`)));

// Sets times in the record of node/shapes.js.
// Each row is [section, shapes, time], where the section 'raised' holds the runs with the raised limit of V8.
// A string sets a fixed time, and a function transforms the recorded time.
const shapesTimes = (name, rows) => named(name, text => {
  const parts = text.split('\nС флагом');
  for (const [section, shapes, time] of rows) {
    const at = section === 'raised' ? 1 : 0;
    parts[at] = parts[at].replace(
      new RegExp(`(форм объектов: ${shapes} +)([\\d.]+)`),
      (match, before, recorded) => before + (typeof time === 'function' ? time(Number(recorded)) : time));
  }
  return parts.join('\nС флагом');
});
const plusHundredth = ns => (ns + 0.01).toFixed(2);

// One more space after the label keeps the record changed when it already holds these counts
const youngAtThreshold = named('semi-space: both counts = 9900', text => text.replace(
  /^(semi-space 512 МБ +)(в молодом поколении после сортировки )\d+( из 10000, после сборки )\d+/m, '$1 $29900$39900'));

// Sets the score of a JMH metric and scales its error, so the relative error stays the same
const scale = (metric, score) => {
  metric.scoreError *= score / metric.score;
  metric.score = score;
};

// Changes the recorded duration of the pass after the sort in the section of node/locality.js with the default settings
const nodeSortedAt = multiple => named(`node/locality: time after the sort ≈ ${multiple} × time before it`, text => {
  const created = Number(text.match(/объекты в порядке создания +([\d.]+)/)[1]);
  return text.replace(/(объекты после сортировки +)[\d.]+/, `$1${(created * multiple).toFixed(1)}`);
});

// The record of sumIfLarge where the time on the sorted data is the given share of the time on the random data
const sortedAt = share => named(`sumIfLarge: sorted time = ${share} × random time`, text => {
  const rows = JSON.parse(text);
  const [random, sorted] = ['false', 'true'].map(order => rows.find(row => row.benchmark.endsWith('.sumIfLarge')
    && row.params.sorted === order && row.params.size === '1000000').primaryMetric);
  scale(sorted, random.score * share);
  return JSON.stringify(rows, null, 4);
});

// The record where a row of a probe has the times of another row with as many reads, so its two times agree
const rowTimes = (target, source) => named(`${target} with the times of ${source}`, text => {
  const times = text.match(new RegExp(`${source} +([\\d.,]+ ms +[\\d.,]+)`))?.[1];
  return times ? text.replace(new RegExp(`(${target} +)[\\d.,]+ ms +[\\d.,]+`), `$1${times}`) : text;
});

// In the group «which longs of the block are read» sets the time of «128 B, second half only»
// to the time of «128 B literal» multiplied by 1.2
const slowerSecondHalf = text => {
  const first = Number(text.match(/which longs of the block are read\n +128 B literal +([\d.,]+)/)?.[1]
    .replace(',', '.'));
  return text.replace(/(128 B, second half only +)[\d.,]+/, (match, before) => before + (first * 1.2).toFixed(3));
};

// Changes the time of the chosen row of a JMH record and keeps its relative error.
// The name of the returned function lets the report tell apart the cases of one benchmark with the same parameters.
const retimed = (benchmark, params, change) => {
  const retime = text => {
    const rows = JSON.parse(text);
    const { primaryMetric } = rows.find(row => row.benchmark.endsWith(`.${benchmark}`)
      && Object.entries(params).every(([name, value]) => row.params[name] === value));
    scale(primaryMetric, change(primaryMetric.score));
    return JSON.stringify(rows, null, 4);
  };
  return named([benchmark, ...Object.values(params), change.name].filter(Boolean).join(' '), retime);
};

const slower = time => time * 1.4;
const fiveTimesSlower = time => time * 5;
const tenthSlower = time => time * 1.1;
const fiftyNanoseconds = () => 50;
// A time of the step 16 that is 5 % below the time of the step 8 on the same 100 million longs
const belowStepEight = () => score('StrideBench', 'stride8', { size: '100000000' }) * 0.95;
// Rounds a number to six significant digits, as the generator does in its messages
const sixDigits = value => String(Number(value.toPrecision(6))).replace('.', ',');

// Adds a second to two lines of the JIT log: the last reset of a version and the regular compilation after it
const laterLastReset = text => {
  const rows = text.trimEnd().split('\n');
  const reset = rows.findLastIndex(row => row.endsWith('made not entrant: marked for deoptimization'));
  const compiled = rows.findIndex((row, i) => i > reset && /scoreDynamic \(\d+ bytes\)$/.test(row));
  const later = row => row.replace(/^\d+/, ms => Number(ms) + 1000);
  return `${rows.map((row, i) => (i === reset || i === compiled ? later(row) : row)).join('\n')}\n`;
};
// Adds a second to the time of every line of the JIT log, as after a slower start of the JVM
const allLinesLater = text => text.replace(/^\d+/gm, ms => Number(ms) + 1000);
const faster = time => time / 1.4;
const steadyOnHotSpot = 'HotSpot без JMH: оба веса равны 0, и со static final вызов короче 10 нс на всех трёх размерах';
const nineAndEight = 'при независимых проходах шаг 8 быстрее шага 1 в 9 раз, при сцепленных — в 8 раз';
// Gives two times of a step from the record of the overlap probe: first the independent pass, then the chained one
const passesOf = (text, step) => text
  .match(new RegExp(`step ${step} +independent passes +([\\d.,]+) ns +chained passes +([\\d.,]+) ns`))
  .slice(1).map(time => decimal(time));
// Writes the two times of a step into the record of the overlap probe
const withPasses = (text, step, independent, chained) => text.replace(
  new RegExp(`(step ${step} +independent passes +)[\\d.,]+( ns +chained passes +)[\\d.,]+`),
  (match, before, between) => `${before}${independent.toFixed(1)}${between}${chained.toFixed(1)}`);
const tenTimesIndependent = named('independent: step 1 / step 8 = 10.4',
  text => withPasses(text, 8, passesOf(text, 1)[0] / 10.4, passesOf(text, 8)[1]));
const nineTimesChained = named('chained: step 1 / step 8 = 9.4',
  text => withPasses(text, 8, passesOf(text, 8)[0], passesOf(text, 1)[1] / 9.4));
// Doubling all times preserves their ratios when the times are printed to one decimal place
const slowerPasses = named('all pass times × 2', text => text.replace(
  /(passes +)([\d.,]+)( ns)/g, (match, before, time, after) => `${before}${(decimal(time) * 2).toFixed(1)}${after}`));
const longerIndependent = named('step 2: independent = chained + 50 ns',
  text => withPasses(text, 2, passesOf(text, 2)[1] + 50, passesOf(text, 2)[1]));
const noWorkWithStore = 'в листинге zeroAndStore найден цикл, и в циклах нет ни умножений, ни загрузок, кроме ldurb';
const keepsMixed = 'в literalZero проверки переполнения i++ ведут к команде BitwiseAndSmi [0] и хранят результат mix';
const keepsNoProduct = 'в zeroAndStore проверки переполнения i++ ведут к команде Inc, и среди значений состояния'
  + ' кадра нет Mul';
// Adds the result of mix to the last frame state of the record, which belongs to zeroAndStore
const mixedInLastState = named('the result of mix in the last frame state', text => text.replace(
  /(значения состояния кадра: [^\n]+)\n$/, '$1, BitwiseXor от Mul и ShiftRightLogical\n'));
// The version of Node.js of the main measurement, as the generator shows it in its messages
const measuredNode = `Node ${readFileSync(join(root, 'results/node/version.txt'), 'utf8').split('\n')[0]}`;
// What the generator says when the note of the summary slide and the record give different ratios.
// The test checks only the text before the number: a new measurement may change the number.
const notedRatio = 'в заметках slides/slides.md нет строки с числом из замера: Если спросят про объём: на списке из'
  + ' 10 тыс. объектов сортировка замедлила обход только в ';
// Writes the ratio 0,5 into that note
const otherNotedRatio = text => text.replace(
  /(сортировка замедлила обход только в )[\d,]+( раза)/, (match, before, after) => `${before}0,5${after}`);
const slightlySlower = time => time * 1.03;
const slightlyFaster = time => time / 1.03;

// A time that a probe printed with a decimal point or with a decimal comma
const decimal = time => Number(time.replace(',', '.'));

// The record of the probe where a read of the 512 MB array takes twice as long
const slowerMemory = text => text.replace(
  /(512 MB +)([\d.,]+)( ms +)([\d.,]+)/,
  (match, size, ms, unit, ns) => `${size}${(decimal(ms) * 2).toFixed(3)}${unit}${(decimal(ns) * 2).toFixed(2)}`);

// Keeps the median read time of the four arrays that fit L1, because only the two extreme rows change.
// The row with the shortest read gets a quarter of its pass time,
// and the row with the longest read gets 2.45 ns per read, just below the limit of 2.5 ns of the generator.
const widerCachedReads = named('the extreme times of a read in L1 move apart', text => {
  const rows = ['16 KB', '32 KB', '64 KB', '128 KB']
    .map(size => text.match(new RegExp(`^ +${size} +([\\d.,]+) ms +([\\d.,]+) ns per read$`, 'm')))
    .toSorted((a, b) => decimal(a[2]) - decimal(b[2]));
  // Both columns of a row are computed for one number of reads:
  // a pass makes as many full cycles over the 128-byte blocks of its array as fit into 30 million reads
  const timed = ([row, ms], pass) => {
    const blocks = Number(row.match(/(\d+) KB/)[1]) * 1024 / 128;
    const reads = blocks * Math.floor(30e6 / blocks);
    const passed = pass(reads).toFixed(3);
    return row.replace(ms, () => passed).replace(/[\d.,]+( ns per read)$/, `${(passed * 1e6 / reads).toFixed(2)}$1`);
  };
  return text.replace(rows[0][0], () => timed(rows[0], () => decimal(rows[0][1]) / 4))
    .replace(rows.at(-1)[0], () => timed(rows.at(-1), reads => 2.45 * reads / 1e6));
});
// Gives the 48 chains the pass time of the 32 chains plus 10 %.
// All the chains together make 6 million reads per pass, and the time of a read follows from the pass time.
const slowerMostChains = named('48 chains: the pass time of 32 chains + 10 %', text => {
  const passed = (decimal(text.match(/32 chains +([\d.,]+) ms/)[1]) * 1.1).toFixed(3);
  return text.replace(/(48 chains +)[\d.,]+( ms +)[\d.,]+/,
    (match, before, between) => `${before}${passed}${between}${(passed / 6).toFixed(2)}`);
});

// Matches the two lines of a variant of BranchProbe up to and including one number of the second line.
// The second argument is a pattern of the second line before that number, and the group ends where the number starts.
const twoRuns = (variant, column) => new RegExp(
  `(${variant} +\\d+ iterations +\\d+ cycles +\\d+ branch misses\\n +${variant} +${column})\\d+`);

// The record where the passes of the steps 1 and 8 over 4000 longs are 15 % faster, so the ratio of their vote stays
const fasterInCache = text => {
  const rows = JSON.parse(text);
  for (const row of rows.filter(each => /[.]stride(1|8)$/.test(each.benchmark) && each.params.size === '4000')) {
    scale(row.primaryMetric, row.primaryMetric.score * 0.85);
  }
  return JSON.stringify(rows, null, 4);
};

// Reads the time per call from a record of results/jmh: the row of the benchmark with the given parameters
const score = (file, benchmark, params) => JSON.parse(readFileSync(join(root, `results/jmh/${file}.json`), 'utf8'))
  .find(row => row.benchmark.endsWith(`.${benchmark}`)
    && Object.entries(params).every(([name, value]) => row.params[name] === value)).primaryMetric.score;

// Sets the time of stride1 for the size to its time without the flag multiplied by the factor
const strideAgainstMain = (size, factor) =>
  retimed('stride1', { size }, named(`${factor} of the time without the flag`,
    () => score('StrideBench', 'stride1', { size }) * factor));

// Both stride1 cases expect the generator to report a ratio of 1.3
const apart = 'чисел отличается от времени без флага меньше чем в 1,25 раза». Значения: отношение 1,300';

// The ratios that the votes about the steps and about the static final field ask about
const stride = Math.round(score('StrideBench', 'stride1', { size: '4000' })
  / score('StrideBench', 'stride8', { size: '4000' }));
const weightless = { weight: '0', size: '10000000' };
const millions = Math.round(score('TogglesBench', 'beanField', weightless)
  / score('TogglesBench', 'staticFinal', weightless) / 1e6);

// A change is a pair of a text or a pattern and its replacement or a function of the whole text.
// A case may start from a fixed copy of the file and pass arguments to the generator.
// The generator must report the expected text. It must pass when the expected text is null.
const cases = [
  { file: 'results/node/constant.txt', changes: [after(/(литерал 0 в коде +)[\d.]+/, '99.00')],
    expected: 'с нулём в коде проход быстрее, чем с параметром' },
  { file: 'results/live/toggle.txt', changes: [after(/(t= +3[.,]5 с +weight=0 +)[\d,.\u00a0\u202f]+/, '60,000.0'),
    after(/(t= +9[.,]5 с +weight=0 +)[\d,.\u00a0\u202f]+/, '9.7')],
    expected: 'есть медленное окно после второго переключения на вес 0' },
  { file: 'results/extra/cache-probe.txt',
    changes: [rowTimes('64 KB, 1 sum, xor inside the sum', '64 KB, 8 sums')],
    expected: 'в записи пробы с xor внутри суммы', args: ['16'] },
  { file: 'results/extra/cache-probe.txt',
    changes: [rowTimes('then a read at \\+64 B', 'then a read at \\+32 B')],
    expected: 'медленнее цепочки со вторым чтением через 32 байта в 1,2 раза' },
  { file: 'results/extra/stride-probe.txt', changes: [slowerSecondHalf],
    expected: 'времена чтения a[i + 8] и чтения a[i] различаются меньше чем в 1,1 раза' },
  { file: 'results/extra/BranchNoSuperWord.json', changes: [sortedAt(0.97)],
    expected: 'без векторизации сортировка не ускоряет' },
  { file: 'results/extra/l1d-misses.txt', changes: null,
    expected: 'Нет результатов в results/extra/l1d-misses.txt' },
  { file: branches, changes: null, expected: 'Нет результатов в results/extra/branch-misses.txt', args: ['08'],
    intact: 'slides/charts/08-branch-predictor.svg' },
  { file: branches, changes: [after(twoRuns('branch-random', '\\d+ iterations +\\d+ cycles +'), '1')],
    expected: 'от 0,40 до 0,55 на элемент' },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/(delete +в режиме словаря )500/, '$10']],
    expected: 'в режиме словаря все 500 объектов после delete и только они', args: ['24'] },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/(delete [^\n]*из них без y )500/, '$10']],
    expected: 'в режиме словаря все 500 объектов после delete и только они', args: ['24'] },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/(все поля заданы сразу [^\n]*всего без y )0/, '$11']],
    expected: 'в режиме словаря все 500 объектов после delete и только они', args: ['24'] },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/(delete [^\n]*всего без y )500/, '$1600']],
    expected: 'в режиме словаря все 500 объектов после delete и только они', args: ['24'] },
  { file: 'results/extra/howto-jol.txt', changes: [after(/(Instance size: )\d+/, '32')],
    expected: '«32 байта» (нужно' },
  { file: 'results/extra/asm-stride1.s', fixture: 'tests/fixtures/asm-stride1.s',
    changes: [['ldr w29, [x1, #0x10]', 'ldr w29, [x2, #0x10]']],
    expected: 'в x1». Значения: x2#0x10' },
  { file: 'results/extra/asm-sum-xor-outside.s', fixture: 'tests/fixtures/asm-sum-xor-outside.s',
    changes: [['ldr x2, [x15, #0x78]', 'ldr x2, [x1, #0x78]']],
    expected: 'маска в циклах с xor прочитана из поля класса CacheProbe' },
  { file: 'results/extra/asm-stride1.s', fixture: 'tests/fixtures/asm-stride1.s',
    changes: [['ldr w29, [x1, #0x10]', 'ldr w29, [x1, #16]']], expected: null },
  { file: 'README.md', changes: [['разные формы объектов»', 'равные формы объектов»']],
    expected: 'Документы называют слайды, которых нет' },
  { file: slides, changes: [otherNumber(/(\| cmov \(по умолчанию\) \| случайные \| меньше 0,001 \| )(\d,\d)/)],
    expected: 'на слайде «Цикл с переходом и цикл с cmov в тактах» не хватает чисел' },
  { file: slides, changes: [['- **B** Примерно в 4 раза\n- **C** Примерно в 2 раза',
    '- **B** Примерно в 2 раза\n- **C** Примерно в 4 раза']],
    expected: 'вместо ответа «<div class="answer">Ответ: B</div>» стоит «<div class="answer">Ответ: C</div>»' },
  // When the Java loop is ten times faster on sorted data, the answer of the vote changes for Java, not for Node.js
  { file: 'results/jmh/BranchBench.json', changes: [sortedAt(0.1)],
    expected: 'вместо ответа «<div class="answer">Ответ: Java — A, Node.js — A</div>»'
      + ' стоит «<div class="answer">Ответ: Java — B, Node.js — A</div>»' },
  { file: slides, changes: [['- **C** Станет медленнее', '- **C** Не станет медленнее']],
    expected: 'проверке незнаком вариант «Не станет медленнее»' },
  { file: slides, changes: [['- **C** В 1000 раз', `- **C** В ${millions} миллионов раз`]],
    expected: 'подтверждает сразу варианты C и D' },
  { file: slides, changes: [[
    `- **A** Тоже примерно в ${stride} раз\n- **B** Примерно в 4 раза\n- **C** Примерно в 2 раза`,
    `- **A** Тоже примерно в ${stride} раз\n- **B** Примерно в ${10 * stride} раз\n`
      + `- **C** Примерно в ${20 * stride} раз`]], expected: 'не подтверждает ни одного варианта' },
  { file: slides, changes: [['\n- **B** Примерно в 4 раза\n- **C** Примерно в 2 раза', '']],
    expected: 'меньше двух вариантов ответа' },
  { file: slides, changes: [['<div class="answer">Ответ: C</div>',
    '<div class="answer">Ответ: C</div>\n<div class="answer">Ответ: B</div>']],
    expected: 'каждый слайд результата называет один ответ' },
  { file: 'results/jmh/LocalityBench.json', changes: [[/-Xmn2g/g, '-Xmn1g']],
    expected: 'замеры LocalityBench идут с Serial GC и молодым поколением 2 ГБ', args: ['12'],
    intact: 'slides/charts/12-young-gc.svg' },
  { file: 'results/jmh/BranchBench.json', changes: [[/("jvmArgs" : \[)/g, '$1 "-XX:ConditionalMoveLimit=100",']],
    expected: 'в BranchBench cmov запрещён ровно в замерах sumIfLargeBranchy' },
  { file: 'results/extra/BranchNoSuperWord.json', changes: [[/"-XX:-UseSuperWord"/g, '"-XX:+UseSuperWord"']],
    expected: 'замер без векторизации снят с -XX:-UseSuperWord' },
  { file: 'results/extra/GcDefault.json', changes: [[/"-XX:\+UseG1GC"/g, '"-XX:+UseSerialGC"']],
    expected: 'замер GcDefault идёт с G1' },
  { file: vectorized, changes: [[/(AutoVectorizationOverrideProfitability=)2/g, '$10']],
    expected: 'замер StrideVectorized идёт с AutoVectorizationOverrideProfitability=2' },
  // The generator compares the versions of the JVM across the records of both directories and names the odd record
  { file: 'results/jmh/TrustBench.json', changes: [[/("vmVersion" : ")[^"]+/g, '$10.0.1']],
    expected: '0.0.1: jmh/TrustBench.json' },
  { file: vectorized, changes: [[/("vmVersion" : ")[^"]+/g, '$10.0.1']],
    expected: '0.0.1: extra/StrideVectorized.json' },
  // The generator reports the JVM version mismatch even when the flag value is wrong
  { file: vectorized,
    changes: [[/(AutoVectorizationOverrideProfitability=)2/g, '$10'], [/("vmVersion" : ")[^"]+/g, '$10.0.1']],
    expected: '0.0.1: extra/StrideVectorized.json' },
  // The time with the flag is beyond the tolerance in both directions: 1.3 times less and 1.3 times more
  { file: vectorized, changes: [strideAgainstMain('4000', 1 / 1.3)], expected: `на массиве из 4000 ${apart}` },
  { file: vectorized, changes: [strideAgainstMain('100000000', 1.3)], expected: `на массиве из 100000000 ${apart}` },
  // Each case multiplies or divides a recorded loop time of VectorSumBench by 1.4,
  // so the ratio of two loop times leaves the allowed range.
  // The first two cases slow down the plain sum and then the vector sum.
  { file: sums, changes: [retimed('oneSum', { size: '4000' }, slower)],
    expected: 'на 4000 числах времена одной векторной и одной обычной суммы различаются меньше чем в 1,15 раза' },
  { file: sums, changes: [retimed('oneVectorSum', { size: '4000' }, slower)],
    expected: 'на 4000 числах времена одной векторной и одной обычной суммы различаются меньше чем в 1,15 раза' },
  // A slower pass with more sums gains too little from the added sums and a faster one gains too much
  { file: sums, changes: [retimed('twoSums', { size: '4000' }, slower)],
    expected: 'вторая независимая сумма ускоряет обычный проход 4000 чисел в 1,8–2,2 раза' },
  { file: sums, changes: [retimed('twoSums', { size: '4000' }, faster)],
    expected: 'вторая независимая сумма ускоряет обычный проход 4000 чисел в 1,8–2,2 раза' },
  { file: sums, changes: [retimed('twoVectorSums', { size: '4000' }, slower)],
    expected: 'вторая независимая сумма ускоряет векторный проход 4000 чисел в 1,8–2,2 раза' },
  { file: sums, changes: [retimed('twoVectorSums', { size: '4000' }, faster)],
    expected: 'вторая независимая сумма ускоряет векторный проход 4000 чисел в 1,8–2,2 раза' },
  { file: sums, changes: [retimed('fourVectorSums', { size: '4000' }, slower)],
    expected: 'четыре векторные суммы проходят 4000 чисел в 1,7–2,2 раза быстрее двух' },
  { file: sums, changes: [retimed('fourVectorSums', { size: '4000' }, faster)],
    expected: 'четыре векторные суммы проходят 4000 чисел в 1,7–2,2 раза быстрее двух' },
  // The pass with one vector sum over 100 million longs is 3 % slower and 3 % faster than in its record
  { file: sums, changes: [retimed('oneVectorSum', { size: '100000000' }, slightlySlower)],
    expected: 'на 100 млн чисел времена одной векторной и одной обычной суммы различаются меньше чем на 1 %' },
  { file: sums, changes: [retimed('oneVectorSum', { size: '100000000' }, slightlyFaster)],
    expected: 'на 100 млн чисел времена одной векторной и одной обычной суммы различаются меньше чем на 1 %' },
  { file: slides, changes: [otherNumber(/(На 100 млн чисел: одна сумма )(\d+,\d)/)],
    expected: 'на слайде «Почему векторная сумма не вдвое быстрее» не хватает чисел' },
  { file: 'results/extra/native-baked.txt', changes: [[/(size=\s*100\D?000\s+static final:\s+)\S+/, '$1NaN']],
    expected: 'не время «NaN»' },
  { file: 'results/live/toggle.txt', changes: [[/(t= +3[.,]5 с +weight=0 +)\S+/, '$1NaN']],
    expected: 'не время «NaN»' },
  { file: 'results/extra/native-baked.txt',
    changes: [after(/(size= +100\D?000 +static final: +)[\d,.\u00a0\u202f]+/, '500.0')],
    expected: 'на всех трёх размерах', args: ['06'] },
  { file: 'results/extra/steady.txt',
    changes: [after(/(size= +100\D?000 +static final: +)[\d,.\u00a0\u202f]+/, '50.0')],
    expected: steadyOnHotSpot, args: ['06'] },
  { file: 'results/extra/steady.txt', changes: [['static final=0,', 'static final=3,']],
    expected: steadyOnHotSpot, args: ['06'] },
  { file: 'results/extra/steady.txt', changes: [['параметр=0', 'параметр=3']],
    expected: steadyOnHotSpot, args: ['06'] },
  { file: 'results/incomplete', changes: [named('unfinished', () => 'unfinished')],
    expected: 'Полный замер не закончен', args: ['08'], intact: 'slides/charts/08-branch-predictor.svg' },
  { file: 'results/extra/howto-node-dictionary.txt',
    changes: [[/(не задано сразу +в режиме словаря )0( из 1000, из них без y )0/, '$1500$2500']],
    expected: 'в режиме словаря все 500 объектов после delete и только они', args: ['24'] },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/(не задано сразу [^\n]*всего без y )500/, '$10']],
    expected: 'в режиме словаря все 500 объектов после delete и только они', args: ['24'] },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/(не задано сразу [^\n]*), всего без y 500/, '$1']],
    expected: 'всего без y N», есть «поле не задано сразу', args: ['24'] },
  // In doubles 0.74 * 1.5 is 1.1099999999999999, so the check 1.11 > 0.74 * 1.5 wrongly passes
  { file: 'results/node/shapes-real.txt',
    changes: [realTimes(
      'time after delete = 1.5 × time with all fields', { whole: '0.74', created: '0.50', deleted: '1.11' })],
    expected: 'после delete время обхода выросло более чем в 1,5 раза', args: ['24'] },
  { file: 'results/node/shapes-real.txt',
    changes: [realTimes(
      'time after delete = 1.5 × time without y from creation', { whole: '0.50', created: '0.74', deleted: '1.11' })],
    expected: 'время обхода после delete превышает 150 % времени обхода массива, где половину объектов создали без y',
    args: ['24'] },
  { file: 'results/node/shapes-real.txt', changes: [createdWithoutAsAfterDelete],
    expected: 'время обхода после delete превышает 150 % времени обхода массива, где половину объектов создали без y',
    args: ['24'] },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/^Node v[\d.]+$/m, 'Node v0.0.1']],
    expected: 'режим словаря проверен той же версией Node.js, что и замеры». Значения: в записи опыта Node v0.0.1,'
      + ` в основном замере ${measuredNode}`,
    args: ['24'] },
  { file: 'results/extra/howto-node-young.txt',
    changes: [[/(умолчанию +в молодом поколении после сортировки )0/, '$110000']],
    expected: 'по умолчанию к сборке объекты уже в старом поколении', args: ['21'] },
  { file: 'results/extra/howto-node-young.txt',
    changes: [[/(semi-space 512 МБ +в молодом поколении после сортировки \d+ из 10000), после сборки \d+ из 10000/,
      '$1']],
    expected: 'после сборки N из 10000», есть «semi-space 512 МБ' },
  { file: 'results/extra/howto-node-young.txt', changes: [[/^semi-space 512 МБ[^\n]*\n/m, '']],
    expected: 'после сборки N из 10000». Перезапишите: make howto' },
  { file: 'results/extra/howto-node-young.txt',
    changes: [[/(semi-space 512 МБ +в молодом поколении после сортировки )\d+/, '$19899']],
    expected: 'с большим молодым не меньше 99 % в молодом', args: ['21'] },
  { file: 'results/extra/howto-node-young.txt', changes: [[/(semi-space 512 МБ [^\n]*после сборки )\d+/, '$19899']],
    expected: 'с большим молодым не меньше 99 % в молодом', args: ['21'] },
  { file: 'results/extra/howto-node-young.txt', changes: [youngAtThreshold], expected: null, args: ['21'] },
  // The slide names the count before the collection, and the record holds the count after it on the same line
  { file: 'results/extra/howto-node-young.txt',
    changes: [otherNumber(/(semi-space 512 МБ +в молодом поколении после сортировки )(\d+)/)],
    expected: 'на слайде «Node.js: тот же обход после сборки мусора» не хватает чисел' },
  { file: 'results/extra/howto-node-young.txt', changes: [[/^Node v[\d.]+$/m, 'Node v0.0.1']],
    expected: 'молодое поколение проверено той же версией Node.js', args: ['21'] },
  { file: 'results/extra/howto-node-ic.txt', changes: [['  arr[i].x: P -> N', '  arr[i].x: P -> P']],
    expected: 'на пятой форме становится мегаморфным', args: ['19'] },
  { file: 'results/node/shapes.txt', changes: [shapesTime({ of: 4, from: 1, times: 0.9 })],
    expected: 'с 4 формами обход дольше, чем с одной', args: ['19'] },
  { file: 'results/node/shapes.txt', changes: [shapesTime({ of: 4, from: 5, times: 0.7 })],
    expected: 'при переходе от 4 форм к 5 время обхода превышает 150 % исходного', args: ['19'] },
  { file: 'results/node/shapes.txt',
    changes: [shapesTimes('raised limit: time[5] = 0.5 × default time[4]',
      [['default', 4, '1.00'], ['raised', 5, '0.50']])],
    expected: 'время на объект при 5 формах и пороге V8 в 5 форм отличается от времени при 4 формах' },
  { file: 'results/node/shapes.txt',
    changes: [shapesTimes('raised limit: time[5] = 1.15 × default time[4]',
      [['default', 4, '1.00'], ['raised', 5, '1.15']])],
    expected: 'время на объект при 5 формах и пороге V8 в 5 форм отличается от времени при 4 формах' },
  // The times of four and of five shapes differ, so the case shows that the jump to six shapes is measured from five
  { file: 'results/node/shapes.txt',
    changes: [shapesTimes('raised limit: time[6] = 1.5 × time[5]',
      [['default', 4, '1.00'], ['raised', 5, '1.10'], ['raised', 6, '1.65']])],
    expected: 'с порогом V8 в 5 форм при переходе от 5 форм к 6 время на объект превышает 150 % исходного' },
  { file: slides, changes: [otherNumber(/(подняли порог V8 до 5 форм — с пятью формами )(\d+,\d+)/)],
    expected: 'на слайде «Node.js: один цикл, разные формы объектов» не хватает чисел' },
  { file: 'results/node/shapes.txt',
    changes: [shapesTimes('raised limit: time[5] + 0.01 ns', [['raised', 5, plusHundredth]])],
    expected: 'на слайде «Node.js: один цикл, разные формы объектов» не хватает чисел' },
  { file: 'results/node/shapes.txt',
    changes: [shapesTimes('raised limit: time[6] + 0.01 ns', [['raised', 6, plusHundredth]])],
    expected: 'на слайде «Node.js: один цикл, разные формы объектов» не хватает чисел' },
  { file: 'results/node/shapes.txt', changes: [[/\nС флагом[\s\S]*$/, '\n']],
    expected: 'нет раздела «С флагом --max-valid-polymorphic-map-count=5»' },
  { file: 'results/node/shapes.txt', changes: [shapesTime({ of: 8, from: 5, times: 1.2 })],
    expected: 'при переходе от 5 форм к 8 время обхода меняется меньше чем на 10 %', args: ['19'] },
  { file: 'results/extra/howto-node-ic.txt', changes: [[/^Node v[\d.]+$/m, 'Node v0.0.1']],
    expected: 'состояния места чтения записаны той же версией Node.js', args: ['19'] },
  { file: 'results/jmh/LocalityBench.json',
    changes: [retimed('sumIfLargeBranchy', { order: 'SORTED_THEN_YOUNG_GC', size: '10000000' }, fiveTimesSlower)],
    expected: 'обход в порядке добавления более чем втрое дольше обхода после сортировки', args: ['11'] },
  // One case changes the measured ratio for 10,000 objects. The other changes the ratio in the speaker notes.
  { file: 'results/jmh/LocalityBench.json', changes: [retimed('sum', { order: 'SORTED', size: '10000' }, slower)],
    expected: notedRatio },
  { file: 'slides/slides.md', changes: [otherNotedRatio], expected: notedRatio },
  { file: 'results/jmh/StrideBench.json', changes: [retimed('stride4', { size: '100000000' }, tenthSlower)],
    expected: 'на 100 млн чисел времена шагов 4 и 8 различаются меньше чем на 5 %' },
  { file: 'results/jmh/StrideBench.json', changes: [retimed('stride16', { size: '100000000' }, belowStepEight)],
    // The record holds microseconds, and the message gives milliseconds
    expected: `время шага 16 не меньше времени шага 8». Значения: ${sixDigits(belowStepEight() / 1e3)}, ` },
  // The checks of the charts 07 and 20 must refuse a gain of 3 % from the sorted data
  { file: 'results/jmh/BranchBench.json', changes: [sortedAt(0.97)],
    expected: 'по умолчанию сортировка не ускоряет цикл больше чем на 2 %', args: ['07'] },
  { file: 'results/jmh/BranchBench.json', changes: [sortedAt(0.97)],
    expected: 'в Java сортировка не ускоряет цикл больше чем на 2 %', args: ['20'] },
  { file: 'results/live/jit.txt', changes: [laterLastReset],
    // The message gives pairs of times since the first reset and since the first switch, so it starts with two zeros
    expected: 'от первой смены различаются меньше чем на полсекунды». Значения: 0, 0, ' },
  // The two logs count the time from different moments, so a common shift of the JIT log is fine
  { file: 'results/live/jit.txt', changes: [allLinesLater], expected: null, args: ['26'] },
  // The three demos of the slow window must switch the weight alike and name one size of the array and one JDK
  { file: 'results/extra/demo-interp-notify11.txt',
    changes: [['>>> feature.weight -> 0', '>>> feature.weight -> 5']],
    expected: 'demo-interp-notify11.txt: первые переключения веса в виде «секунда:вес» — 3:5, 6:3, 9:0,'
      + ' а нужны 3:0, 6:3, 9:0' },
  { file: 'results/extra/demo-interp-notify12.txt', changes: [[/^size=.+?(?=, feature\.weight)/, 'size=200,000']],
    expected: 'на массивах разного размера. live/toggle.txt: 100000, extra/demo-interp-notify11.txt: 100000,'
      + ' extra/demo-interp-notify12.txt: 200000' },
  { file: 'results/extra/demo-interp-notify11.txt', changes: [[/^JDK: .+$/m, 'JDK: 0.0.1']],
    expected: 'extra/demo-interp-notify11.txt: JDK: 0.0.1' },
  { file: 'results/extra/demo-no-osr.txt', changes: [[/^size=/, 'sizes=']],
    expected: 'demo-no-osr.txt: в выводе демо нет размера массива (size=), окон (t=) или переключений веса'
      + ' (>>> feature.weight). Перемерьте: make measure-extra' },
  // Listings, logs and records of results/extra and the pictures that the slides name
  { file: slides,
    changes: [['mov   x0, xzr                  ; s = 0;  // s: x0',
      'mov   x0, x1                   ; s = 0;  // s: x0']],
    expected: 'не повторяет results/extra/asm-score-static.s' },
  { file: slides, changes: [['reason: <mark>wrong map</mark>', 'reason: <mark>wrong type</mark>']],
    expected: 'не повторяет results/extra/howto-node-deopt.txt' },
  { file: slides, changes: [['<mark>&lt;JSFunction getX&gt;</mark>', '<mark><JSFunction getX></mark>']],
    expected: 'содержит знак <: его нужно записать как &lt;' },
  // An empty HTML listing and an armasm block with only a skip mark, a comment and a label
  { file: slides,
    changes: [[/(<!-- listing: \S+ -->\n<pre><code class="language-text">)[\s\S]*?(<\/code><\/pre>)/, '$1$2']],
    expected: 'на слайде нет строк для сверки с файлом' },
  { file: slides,
    changes: [[/(<!-- listing: \S+ -->\n```armasm\n)[\s\S]*?(\n```)/,
      '$1…                         ; THRESHOLD: x8\nдальше:$2']],
    expected: 'на слайде нет строк для сверки с файлом' },
  // The QR code and the address that the slides show
  { file: qr, changes: null, expected: 'Нет slides/qr.svg' },
  { file: qr, changes: [[/<desc>[^<]*<\/desc>/, '']], expected: 'В slides/qr.svg нет описания с адресом' },
  { file: slides, changes: [[/^(Код и слайды: \S+)$/m, '$1/other']],
    expected: 'а на слайдах его нет. Найдено: «Код и слайды: ' },
  // The line with the address in a comment and in a fenced code block: the generator looks outside both
  { file: slides, changes: [[/^(Код и слайды: \S+)$/m, '<!--\n$1\n-->']],
    expected: 'На слайдах нет строки «Код и слайды: ' },
  { file: slides, changes: [[/^(Код и слайды: \S+)$/m, '```\n$1\n```']],
    expected: 'На слайдах нет строки «Код и слайды: ' },
  { file: 'results/extra/asm-trust-double.s', changes: [[/(fmul\s+d\d+, d\d+, )d\d+/g, '$1d31']],
    expected: 'в staticFinalDouble умножение на константу 0.0 осталось в цикле' },
  { file: 'results/extra/v8-branch-log.txt', changes: null, expected: 'сначала нужен замер, make node-branch-asm' },
  // Three changes to the zeroAndStore listing: a multiplication in the loop, a word load in the loop
  // and no conditional jumps
  { file: storeListing, changes: [[/adds (w\d+), (w\d+), #0x1 \(1\)/g, 'mul $1, $2, $2']], expected: noWorkWithStore },
  { file: storeListing, changes: [[/ldurb w(\d+), \[x\d+, #-?\d+\]/g, 'ldr w$1, [x5, x6]']],
    expected: noWorkWithStore },
  { file: storeListing, changes: [[/\b(?:cbz|cbnz|tbz|tbnz|b\.\w+) .*$/gm, 'nop']], expected: noWorkWithStore },
  { file: 'results/node/constant.txt', changes: [after(/(литерал 0 и запись в массив +)[\d.]+/, '9.00')],
    expected: 'цикл с литералом 0 и записью в другой массив быстрее цикла без записи' },
  // For literalZero a case changes the operand of BitwiseAndSmi
  // or replaces the result of mix in the frame state with a product.
  // For zeroAndStore a case replaces Inc or adds the result of mix to the frame state.
  { file: frameStates, changes: [['BitwiseAndSmi [0]', 'BitwiseAndSmi [1]']], expected: keepsMixed },
  { file: frameStates, changes: [[/BitwiseXor от Mul и ShiftRightLogical/g, 'Mul от Parameter и Constant']],
    expected: keepsMixed },
  { file: frameStates, changes: [[/: Inc\b/, ': Star0']], expected: keepsNoProduct },
  { file: frameStates, changes: [mixedInLastState], expected: keepsNoProduct },
  { file: 'results/extra/asm-v8-with-branch.s', changes: [[/b\.lt/g, 'b.ge']],
    expected: 'в цикле Node.js с if за сравнением элемента стоит переход через сложение' },
  { file: 'results/extra/asm-v8-without-branch.s', changes: [[/cset/g, 'csinc']],
    expected: 'в цикле Node.js с маской за сравнением элемента стоит cset вместо перехода' },
  { file: 'results/extra/v8-branch-log.txt', changes: [after(/(отсортированный, с if +)[\d.]+/, '2.90')],
    expected: 'сортировка ускорила больше чем вдвое только цикл с переходом' },
  { file: 'results/extra/v8-branch-log.txt', changes: [[/^Node v[\d.]+$/m, 'Node v0.0.1']],
    expected: 'журнал циклов с if и с маской снят той же версией Node' },
  { file: 'results/extra/gc-layout.txt', changes: [['3-bit shift', '4-bit shift']],
    expected: 'сдвиг сжатых ссылок' },
  { file: 'results/extra/v8-node-version.txt', changes: [[/^v[\d.]+$/m, 'v0.0.1']],
    expected: 'листинги и журнал V8 сняты на той же версии Node' },
  { file: slides, changes: [['"charts/05-live-toggle.svg"', '"charts/none.svg"']],
    expected: 'ссылается на несуществующий файл' },
  { file: slides, changes: [['src="charts/09-list-sum-times.2.svg"', 'src="charts/09-list-sum-times.7.svg"']],
    expected: 'ссылается на несуществующий файл' },
  // A picture on two slides: the generator names every slide that embeds it
  { file: slides, changes: [[/charts\/14-stride-100m\.svg/g, 'charts/none.svg']],
    expected: '«Шаг 1 и шаг 8 на 100 млн чисел» ссылается на несуществующий файл' },
  { file: slides, changes: [[/charts\/14-stride-100m\.svg/g, 'charts/none.svg']],
    expected: '«Загадка: те же линии, разное время» ссылается на несуществующий файл' },
  { file: 'results/extra/cache-sizes.txt', changes: [[/(perflevel0\.l1dcachesize: )\d+/, '$116384']],
    expected: 'массив из 4000 чисел помещается в L1' },
  { file: overlap, changes: [['Array of 4000 longs', 'Array of 8000 longs']],
    expected: 'проба проходов снята на массиве из 4000 чисел' },
  { file: overlap, changes: [[/^ +step 4 .*\n/m, '']],
    expected: 'extra/overlap-probe.txt не найдены данные для шагов: 4' },
  { file: overlap, changes: [tenTimesIndependent], expected: nineAndEight },
  { file: overlap, changes: [nineTimesChained], expected: nineAndEight },
  { file: overlap, changes: [slowerPasses],
    expected: 'при шаге 1 время независимого прохода в пробе отличается от времени StrideBench.stride1 меньше чем на'
      + ' 10 %' },
  { file: overlap, changes: [longerIndependent], expected: 'независимый проход короче сцепленного на каждом шаге' },
  { file: slides, changes: [otherNumber(/(\| независимые проходы \| )(\d+,\d)/)],
    expected: 'на слайде «Почему шаг 8 быстрее в 9 раз, а не в 8» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(Независимый проход короче сцепленного на )(\d+)/)],
    expected: 'на слайде «Почему шаг 8 быстрее в 9 раз, а не в 8» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(\*\*×)(\d+(?:,\d)?)(?= медленнее\*\*\n\nпереставили ссылки)/)],
    expected: 'на слайде «Три акта в числах» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(\*\*×)(\d+(?:,\d)?)(?= быстрее\*\*\n\nпереход стал предсказуемым)/)],
    expected: 'на слайде «Три акта в числах» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(\| `s = \(s \+ a\[i\]\) \^ m` \| )(\d+,\d+)/)],
    expected: 'на слайде «Что изменится, если переставить сложение и XOR?» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(\| 3 \| \d+(?:,\d+)? мс \| )(\d+(?:,\d+)?)/)],
    expected: 'на слайде «Контроль: тот же код с весом 3» не хватает чисел' },
  { file: 'results/jmh/TogglesBench.json',
    changes: [retimed('staticFinal', { weight: '3', size: '10000000' }, fiftyNanoseconds)],
    expected: 'с весом 3 вызов со static final на 10 млн элементов дольше 1 мс». Значения: 0,00005' },
  { file: slides, changes: [otherNumber(/(После сборки все )(\d+)/)],
    expected: 'на слайде «Тот же список после молодой сборки мусора» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(<p class="riddle">Добавили )(\d+)/)],
    expected: 'на слайде «Чего мы пока не знаем» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(Проход стал короче на )(\d+)/)],
    expected: 'на слайде «Чего мы пока не знаем» не хватает чисел' },
  // The generator passes when only the way to write a number or the words around it change
  { file: slides, changes: [['Адреса проверили: во всех', 'Проверили адреса во всех']], expected: null },
  { file: slides, changes: [[/(\d) %(\.<br>Почему\?)/, '$1%$2']], expected: null },
  { file: slides, changes: [beforeUnit('no space', '')], expected: null },
  { file: slides, changes: [['Добавили запись `out[0] = 1`', 'Добавили запись `out[5] = 7`']], expected: null },
  { file: slides, changes: [noBreakSpacesInNumbers], expected: null },
  { file: slides, changes: [noSpacesInNumbers], expected: null },
  { file: slides, changes: [[/<mark>(\d+,\d+) нс<\/mark>/, '<mark>**$1** нс</mark>']], expected: null },
  { file: slides, changes: [[/<mark>(\d+,\d+) нс<\/mark>/, '<mark class="time">$1</mark> нс']], expected: null },
  { file: slides, changes: [beforeUnit('thin space', '\u2009')], expected: null },
  { file: slides, changes: [beforeUnit('tab', '\t')], expected: null },
  { file: slides, changes: [[/\*\*×(\d)/, '**× $1']], expected: null },
  { file: slides, changes: [hyphensInRanges], expected: null },
  { file: slides, changes: [[/меньше (\d+,\d+ \|)/, '< $1']], expected: null },
  // The generator refuses a unit on the next line and a number on another slide, in a title, in a style,
  // without its unit or without its sign
  { file: slides, changes: [beforeUnit('line break', '\n')], expected: `не хватает чисел: «${staticZero} нс»` },
  { file: slides, changes: [conclusionOnPreviousSlide],
    expected: 'на слайде «Сколько ждать одно чтение: кэш и память» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(\| независимые проходы \| [^|]+\| [^|]+\| в )(\d+)/)],
    expected: 'на слайде «Почему шаг 8 быстрее в 9 раз, а не в 8» не хватает чисел' },
  { file: slides,
    changes: [['нс при весе 0 —', 'нс без веса —'], ['второй смены на 0 первый', 'второй смены веса первый']],
    expected: 'на слайде «Вес меняем на ходу» не хватает чисел: «0»' },
  { file: slides, changes: [[/(<mark>\d+,\d+) нс(<\/mark>)/, '$1 мс$2']],
    expected: `не хватает чисел: «${staticZero} нс»` },
  { file: slides, changes: [[/\*\*×(\d)/, '**$1']], expected: 'на слайде «Три акта в числах» не хватает чисел: «×' },
  { file: slides, changes: [[/(\d) %(\.<br>Почему\?)/, '$1$2']],
    expected: 'на слайде «Чего мы пока не знаем» не хватает чисел' },
  // The table and the line under it name this number, so the slide must show it twice
  { file: slides, changes: [otherNumber(/(`if`: переход \| случайные \| \d+,\d+ \| )(\d+,\d+)/)],
    expected: '(нужно 2, есть 1)' },
  { file: slides, changes: [[/(## Обход списка до и после сортировки\n)\n(<div class="answer">)/, '$1\nЗамер:\n\n$2']],
    expected: 'стоит не сразу после заголовка и пустой строки' },
  { file: slides, changes: [[/\*\*×(\d)/, '**$1'], [/\*\*×(\d+(?:,\d)? быстрее)/, '**$1']],
    expected: 'на слайде «Три акта в числах» не хватает чисел', once: true },
  { file: slides, changes: [otherNumber(/(## G1 по умолчанию перенёс )(\d+)(?= %)/)],
    expected: 'слайдов с заголовком «G1 по умолчанию перенёс' },
  ...['strong', 'b', 'em', 'i'].map(tag => ({
    file: slides, changes: [[/<mark>(\d+,\d+) нс<\/mark>/, `<mark><${tag}>$1</${tag}> нс</mark>`]], expected: null,
  })),
  { file: slides, changes: [['## Три акта в числах\n', '## Три акта\n']],
    expected: 'слайдов с заголовком «Три акта в числах»: 0, нужен один', once: true },
  { file: slides, changes: [['## Что унести с собой\n', '## Три акта в числах\n']],
    expected: 'слайдов с заголовком «Три акта в числах»: 2, нужен один' },
  // The step 16 stands in the description of the pass and in the name of the section that the slide links to
  { file: slides, changes: [onSlide('Чего мы пока не знаем', /(шаг(?:ом)? )16(?!\d)/g, '$117', 2)],
    expected: 'на слайде «Чего мы пока не знаем» не хватает чисел' },
  { file: 'results/extra/cache-probe.txt', changes: [halfwayGain], expected: `«${shorterBy} %» (нужно` },
  { file: slides, changes: [otherNumber(/(Адреса проверили: во всех (?:\d+ )*)(\d+)/)],
    expected: 'на слайде «Тот же список после молодой сборки мусора» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(С большим молодым поколением — )(\d+)/)],
    expected: 'на слайде «Node.js: тот же обход после сборки мусора» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(Шкала логарифмическая\.<br>)(\d+(?:,\d+)?)/)],
    expected: 'на слайде «Вес меняем на ходу» не хватает чисел' },
  { file: 'results/live/toggle.txt', changes: [fastWindowsMoved],
    expected: 'на слайде «Вес меняем на ходу» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(в кэше L1, шаг 8 был быстрее в )(\d+)/)],
    expected: 'на слайде «Какие линии кэша читает шаг 8» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(обход с чтением `x` стал в )(\d+)/)],
    expected: 'на слайде «Node.js: delete у половины объектов» не хватает чисел' },
  { file: 'results/node/shapes-real.txt', changes: [halfwaySlowdown], expected: `«${roundedUp} раз» (нужно` },
  { file: slides, changes: [otherNumber(/(общую таблицу, обход в )(\d+(?:,\d)?)/)],
    expected: 'на слайде «Node.js: один цикл, разные формы объектов» не хватает чисел' },
  { file: 'results/node/constant.txt', changes: [storeTimeLowered],
    expected: 'на слайде «Node.js: зачем V8 считает mix» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(проход ускорился с )(\d+,\d+)/)],
    expected: 'на слайде «Node.js: зачем V8 считает mix» не хватает чисел' },
  { file: 'results/extra/cache-sizes.txt', changes: [[/(perflevel1\.l1dcachesize: )\d+/, '$116384']],
    expected: 'массив из 4000 чисел помещается в L1' },
  { file: 'results/extra/cache-sizes.txt', changes: [[/(perflevel1\.l2cachesize: )\d+/, '$1131072']],
    expected: 'список на 10 тыс. объектов меньше кэша L2' },
  { file: 'results/extra/native.txt', changes: [['static final=0,', 'static final=3,']],
    expected: 'вес обоих образов Native Image равен 0' },
  { file: 'results/extra/native.txt',
    changes: [after(/(size= +10\D?000\D?000 +static final: +)[\d,.\u00a0\u202f]+/, '50.0')],
    expected: 'цикл со static final остаётся, вызов дольше 1 мс». Значения: 0,00005', args: ['06'] },
  { file: 'results/extra/native-baked.txt',
    changes: [after(/(size= +10\D?000\D?000 .+параметр: +)[\d,.\u00a0\u202f]+/, '50.0')],
    expected: 'цикл с параметром остаётся, вызов дольше 1 мс». Значения: 0,00005', args: ['06'] },
  { file: 'results/node/locality.txt', changes: [['10 млн объектов', '1 млн объектов']],
    expected: '09: замер не подтверждает «в опыте Node.js 10 млн объектов»', args: ['09'],
    intact: 'slides/charts/09-list-sum-times.svg' },
  { file: 'results/node/locality.txt', changes: [['10 млн объектов', '1 млн объектов']],
    expected: '21: замер не подтверждает «в опыте Node.js 10 млн объектов»', args: ['21'],
    intact: 'slides/charts/21-node-gc.svg' },
  { file: 'results/node/locality.txt', changes: [nodeSortedAt(1.9)],
    expected: 'в Node после сортировки время обхода выросло более чем вдвое', args: ['09'],
    intact: 'slides/charts/09-list-sum-times.svg' },
  { file: 'results/jmh/StrideBench.json', changes: [fasterInCache],
    expected: 'превышает время в L1 меньше чем на 10 %' },
  { file: 'results/extra/cache-sizes.txt', changes: [[/(perflevel0\.l2cachesize: )\d+/, '$11099511627776']],
    expected: 'в пробе есть массивы не больше L1, не больше L2 и больше L2' },
  { file: 'results/extra/cache-probe.txt', changes: [rowTimes('128 KB', '512 KB')],
    expected: 'в массивах не больше L1 чтение быстрее, чем в любом массиве больше L1' },
  { file: 'results/extra/cache-probe.txt', changes: [rowTimes('16 MB', '32 MB')],
    expected: 'в массивах не больше L2 чтение быстрее, чем в любом массиве больше L2' },
  { file: 'results/extra/cache-probe.txt', changes: [widerCachedReads], expected: null },
  { file: 'results/extra/cache-probe.txt', changes: [slowerMostChains],
    expected: 'лучшие времена 32 и 48 цепочек различаются меньше чем на 2 %' },
  { file: 'results/extra/cache-probe.txt', changes: [slowerMemory],
    expected: 'на слайде «Сколько ждать одно чтение: кэш и память» не хватает чисел' },
  { file: 'results/extra/gc-layout.txt',
    changes: [after(/(after the forced young collection +collections +\d+ +moved +\d+ [^\n]*pass +)([\d.,]+)/,
      ms => (decimal(ms) - 5).toFixed(2))],
    expected: 'на слайде «Тот же список после молодой сборки мусора» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(\*\*Загадка\.\*\* Линии те же, а шаг 1 в )(\d+(?:,\d+)?)/)],
    expected: 'на слайде «Загадка: те же линии, разное время» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(а идёт лишь в )(\d+(?:,\d+)?)/)],
    expected: 'на слайде «Какие линии кэша читает шаг 8» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(время на линию одинаковое, около )(\d+)/)],
    expected: 'на слайде «Время на 128 байт массива при разных шагах» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(\*\*одна сумма: )(\d+)/)],
    expected: 'на слайде «Четыре суммы в машинном коде» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(\*\*четыре суммы: )(\d+)/)],
    expected: 'на слайде «Четыре суммы в машинном коде» не хватает чисел' },
  // The generator must reject a 50 ns record when the chart says that the method still passes over the array
  { file: 'results/jmh/FlagsBench.json', changes: [retimed('numericField', { size: '1000000' }, fiftyNanoseconds)],
    expected: 'long-поле с весом 0: проход по массиву идёт' },
  { file: 'results/jmh/TrustBench.json', changes: [retimed('staticFinalDouble', { size: '1000000' }, fiftyNanoseconds)],
    expected: 'static final double: проход по массиву идёт' },
  { file: 'results/extra/asm-flags-plain.s',
    changes: [[/(ldrb (w\d+), \[x1, #0x[0-9a-f]+\][^\n]*\n\+0x[0-9a-f]+: )cbnz( \2,)/, '$1cbz$3']],
    expected: 'в plainField флаг загружен один раз, и сразу за загрузкой стоит cbnz по нему' },
  // Replaces UncommonTrapBlob at the call on the path of the cbnz jump and leaves this name at another call,
  // so a search for the name in the whole method would wrongly accept the listing
  { file: 'results/extra/asm-flags-plain.s',
    changes: [[/(cbnz w\d+, #\+(0x[0-9a-f]+)\n[^]*?\n\+\2: [^]*?\{runtime_call )UncommonTrapBlob/, '$1OtherBlob']],
    expected: 'в plainField переход для включённого флага ведёт за ret, в вызов UncommonTrapBlob' },
  { file: 'results/extra/asm-flags-plain.s',
    changes: [[/(cbnz w\d+, #\+0x[0-9a-f]+\n\+0x[0-9a-f]+: )[^\n]+/, '$1mul x0, x0, x0']],
    expected: 'в plainField с выключенным флагом нет умножений и нет переходов назад до ret' },
  { file: 'results/extra/asm-stride1-vectorized.s', fixture: 'tests/fixtures/asm-stride1-vectorized.s',
    changes: [['add w13, w13, #0x20', 'add w13, w13, #0x40']],
    expected: 'с AutoVectorizationOverrideProfitability=2 цикл шага 1 складывает векторы из двух long' },
  // Each case changes the register that one vector addition writes and reads
  { file: 'results/extra/asm-stride1-vectorized.s', fixture: 'tests/fixtures/asm-stride1-vectorized.s',
    changes: [['+0xdc: add v16.2d, v17.2d, v16.2d', '+0xdc: add v19.2d, v17.2d, v19.2d']],
    expected: 'с AutoVectorizationOverrideProfitability=2 цикл шага 1 прибавляет все векторы к одному регистру' },
  { ...sumListing, changes: [['+0xc4: add v16.2d, v18.2d, v16.2d', '+0xc4: add v19.2d, v18.2d, v19.2d']],
    expected: 'цикл с одной векторной суммой прибавляет все векторы к одному регистру' },
  // One vector addition writes the register of the sum but does not read it, and the message shows that addition
  { ...sumListing, changes: [['+0xc4: add v16.2d, v18.2d, v16.2d', '+0xc4: add v16.2d, v18.2d, v17.2d']],
    expected: 'все векторы к одному регистру». Значения: v16.2d, add v16.2d, v18.2d, v17.2d' },
  { ...sumListing, changes: [['add w13, w13, #0x20', 'add w13, w13, #0x40']],
    expected: 'цикл с одной векторной суммой складывает векторы из двух long' },
  // The loop with one vector sum loses an addition, and its counter moves by two elements less
  { ...sumListing,
    changes: [['+0x130: add v16.2d, v18.2d, v16.2d\n', ''], ['add w13, w13, #0x20', 'add w13, w13, #0x1e']],
    expected: 'циклы одной векторной суммы и шага 1 с флагом делают поровну векторных сложений за итерацию' },
  { file: 'results/extra/asm-stride1.s', fixture: 'tests/fixtures/asm-stride1.s',
    changes: [['movk x8, #1, lsl #32', 'add v16.2d, v16.2d, v17.2d']],
    expected: 'без этого флага в листинге шага 1 векторных сложений нет' },
  { file: 'results/extra/howto-node-deopt.txt',
    changes: [[/(reason: )[^)]+(\): begin\. deoptimizing <JSFunction score>)/, '$1wrong map$2']],
    expected: 'V8 один раз выбросил код TurboFan функции score' },
  { file: 'results/extra/howto-node-deopt.txt', changes: [[/(.*deoptimizing <JSFunction getX>.*\n)/, '$1$1']],
    expected: 'V8 один раз выбросил код TurboFan функции getX' },
];

const copy = mkdtempSync(join(tmpdir(), 'generator-test.'));

const run = args => {
  // A normal run takes seconds, and the limit stops one that takes far longer
  const result = spawnSync('node', ['charts/build.mjs', ...args], { cwd: copy, encoding: 'utf8', timeout: 120_000 });
  const errors = result.error ? `The generator: ${result.error.message}` : result.stderr;
  return { status: result.status, errors };
};

const written = change => (typeof change === 'function' ? change.name : `${change[0]} → ${change[1]}`);

let failed = 0;
try {
  const skipped = new Set(['.git', '.gradle', 'build', 'bin']);
  cpSync(root, copy, { recursive: true, filter: path => !skipped.has(basename(path)) });
  const clean = run([]);
  if (clean.status !== 0) throw new Error(`The copy fails before any change: ${clean.errors.slice(0, 500)}`);

  for (const { file, fixture, changes, expected, once, args = [], intact } of cases) {
    const path = join(copy, file);
    // A case may create a file, which its cleanup removes
    const original = existsSync(path) ? readFileSync(path, 'utf8') : null;
    let changed = fixture ? readFileSync(join(copy, fixture), 'utf8') : original ?? '';
    // A case whose text is gone checks nothing, so it fails
    let stale = null;
    for (const change of changes ?? []) {
      const next = typeof change === 'function' ? change(changed) : changed.replace(...change);
      if (next === changed) stale = change;
      changed = next;
    }
    if (stale) {
      failed++;
      console.log(`STALE ${file}: ${written(stale)}`);
      continue;
    }
    if (changes === null) rmSync(path);
    else writeFileSync(path, changed);
    // A file that the run must not write holds a text of the test, so even the same chart written anew is seen
    const drawn = intact && readFileSync(join(copy, intact), 'utf8');
    if (intact) writeFileSync(join(copy, intact), 'kept by the test');
    const output = run(args);
    if (original === null) rmSync(path);
    else writeFileSync(path, original);
    const untouched = !intact || readFileSync(join(copy, intact), 'utf8') === 'kept by the test';
    if (intact) writeFileSync(join(copy, intact), drawn);
    // The generator ends with the code 1 when it refuses
    const code = expected === null ? 0 : 1;
    const reports = expected === null ? 0 : output.errors.split(expected).length - 1;
    const problems = [
      ...untouched ? [] : [`the file ${intact} is written`],
      ...output.status === code ? [] : [`the exit code ${output.status}, expected ${code}`],
      ...expected === null || output.errors.includes(expected) ? [] : [`no «${expected}»`],
      // The check with includes() above reports a missing message
      ...!once || reports < 2 ? [] : [`«${expected}» is reported ${reports} times, expected once`],
    ];
    const reported = problems.length === 0;
    failed += reported ? 0 : 1;
    // The text that a case writes tells apart the cases with one expected message
    const wrote = changes?.map(written).join(', ').replace(/\s+/g, ' ');
    console.log(`${reported ? 'OK   ' : 'FAIL '} ${file}: ${expected ?? 'the generator passes'}`
      + ` [${wrote ?? 'removed'}]`);
    if (!reported) console.log(`  ${problems.join('. ')}\n${output.errors.slice(0, 600)}`);
  }
} finally {
  rmSync(copy, { recursive: true, force: true });
}
console.log(`Случаев ${cases.length}, не прошло ${failed}`);
process.exitCode = failed ? 1 : 0;
