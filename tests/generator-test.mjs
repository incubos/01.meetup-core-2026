// Runs the generator of the charts on changed inputs.
// The generator must refuse records, listings and texts that do not confirm a conclusion of the talk.
// A case without an expected message changes a record or the slides so that every check still holds,
// and the generator must succeed.
// Every case changes one input file of a copy of the repository.
// A case with a chart that must stay also writes a marker into the chart, so a chart drawn anew is seen.
// Most changes find their places by the structure of the files and survive a new measurement. A change of a listing
// may name its exact addresses and registers: when a new listing no longer has that text, the case fails as STALE.
// Usage: node tests/generator-test.mjs [text]...
// Each argument selects the cases whose description contains it: the report line of the case without its leading OK
// or FAIL. Without arguments the test runs all the cases.
// The exit code is 1 when a case fails or when an argument selects no case.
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
const cmovFixture = 'tests/fixtures/asm-sum-cmov.s';
const ifListing = { file: 'results/extra/asm-sum-if.s', fixture: 'tests/fixtures/asm-sum-if.s' };
const mixedListing = { file: 'results/extra/asm-sum-mixed.s', fixture: 'tests/fixtures/asm-sum-mixed.s' };
const cmovClaim = data => `по умолчанию на ${data} данных в каждом внутреннем цикле C2 на каждый элемент приходятся`
  + ' add и csel';
const ifClaim = 'при запрете cmov в каждом цикле по массиву сложений элементов столько, на сколько элементов цикл'
  + ' сдвигает счётчик';
const mixedClaim = 'в листинге цикла с тяжёлым телом if каждое умножение выполняется, только если переход';
const maskClaim = 'в основном цикле literalZero нет and и накопления xor, а в основном цикле fromParam после каждого'
  + ' чтения элемента and накладывает маску';
const trustClaim = 'в staticFinalDouble умножение на константу 0.0 осталось в цикле';
const plainClaim = 'в листингах oneSum и twoSums VectorSumBench векторных сложений нет';
const vectorReads = 'цикл с одной векторной суммой прибавляет векторы своих чтений';
const csetClaim = 'в цикле Node.js с маской каждый элемент сравнивается с 128 после чтения, до чтения следующего, за'
  + ' сравнением стоят cset, neg и and';
const branchClaim = 'в цикле Node.js с if каждый элемент сравнивается с 128 после первого чтения, до чтения'
  + ' следующего, и за сравнением стоит переход';
const emptyClaim = 'в пустом цикле после каждого увеличения 32-битного счётчика стоит переход по переполнению';
const literalClaim = 'в основном цикле literalZero 32-битный счётчик увеличивается один раз на каждое чтение элемента';
const originClaim = 'в основном цикле fromParam каждое чтение элемента берёт адрес из двух полей одного объекта'
  + ' и индекса';
const literalOrigin = originClaim.replace('fromParam', 'literalZero');
const probeRows = 'в каждой строке записей проб время на чтение или блок сходится с общим временем';
const undrawn = 'ссылается на график, который этот запуск не построил';
const overlap = 'results/extra/overlap-probe.txt';
const storeListing = 'results/extra/asm-v8-zero-and-store.s';
const emptyListing = 'results/extra/asm-v8-empty-loop.s';
const constListing = 'results/extra/asm-v8-from-const.s';
const shapeListing = shapes => `results/extra/asm-v8-shapes-${shapes}.s`;
const trace = 'results/extra/demo-trace.txt';
const frameStates = 'results/extra/v8-frame-states.txt';
const qr = 'slides/qr.svg';
const toplevel = 'results/extra/v8-toplevel.txt';
const young = 'results/extra/howto-node-young.txt';
const slideText = readFileSync(join(root, slides), 'utf8');
// The text that the project shows on the slide with a title. It is empty when no slide has the title.
const shownOn = title => {
  const { parts, at } = slidesOf(slideText, title);
  return at < 0 ? '' : withoutComments(parts[at]);
};
// The rounding case picks a whole number that the slide about delete does not show:
// otherwise the generator would have nothing to report
const deleteSlide = shownOn('Node.js: поле нужно не всем объектам');
const roundedUp = /(?<![\d,])7\s*раз/.test(deleteSlide) ? 8 : 7;

// Gives a change a description, which the report of a case shows
const named = (name, change) => Object.defineProperty(change, 'name', { value: name });

// Gives the change that keeps the first group of the match and replaces the rest of the match with the value.
// A new record may hold this value already: then holds tells the test that the pattern is there.
const after = (pattern, value) => Object.assign(named(
  `${pattern} → ${typeof value === 'function' ? 'a computed value' : value}`,
  text => text.replace(
    pattern,
    (match, before, ...groups) => before + (typeof value === 'function' ? value(...groups) : value)),
), { holds: text => text.replace(pattern, '') !== text });

// Sets the median of every changed series to its new best time:
// with the old median the spread check of the generator could refuse the series before the check that the case tests.
// Returns the original text when a changed line has no median, so the test reports a stale case.
const steady = change => Object.assign(named(change.name, text => {
  const before = text.split('\n');
  const rows = change(text).split('\n');
  const median = /([\d.]+)( \S+ +медиана )[\d.]+$/;
  if (rows.some((row, at) => row !== before[at] && !median.test(row))) return text;
  return rows.map((row, at) => (row === before[at] ? row : row.replace(median, '$1$2$1'))).join('\n');
}), { holds: text => change(text) === text && Boolean(change.holds?.(text)) });

// The text where the number after the first group of the pattern has another last digit.
// The pattern must match once outside HTML comments.
// With notes it must match once in the whole text, because the speaker notes are HTML comments.
// Otherwise the text stays as it is, and the test reports a stale case.
const otherNumber = (pattern, { notes = false } = {}) => named(`${pattern} → another last digit`, text => {
  if (matchCount(pattern, notes ? text : withoutComments(text)) !== 1) return text;
  const changed = piece => piece.replace(pattern, (match, before, number) => {
    const digit = (Number(number.at(-1)) + 1) % 10;
    return before + number.slice(0, -1) + digit + match.slice(before.length + number.length);
  });
  return notes ? changed(text) : outsideComments(changed)(text);
});

// Two times in nanoseconds: without b from creation and after delete.
// The exact ratio of the second time to the first is key - 0.5, and the ratio of the two doubles is slightly less:
// 2.21 / 0.34 gives 6.499999999999999, and 2.55 / 0.34 gives 7.499999999999999.
const belowHalf = { 7: ['0.34', '2.21'], 8: ['0.34', '2.55'] };
const halfwaySlowdown = named(`time after delete = ${roundedUp - 0.5} × time without b from creation`, text => {
  // Without the slide the case is stale
  if (!deleteSlide) return text;
  const [created, deleted] = belowHalf[roundedUp];
  return text.replace(/(поле не задано сразу +)[\d.]+/, `$1${created}`)
    .replace(/(поле удалено через delete +)[\d.]+/, `$1${deleted}`);
});

// Scales the time of another variant, so the case survives a new measurement
const shapesTime = ({ of, from, times }) => steady(named(`time[${of}] ≈ ${times} × time[${from}]`, text => {
  const time = Number(text.match(new RegExp(`форм объектов: ${from} +([\\d.]+)`))[1]);
  return text.replace(new RegExp(`(форм объектов: ${of} +)[\\d.]+`), `$1${(time * times).toFixed(2)}`);
}));

// Sets the three times in the record of node/shapes-real.js: all fields set, b absent from creation, b deleted
const realTimes = (name, { whole, created, deleted }) => steady(named(name, text => text
  .replace(/(все поля заданы сразу +)[\d.]+/, `$1${whole}`)
  .replace(/(поле не задано сразу +)[\d.]+/, `$1${created}`)
  .replace(/(поле удалено через delete +)[\d.]+/, `$1${deleted}`)));
const createdWithoutAsAfterDelete = steady(named('time without b from creation = time after delete', text => text
  .replace(/(поле не задано сразу +)[\d.]+/, `$1${text.match(/поле удалено через delete +([\d.]+)/)[1]}`)));
const storeTimeLowered = steady(named('time of loop with store − 0.01 ms', text => text.replace(
  /(литерал 0 и запись в массив +)([\d.]+)/, (match, before, time) => before + (Number(time) - 0.01).toFixed(2))));

// The highlighted time in nanoseconds: a call with the static final weight 0
const staticZero = slideText.match(/<mark>(\d+,\d+) нс<\/mark>/)?.[1];
// Applies a change to a text outside its comments, so a case cannot pass on the speaker notes alone
const outsideComments = change => text => text.split(/(<!--[\s\S]*?-->)/)
  .map((piece, index) => (index % 2 === 0 ? change(piece) : piece)).join('');
// Replaces a pattern on the slide with a title.
// By default the pattern must match once outside HTML comments. The option times sets another number of matches.
// Otherwise the text stays as it is, and the test reports a stale case.
const onSlide = (title, pattern, to, { times = 1 } = {}) => named(`${title}: ${pattern} → ${to.name ?? to}`, text => {
  const { parts, at } = slidesOf(text, title);
  if (at < 0 || matchCount(pattern, withoutComments(parts[at])) !== times) return text;
  parts[at] = outsideComments(piece => piece.replace(pattern, to))(parts[at]);
  return parts.join('\n---\n');
});
// How many times a pattern matches a text
function matchCount(pattern, text) {
  return [...text.matchAll(new RegExp(pattern.source, [...new Set(`${pattern.flags}g`)].join('')))].length;
}
// The test substitutes the same missing picture on two slides. The generator must name both.
const sharedPictureLost = ['Шаг 1 и шаг 8 на 100 млн чисел', 'Осталась одна загадка']
  .map(title => onSlide(title, /charts\/14-stride-100m\.svg/, 'charts/none.svg'));
// Changes the stride in the text of a slide whose hint with the commands names the same stride.
// Without the stride in a hint outside the speaker notes the text stays as it is, and the test reports a stale case.
const strideBesideHint = named('Шаг 1 и шаг 8 на маленьком массиве: stride 8 → 9 in text, 8 stays in hint', text => {
  const title = 'Шаг 1 и шаг 8 на маленьком массиве';
  const { parts, at } = slidesOf(text, title);
  if (at < 0 || !/<div class="run">[^<]*\b8\b[^<]*<\/div>/.test(withoutComments(parts[at]))) return text;
  return onSlide(title, /(Шаг )(8)(: чисел в 8 раз меньше)/, nextNumber)(text);
});
// Moves a conclusion to the slide before its own: the number stays in the talk but leaves the checked slide.
// Without the slide or its conclusion the text stays as it is, and the test reports a stale case.
const conclusionOnPreviousSlide = named('conclusion of cache slide → slide before it', text => {
  const { parts, at } = slidesOf(text, 'Сколько ждать одно чтение: кэш и память');
  const conclusion = parts[at]?.match(/^\*\*Вывод\.\*\*[^\n]*\n/m)?.[0];
  if (at < 1 || !conclusion) return text;
  parts[at] = parts[at].replace(conclusion, '');
  parts[at - 1] += `\n${conclusion}`;
  return parts.join('\n---\n');
});
// Splits a text into slides and looks for the slide with a title. The index at is -1 when no slide has the title.
function slidesOf(text, title) {
  const parts = text.split('\n---\n');
  return { parts, at: parts.findIndex(part => part.includes(`\n## ${title}\n`)) };
}
function withoutComments(part) {
  return part.replace(/<!--[\s\S]*?-->/g, '');
}
// Replacements for onSlide whose pattern captures the text before a number, the number and the text after it
const nextNumber = (match, before, number, after) => before + (Number(number) + 1) + after;
const nextDigit = (match, before, digit, after) => before + (Number(digit) + 1) % 10 + after;
const noBreakSpacesInNumbers = named('no-break spaces inside numbers',
  outsideComments(text => text.replace(/(?<=\d) (?=\d{3}(?!\d))/g, '\u00a0')));
const lacks = title => `на слайде «${title}» не хватает чисел`;
const counted = (number, { asked, shown }) => `«${number}» (нужно ${asked}, есть ${shown})`;
// A number that the generator does not expect and the slide shows once
const added = number => counted(number, { asked: 0, shown: 1 });
const extraOn = (title, ...numbers) => `на слайде «${title}» лишние числа: ${numbers.join(', ')}.`;
// Matches a whole heading line and treats punctuation in the title literally
const heading = title => new RegExp(`^## ${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm');
// Adds a line under the title of a slide
const lineOn = (title, line) => onSlide(title, heading(title), named(`+ «${line}»`, found => `${found}\n\n${line}`));
// The generator lists mixSlide and staticQuestion in numbered but omits takeaway
const takeaway = 'Что унести с собой';
const mixSlide = 'Node.js: зачем V8 считает mix';
const staticQuestion = 'Тот же вес в static final: насколько быстрее?';
// The generator names plainQuestion and answerSlide in voteAnswers() but not in numbered
const plainQuestion = 'Тот же код на 100 млн чисел: насколько быстрее?';
const answerSlide = 'Вес 0: static final и обычное поле';
const afterAnswer = line => onSlide(answerSlide, /<div class="answer">[^<]*<\/div>/, `$&\n\n${line}`);
// The generator expects the time after the arrow to appear once on mixSlide
const mixTime = shownOn(mixSlide).match(/→ ([\d,]+ мс)/)?.[1];
const mixTimeInNs = mixTime?.replace(' мс', ' нс');
// If mixTime is missing, mixTimeOn leaves the slide intact so the test reports a stale case
const mixTimeOn = (title, time = mixTime) =>
  (time === undefined ? named('no time after the arrow on the slide about mix', text => text)
    : lineOn(title, `Проверка: ${time}`));
const mixTimeReplaced = onSlide(mixSlide, /(→ )[\d,]+ мс/, named('783 мс', (match, arrow) => `${arrow}783 мс`));
const onTwoSlides = [lineOn(takeaway, 'Проверка: 791 мс'), lineOn(mixSlide, 'Проверка: 792 мс')];
// The case copies an option with a number from staticQuestion to takeaway
const staticOption = shownOn(staticQuestion).match(/^- \*\*[A-D]\*\* .*\d+ раза?.*$/m)?.[0];
const optionOnTakeaway = staticOption === undefined
  ? named(`no option with a number on «${staticQuestion}»`, text => text) : lineOn(takeaway, staticOption);
// The path of this picture holds a number, which must not get into the message
const pictureSlide = 'Осталась одна загадка';
const afterPicture = text => onSlide(pictureSlide, /!\[\]\(charts\/14-stride-100m\.svg\)/, `$&${text}`);
// The first line of the slide that opens the first act
const actHeading = withoutComments(slideText).match(/^# Акт 1\. .+$/m)?.[0];
// Appends a time if the heading for the first act occurs once outside HTML comments
const actWith = time => named(`first act: + «${time}»`, text => (
  matchCount(/^# Акт 1\. .+$/m, withoutComments(text)) === 1
    ? outsideComments(piece => piece.replace(/^# Акт 1\. .+$/m, `$& и ${time}`))(text) : text));
// Leaves unmatched input unchanged so the test runner can report a stale case
const toplevelTimes = (shapes, series, times, condition) =>
  named(`${series.name}, shape count ${shapes}: ${condition}`, text => {
    const rows = text.split('\n');
    const section = rows.indexOf(`форм объектов: ${shapes}`);
    const at = section < 0 ? -1
      : rows.findIndex((row, i) => i > section && i <= section + 3 && row.startsWith(`  ${series.row}`));
    if (at < 0) return text;
    rows[at] = rows[at].replace(/(?:\d+\.\d\d ?)+$/, times);
    return rows.join('\n');
  });
const atTop = { row: 'цикл на верхнем уровне', name: 'top level' };
const withFlag = { row: 'то же с флагом', name: 'top level with flag' };
const inFunction = { row: 'цикл в функции', name: 'in function' };
const runs = times => times.map(time => time.toFixed(2)).join(' ');
const bestFirst = (best, others) => runs([best, ...Array(8).fill(others)]);
const bestLast = (best, others) => runs([...Array(8).fill(others), best]);
const spreadsAtTop = shapes =>
  `на верхнем уровне скрипта без флага разброс больше 10 % от лучшего времени (форм объектов: ${shapes})`;
const steadyWithFlag = shapes =>
  `с флагом --no-use-osr разброс меньше 5 % от лучшего времени (форм объектов: ${shapes})`;
const steadyInFunction = shapes => `в функции разброс меньше 5 % от лучшего времени (форм объектов: ${shapes})`;
const seriesFound = (shapes, found) =>
  `В results/extra/v8-toplevel.txt для числа форм ${shapes} найдено серий по девять замеров: ${found}. Нужно три`;
// The heading of the first slide, and a change that adds a line with a year under it
const talkHeading = withoutComments(slideText).match(/^# .+$/m)?.[0];
const yearOnFirstSlide = named('first slide: + «2026 год»', text => (
  matchCount(/^# .+$/m, withoutComments(text)) > 0
    ? outsideComments(piece => piece.replace(/^# .+$/m, `$&\n\n2026 год`))(text) : text));
// Increments the bytecode offset for each occurrence of the named instruction in the recorded frame states
const offsetMoved = command => named(`offset of ${command} + 1`,
  text => text.replace(new RegExp(`(откат к байткоду )(\\d+)(: ${command})`, 'g'), nextNumber));
const gcLayout = 'results/extra/gc-layout.txt';
// After the JVM arguments, skip three lines to reach the row after sorting or four to reach the row after GC.
// Omit `young` to select the default young generation.
const g1Row = (lines, young = '') =>
  `(JVM arguments: -XX:\\+UseG1GC -Xms3g -Xmx3g${young} -Xlog:[^\\n]*\\n(?:[^\\n]*\\n){${lines}}[^\\n]*`;
const g1Lines = stage => (stage === 'sort' ? 3 : 4);
// Capture the prefix and value of one counter in the G1 run with the default young generation
const g1Counter = (stage, column) => new RegExp(`${g1Row(g1Lines(stage))}${column} +)(\\d+)`);
const g1Count = (name, stage, column, count) => named(`G1 after ${stage}: ${column} ${name}`,
  text => text.replace(g1Counter(stage, column), (match, before, recorded) => before + count(Number(recorded))));
const gcRecord = readFileSync(join(root, gcLayout), 'utf8');
// Returns NaN if the requested counter is missing from the G1 run with the default young generation
const g1Recorded = (stage, column) => Number(gcRecord.match(g1Counter(stage, column))?.[2]);
const g1Objects = Number(gcRecord.match(new RegExp(
  // Skip the JOL line to reach the object count
  `${g1Row(1)}objects )(\\d+)`))?.[2]);
const [pairsAfter, pairsAhead] = ['next after', 'next before'].map(column => g1Recorded('sort', column));
// Format the pair count in millions to one decimal place, rounding ties up
const inMillions = count => {
  const tenths = Math.round(count / 1e5);
  return `${Math.floor(tenths / 10)},${tenths % 10}`;
};
// The recorded number of pairs in reverse order after GC, in tenths of a million
const pairTenths = Math.round(g1Recorded('GC', 'next before') / 1e5);
// The first count catches truncation.
// The second catches rounding up and rounding to hundredths of a million before tenths.
// For the third count, division by a million gives a value below the exact midpoint, so toFixed rounds down.
const pairCounts = [
  (pairTenths + 5) * 1e5 + 60000,
  (pairTenths + 1) * 1e5 + 46000,
  [1, 2, 3, 4, 5, 6, 7, 8, 9].map(more => (pairTenths + more) * 1e5 + 50000)
    .find(count => (count / 1e6).toFixed(1) !== inMillions(count).replace(',', '.')),
];
// The percentage of moved objects in the record, rounded as in the notes
const movedPercent = Math.round(100 * g1Recorded('GC', 'moved') / g1Objects);
// Subtract `below` percentage points from the rounded share, then convert the result to an object count
const movedCount = below => () => Math.ceil((movedPercent - below) * g1Objects / 100);
// Choose a percentage that rounds to a different value from the one in the notes.
// For both shares, dividing moved by objects before multiplying by 100 gives a value below the exact midpoint.
const tiedShare = [56.5, 28.5].find(share => Math.round(share) !== movedPercent);
// Match complete numbers in the given order. Treat a comma between digits as a decimal separator.
const notedWith = (...numbers) =>
  new RegExp(`${noted}:.*?${numbers.map(number => `(?<!\\d|\\d,)${number}(?!\\d|,\\d)`).join('.*?')}`);
// A time in milliseconds as the generator reads it: with a decimal point or a decimal comma
const MS = '\\d+[.,]\\d+';
// In the G1 row after GC, capture the prefix and the traversal time in milliseconds
const g1PassPattern = (young = '') => new RegExp(`${g1Row(g1Lines('GC'), young)}pass +)(${MS})`);
const g1Pass = (text, young) => text.match(g1PassPattern(young))?.[2];
const g1EqualPasses = named('G1: equal pass times after GC', text => {
  const large = g1Pass(text, ' -Xmn2g');
  return large === undefined ? text : text.replace(g1PassPattern(), (match, before) => before + large);
});
const g1LargeAtDefault = more => named(`G1 pass after GC: 2 GB young generation vs default (+${more} ms)`, text => {
  const plain = g1Pass(text);
  if (plain === undefined) return text;
  const comma = plain.includes(',');
  const large = (decimal(plain) + more).toFixed(2);
  return text.replace(
    g1PassPattern(' -Xmn2g'),
    (match, before) => before + (comma ? large.replace('.', ',') : large));
});
const unconfirmed = 'gc: замер не подтверждает';
// Reads the recorded traversal time in milliseconds after a young G1 collection
const recordedPass = young => {
  const time = g1Pass(gcRecord, young);
  return time === undefined ? NaN : decimal(time);
};
// Matches the reported traversal times in this order: the default young generation, then 2 GB
const passOrderWith = (plain, large) =>
  new RegExp(`${unconfirmed}.*G1.*». Значения: ${sixDigits(plain)}, ${sixDigits(large)}$`);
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
const shapesTimes = (name, rows) => steady(named(name, text => {
  const parts = text.split('\nС флагом');
  for (const [section, shapes, time] of rows) {
    const at = section === 'raised' ? 1 : 0;
    parts[at] = parts[at].replace(new RegExp(`(форм объектов: ${shapes} +)[\\d.]+`), (match, before) => before + time);
  }
  return parts.join('\nС флагом');
}));
// The cases about the raised limit set these times of the default limit.
// With them the generator passes its checks of the default limit and reaches the checks of the raised one.
const plainShapes = [['default', 1, '0.50'], ['default', 4, '1.00'], ['default', 5, '2.00'], ['default', 8, '2.00']];

// The states that the generator expects of the load site with the raised limit of V8
const raisedFive = 'при 5 формах объектов: 1PPPP';
const raisedSix = 'при 6 формах объектов: 1PPPPN';
// The error must name the heading from the original record
const loadSites = 'results/extra/howto-node-ic.txt';
const raisedHeading = (existsSync(join(root, loadSites)) ? readFileSync(join(root, loadSites), 'utf8') : '')
  .match(/^форм объектов: 5, --.*$/m)?.[0] ?? '';
// Changes the state lines of the run with the raised limit and the given number of shapes
const raisedStates = (shapes, name, change) => named(`raised limit, ${shapes} shapes: ${name}`, text => text.replace(
  new RegExp(`(\\nформ объектов: ${shapes}, --[^\\n]+\\n)((?: {2}arr\\[i\\]\\.x: \\S -> \\S\\n)+)`),
  (match, heading, rows) => heading + change(rows.trimEnd().split('\n')).map(row => `${row}\n`).join('')));
const lastEntering = state => rows => [...rows.slice(0, -1), entering(rows.at(-1), state)];
const withoutLast = rows => rows.slice(0, -1);
const lastTwice = rows => [...rows, rows.at(-1)];
// The load site gets megamorphic one shape earlier and stays megamorphic
const megamorphicEarlier = rows => [...rows.slice(0, -2), entering(rows.at(-2), 'N'), '  arr[i].x: N -> N'];
// A state line with another state after the arrow
const entering = (row, state) => row.replace(/\S$/, state);

// Sets the median of a series by its best time: the last argument is atBound or aboveBound.
// The pattern captures the text before the best time, the best time and the text between it and the median.
const medianBy = (name, pattern, median) => named(name, text => text.replace(
  pattern, (match, before, best, between) => before + best + between + median(best)));
const literalZero = /(литерал 0 в коде +)([\d.]+)( мс +медиана )[\d.]+/;
// Five shapes in the section of node/shapes.js with the raised limit
const raisedFiveShapes = /(С флагом[\s\S]*?форм объектов: 5 +)([\d.]+)( нс +медиана )[\d.]+/;
const strideMedianAbove = stride => named(`100M numbers, stride ${stride}: median 0.0001 ms above 15 % bound`, text => {
  const best = text.match(new RegExp(`^100 млн чисел, мс:.* шаг ${stride}: ([\\d.]+)`, 'm'))?.[1];
  return best === undefined ? text
    : text.replace(strideMedian(stride), (match, before) => before + aboveBound(best));
});
// Sets the best time of stride 32 on the large array of node/stride.js to a multiple of the best time of stride 16.
// The ratio of the medians is 15 % larger than the ratio of these best times.
// With the factor 1.1 it lies above the bound 1.15 of the generator and the ratio of the best times lies below it,
// so the case tells the best times from the medians.
const nodeFarStride = factor => named(`node/stride: time[32] ≈ ${factor} × time[16]`, text => {
  const near = text.match(/^100 млн чисел, мс:.* шаг 16: ([\d.]+)/m)?.[1];
  const best = /^(100 млн чисел, мс:.* шаг 32: )[\d.]+/m;
  const [nearMedian, farMedian] = [16, 32].map(strideMedian);
  if (near === undefined || ![best, nearMedian, farMedian].every(pattern => pattern.test(text))) return text;
  const far = (Number(near) * factor).toFixed(2);
  return text.replace(best, `$1${far}`).replace(nearMedian, `$1${near}`)
    .replace(farMedian, `$1${atBound(far)}`);
});
// Sets the best times and the medians of two strides on the large array of node/stride.js
const strideTimes = (near, far) => named(`node/stride: time[16] ${near}, time[32] ${far}`, text => text.replace(
  /^((?:медианы, )?100 млн чисел, мс:.* шаг 16: )[\d.]+(.* шаг 32: )[\d.]+/gm,
  (_, beforeNear, beforeFar) => `${beforeNear}${near}${beforeFar}${far}`));
// Finds the median of a stride on the large array in the record of node/stride.js and captures the text before it
const strideMedian = stride => new RegExp(`^(медианы, 100 млн чисел, мс:.* шаг ${stride}: )[\\d.]+`, 'm');
// A median at the bound of the generator, 15 % above the best time of a series
const atBound = best => (boundTenThousandths(best) / 1e4).toFixed(4);
// A median one ten-thousandth of the unit above the bound
const aboveBound = best => ((boundTenThousandths(best) + 1) / 1e4).toFixed(4);
// The bound in ten-thousandths of the unit: a whole number for a best time with two decimals
const boundTenThousandths = best => Math.round(Number(best) * 1e4) * 115 / 100;

// One more space after the label keeps the record changed when it already holds these counts
const youngAtThreshold = named('semi-space: both counts = 9900', text => text.replace(
  /^(semi-space 512 МБ +)(в молодом поколении после сортировки )\d+( из 10000, после сборки )\d+/m, '$1 $29900$39900'));

// Sets the score of a JMH metric and scales its error, so the relative error stays the same
const scale = (metric, score) => {
  metric.scoreError *= score / metric.score;
  metric.score = score;
};

// Changes the recorded duration of the pass after the sort in the section of node/locality.js with the default settings
const nodeSortedAt = multiple => steady(named(`node/locality: sorted time ≈ ${multiple} × original time`, text => {
  const created = Number(text.match(/объекты в порядке создания +([\d.]+)/)[1]);
  return text.replace(/(объекты после сортировки +)[\d.]+/, `$1${(created * multiple).toFixed(1)}`);
}));

// The record of sumIfLarge where the time on the sorted data is the given share of the time on the random data.
// The second argument sets the time on the random data first.
const sortedAt = (share, base = null) => named(`sumIfLarge: sorted time = ${share} × random time`, text => {
  const rows = JSON.parse(text);
  const [random, sorted] = ['false', 'true'].map(order => rows.find(row => row.benchmark.endsWith('.sumIfLarge')
    && row.params.sorted === order && row.params.size === '1000000').primaryMetric);
  if (base) scale(random, base());
  scale(sorted, random.score * share);
  return JSON.stringify(rows, null, 4);
});

// The record where a row of a probe has the times of another row with as many reads, so its two times agree
const rowTimes = (target, source) => named(`${target} with the times of ${source}`, text => {
  const times = text.match(new RegExp(`${source} +([\\d.,]+ ms +[\\d.,]+)`))?.[1];
  return times ? text.replace(new RegExp(`(${target} +)[\\d.,]+ ms +[\\d.,]+`), `$1${times}`) : text;
});

// In the group «which longs of the block are read» sets the time of «128 B, second half only»
// to the time of «128 B literal» multiplied by 1.2, and its time per block to match: a pass reads 6.25 million blocks
const slowerSecondHalf = text => {
  const first = Number(text.match(/which longs of the block are read\n +128 B literal +([\d.,]+)/)?.[1]
    .replace(',', '.'));
  const ms = first * 1.2;
  return text.replace(/(128 B, second half only +)[\d.,]+( ms +)[\d.,]+/,
    (match, before, middle) => before + ms.toFixed(3) + middle + (ms / 6.25).toFixed(2));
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

// Sets staticFinal time to a multiple of beanField time for the same TogglesBench parameters.
// If multiple is a function, it receives the ratio of staticFinal time to beanField time from the record.
// Without one of the two rows the text stays as it is, and the test reports a stale case.
const staticTimeAtFieldMultiple = (params, multiple) => {
  const retime = text => {
    const rows = JSON.parse(text);
    const metric = method => rows.find(row => row.benchmark.endsWith(`.${method}`)
      && Object.entries(params).every(([name, value]) => row.params[name] === value))?.primaryMetric;
    const [field, constant] = [metric('beanField'), metric('staticFinal')];
    if (!field || !constant) return text;
    scale(constant, field.score * (typeof multiple === 'function' ? multiple(constant.score / field.score) : multiple));
    return JSON.stringify(rows, null, 4);
  };

  const measured = Object.entries(params).map(([name, value]) => `${name} ${value}`).join(', ');
  return named(`staticFinal time = ${multiple.name ?? multiple} × beanField time (${measured})`, retime);
};
// Adds half a percentage point to the rounded increase in staticFinal time over beanField time. The tie rounds up.
const nextPercentMultiplier = named('multiplier for next whole percent',
  recorded => 1 + (Math.round(100 * (recorded - 1)) + 0.5) / 100);

const slowerInMainRun = 'в основном замере с весом 3 время обхода с полем static final превышает время с полем'
  + ' объекта более чем на 10 % при каждом размере массива';
const unconfirmedTimes = 'slides: замер не подтверждает';
const unconfirmedListing = 'asm: замер не подтверждает';

const rewritten = (name, pattern, replacement) => named(name, text => text.replace(pattern, replacement));
// In the score and scoreStatic listings under test, a counter increment by two marks the main loop
const NEXT = '\\n\\+0x[0-9a-f]+: ';
const STEP = `${NEXT}add w\\d+, w\\d+, #2`;
// Replaces the madd after the counter increment with mul
const oneMadd = rewritten('main loop with one madd',
  new RegExp(`(${STEP}${NEXT})madd (x\\d+, x\\d+, x\\d+), x\\d+`), '$1mul $2');
// Replaces the last mul before the counter increment with madd
const threeMadds = rewritten('main loop with three madd',
  new RegExp(`mul (x\\d+, x\\d+, x\\d+)(${NEXT}lsr[^\\n]+${NEXT}eor[^\\n]+${STEP})`), 'madd $1, x0$2');
// Replaces the sum update before the counter increment with madd
const maddInsteadOfSumAdd = rewritten('madd replaces sum update',
  new RegExp(`add (x\\d+), (x\\d+), (x\\d+)(${STEP})`), 'madd $1, $2, $3, $1$4');
const ADD_WEIGHTS = ['3', '5', '9'];
const SHIFT_WEIGHTS = [...ADD_WEIGHTS, '7'];
const MADD_WEIGHTS = ['11', '13'];
// A shifted add computes x + (x << shift), so the weight is 2 ** shift + 1
const addShift = weight => Math.log2(weight - 1);
// Distinguish add from madd and lsl #1 from lsl #10 in the generator's error messages
const mnemonic = name => `(?<![a-z])${name}(?![a-z])`;
const shiftBy = bits => `lsl #${bits}(?!\\d)`;
// Matches the weight, the instructions and their counts in a scoreStatic error message
const loopCounts = (weight, instructions, counts) =>
  new RegExp(`scoreStatic\\D*${weight}\\D.*${instructions}.*». Значения: .*?(?<![\\d,-])${counts}$`);
// Two consecutive shifted adds mark the main loop.
// Each case gives a change and the expected counts of madd and shifted add instructions.
const shiftedAddChanges = shift => {
  const second = `${NEXT}add x\\d+, (x\\d+), \\4, lsl #${shift}`;
  const pair = `, (x\\d+), \\2, lsl #${shift}${NEXT}add x\\d+, (x\\d+), \\3, lsl #${shift}`;
  return [
    [rewritten('main loop: first add with lsl shifts one extra bit',
      new RegExp(`(add x\\d+, (x\\d+), \\2, lsl #)${shift}(${second})`),
      (match, before, register, rest) => `${before}${shift + 1}${rest}`), 0, 1],
    // Uses the second add's source register as the shifted operand of the first add
    [rewritten('main loop: first shifted add reads two registers',
      new RegExp(`(add x\\d+, (x\\d+), )\\2(, lsl #${shift}${second})`), '$1$4$3'), 0, 1],
    [rewritten('main loop: sub replaces first shifted add', new RegExp(`add (x\\d+${pair})`), 'sub $1'), 0, 1],
    [rewritten('main loop: lsr replaces first lsl in add',
      new RegExp(`(add x\\d+, (x\\d+), \\2, )lsl( #${shift}${second})`), '$1lsr$3'), 0, 1],
    // Replaces the sum update before the counter increment
    [rewritten('third shifted add in main loop',
      new RegExp(`add (x\\d+), x\\d+, x\\d+(${STEP})`), `add $1, $1, $1, lsl #${shift}$2`), 0, 3],
    [maddInsteadOfSumAdd, 1, 2],
  ];
};
// The generator accepts a separate destination register and ignores shifted adds outside the main loop
const acceptedShiftedAddChanges = shift => [
  rewritten('shifted add with separate destination register', new RegExp(
    `add x\\d+(, (x\\d+), \\2, lsl #${shift}${NEXT}add x\\d+, (x\\d+), \\3, lsl #${shift})`), 'add x9$1'),
  rewritten('extra shifted add in outer loop',
    new RegExp(`ldr wzr, \\[(x\\d+)\\]([^\\n]*${NEXT}cmp[^\\n]+${NEXT}b\\.lt)`), `add $1, $1, $1, lsl #${shift}$2`),
];
// For weight 7, lsl and sub compute the product of the result of mix and the weight.
// Two consecutive pairs mark the main loop, and SECOND_PAIR matches the start of the second pair.
const SECOND_PAIR = `${NEXT}lsl x\\d+, x\\d+, #3${NEXT}sub `;
// The callback receives the destination and source of lsl and the destination of sub.
// It returns new operands for both instructions in the first pair of the main loop.
const firstPair = (name, operands) => rewritten(`main loop: ${name}`,
  new RegExp(`lsl (x\\d+), (x\\d+), #3(${NEXT})sub (x\\d+), \\1, \\2(?=${SECOND_PAIR})`),
  (match, shifted, value, next, result) => {
    const [lsl, sub] = operands(shifted, value, result);
    return `lsl ${lsl}${next}sub ${sub}`;
  });
// Each case gives one change and the expected counts of madd instructions and lsl/sub pairs in the main loop
const shiftedSubChanges = [
  [firstPair('first lsl shifts by two bits',
    (shifted, value, result) => [`${shifted}, ${value}, #2`, `${result}, ${shifted}, ${value}`]), 0, 1],
  [firstPair('first lsl overwrites its source',
    (shifted, value, result) => [`${value}, ${value}, #3`, `${result}, ${value}, ${value}`]), 0, 1],
  [firstPair('first sub reverses operands',
    (shifted, value, result) => [`${shifted}, ${value}, #3`, `${result}, ${value}, ${shifted}`]), 0, 1],
  [firstPair('first sub reads x9 as input 1',
    (shifted, value, result) => [`${shifted}, ${value}, #3`, `${result}, x9, ${value}`]), 0, 1],
  [firstPair('first sub reads x9 as input 2',
    (shifted, value, result) => [`${shifted}, ${value}, #3`, `${result}, ${shifted}, x9`]), 0, 1],
  [rewritten('main loop: lsr replaces first lsl',
    new RegExp(`lsl( x\\d+, x\\d+, #3${NEXT}sub [^\\n]+${SECOND_PAIR})`), 'lsr$1'), 0, 1],
  [rewritten('main loop: add replaces first sub',
    new RegExp(`(lsl x\\d+, x\\d+, #3${NEXT})sub( [^\\n]+${SECOND_PAIR})`), '$1add$2'), 0, 1],
  [rewritten('main loop: first sub precedes its lsl',
    new RegExp(`(lsl x\\d+, x\\d+, #3)(${NEXT})(sub [^\\n]+)(${SECOND_PAIR})`), '$3$2$1$4'), 0, 1],
  [maddInsteadOfSumAdd, 1, 2],
  // The generator must count the pair even with the counter increment between lsl and sub
  [rewritten('third lsl and sub around counter increment',
    new RegExp(`add (x\\d+), x\\d+, x\\d+(${STEP}${NEXT})add x\\d+, \\1, x\\d+`), 'lsl x9, $1, #3$2sub $1, x9, $1'),
    0, 3],
  // The second lsl writes the result of the first shift before the first sub reads it, or another instruction writes
  // the shifted value between the first lsl and its sub
  [['+0x10c: sub x17, x3, x17\n+0x110: lsl x3, x16, #3', '+0x10c: lsl x3, x16, #3\n+0x110: sub x17, x3, x17'], 0, 1],
  [['+0x10c: sub x17, x3, x17', '+0x10a: mov x17, x16\n+0x10c: sub x17, x3, x17'], 0, 1],
];
const acceptedSubResults = [
  firstPair('first sub writes to separate register x9',
    (shifted, value) => [`${shifted}, ${value}, #3`, `x9, ${shifted}, ${value}`]),
  firstPair('first sub overwrites lsl result',
    (shifted, value) => [`${shifted}, ${value}, #3`, `${shifted}, ${shifted}, ${value}`]),
];
// Turns the forward jump before the main loop into a jump back to the first mul of the method
const earlierLoop = rewritten('loop with fewer mul before main loop',
  new RegExp(`(\\+(0x[0-9a-f]+): mul [^]*?${NEXT}cmp w\\d+, #1${NEXT}b\\.le #\\+)0x[0-9a-f]+`), '$1$2');
const weights = 'results/extra/ToggleWeights.json';
const controlRows = JSON.parse(readFileSync(join(root, weights), 'utf8'));
const controlTime = (method, weight) => controlRows
  .find(row => row.benchmark.endsWith(`.${method}`) && row.params.weight === weight)?.primaryMetric.score;
// For each weight in SHIFT_WEIGHTS, compare staticFinal with beanField and round the increase to a whole percent
const increases = SHIFT_WEIGHTS
  .map(weight => Math.round(100 * (controlTime('staticFinal', weight) / controlTime('beanField', weight) - 1)));
const [leastIncrease, greatestIncrease] = [Math.min(...increases), Math.max(...increases)];
// Start with a whole number so adding 0.46 tests rounding down even when leastIncrease is odd
const halfOfLeast = Math.floor(leastIncrease / 2);
// Pick a percentage above all increases for SHIFT_WEIGHTS and one below them. Include weight 3 from the main run.
const aboveBoth = () => Math.max(weight3Percent, greatestIncrease) + 2;
const belowBoth = () => Math.min(halfOfLeast, weight3Percent - 1);
const weightSlide = 'Контроль: тот же код с весом 3';
// A number can occur on the slide fewer times than expected even if it already appears as a weight
const lackingOnWeightSlide = number => new RegExp(`на слайде «${weightSlide}» не хватает чисел:.*«${number}»`);
// The percentage is relative to the time of beanField for the same weight
const controlTimeAtPercent = (weight, percent) => staticTimeAtFieldMultiple({ weight }, 1 + percent / 100);
// Matches the weight and percentage when staticFinal takes no more time than beanField
const longerWith = (weight, percent) => new RegExp(`». Значения: .*(?<!\\d)${weight}: [^,]*?(?<![\\d,-])${percent} %`);
// Matches the weight and percentage when the difference reaches the limit for MADD_WEIGHTS
const closeTimes = (weight, percent) => new RegExp(
  `(?<!\\d)${weight}(?!\\d).*». Значения: [^,]*?(?<![\\d,-])${String(percent).replace('.', ',')} %$`);

const UNKNOWN_SLIDE = 'Такого слайда нет';
const quoteUnknownSlide = named('quote unknown slide title', text => `${text}\nСлайд «${UNKNOWN_SLIDE}».\n`);
// The first quote names an existing slide so the case can check rejection of the second quote
const quoteUnknownSecondSlide = named('quote unknown second slide title on two lines',
  text => `${text}\nСлайды «${talkHeading.replace(/^# /, '')}» и «${UNKNOWN_SLIDE.replace(' ', '\n')}».\n`);

const slower = time => time * 1.4;
// The pass over the long[] after the sort takes 4 % longer than before it: within the old bound of 105 % and past the
// bound of 102 %
const sortedArraySlower = named('primitiveSum SORTED = 1.04 × ALLOCATION', text => {
  const rows = JSON.parse(text);
  const metric = order => rows.find(row => row.benchmark.endsWith('.primitiveSum') && row.params.order === order
    && row.params.size === '10000000').primaryMetric;
  scale(metric('SORTED'), metric('ALLOCATION').score * 1.04);
  return JSON.stringify(rows, null, 4);
});
// Moves the last event of the interpreter in the timeline of make demo-trace to a time after the last binding
const lastEventAfter = seconds => named(`last event ${seconds} s after binding`, text => {
  const bound = [...text.matchAll(/^ +([\d.]+) с {2}scoreDynamic: вызов из .*, привязан к интерпретатору$/gm)]
    .at(-1)?.[1];
  if (!bound) return text;
  return text.replace(/^( +)[\d.]+( с {2}scoreDynamic: последнее событие интерпретатора)$/m,
    (match, pad, rest) => pad + (Number(bound) + seconds).toFixed(3) + rest);
});
const sameLogLines = 'строки журналов HotSpot в конце сводки называют те же компиляции и отметки, что её хронология';
// The parts of the nmethod line that the slide about the logs shows between its «…» marks.
// Without such a line on the slide the list holds one empty part.
const shownVersionParts = (shownOn('Что HotSpot записал во время медленного окна')
  .match(/<code class="language-text">(&lt;nmethod .*)<\/code>/)?.[1] ?? '')
  .replace(/<\/?mark>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&').split('…');
// Three changes of the nmethod line in the record of make demo-trace.
// Each one needs a part of the line on the slide: a part after the first one, the end of the line or its start.
// Without that part the text stays as it is, and the test reports a stale case.
const versionLine = /^<nmethod .*$/m;
const laterPartChanged = named('nmethod: changed fragment after first ellipsis', text => {
  const part = shownVersionParts.slice(1).find(each => /[a-z]{2}/.test(each));
  return part ? text.replace(versionLine, line => line.replace(part, part.replace(/[a-z]{2}/, 'xx'))) : text;
});
const textAfterEnd = named('nmethod: text after end of line',
  text => (shownVersionParts.at(-1) ? text.replace(versionLine, line => `${line} more`) : text));
const textBeforeStart = named('nmethod: text before start of line',
  text => (shownVersionParts[0] ? text.replace(versionLine, line => `more ${line}`) : text));
// Makes the pass after the forced collection longer in the first run of gc-layout.
// It adds a tenth of the pass after the sort, and the generator allows a difference of 3 % of that pass.
const collectedPassOff = named('gc-layout: pass after forced collection + 10 % of pass after sort', text => {
  const sorted = text.match(/^ +after the sort [^\n]*pass +([\d.,]+) ms$/m)?.[1];
  if (!sorted) return text;
  return text.replace(/(after the forced young collection +collections +\d+ +moved +\d+ [^\n]*pass +)([\d.,]+)/,
    (match, before, ms) => before + (decimal(ms) + decimal(sorted) / 10).toFixed(2));
});
// Shifts the time of the last event in the log lines of the summary from its time in the timeline
const loggedLastAfter = seconds => named(
  `logged last event ${Math.abs(seconds)} s ${seconds < 0 ? 'before' : 'after'} its time in timeline`,
  text => {
    const shown = text.match(/^ +([\d.]+) с {2}scoreDynamic: последнее событие интерпретатора$/m)?.[1];
    if (!shown) return text;
    return text.replace(/^[\d.]+(: \[loop level=0 \[meetup\.jit\.Scoring\.scoreDynamic\()/m,
      (match, rest) => (Number(shown) + seconds).toFixed(6) + rest);
  },
);
// Adds four milliseconds to the time that the pattern captures between its two other groups
const later = pattern => [pattern, (match, before, time, rest) =>
  before + (Number(time) + 0.004).toFixed(time.split('.')[1].length) + rest];
// Replaces the instruction targeted by the first cbz that tests a W register
const firstOfLoop = (listing, instruction) => named(`${listing}: ${instruction} at start of loop`, text => {
  const start = text.match(/: cbz w\d+, #(\+0x[0-9a-f]+)$/m)?.[1];
  return start ? text.replace(new RegExp(`^(\\${start}: ).*$`, 'm'), (match, address) => address + instruction) : text;
});
// Replaces the instruction before the loop that this cbz closes or the instruction after the cbz
const besideLoop = (listing, side, instruction) => named(`${listing}: ${instruction} ${side} loop`, text => {
  const jump = text.match(/^\+0x[0-9a-f]+: cbz w\d+, #\+0x([0-9a-f]+)\n\+(0x[0-9a-f]+): /m);
  if (!jump) return text;
  const at = side === 'before' ? `0x${(parseInt(jump[1], 16) - 4).toString(16)}` : jump[2];
  return text.replace(new RegExp(`^(\\+${at}: ).*$`, 'm'), (match, address) => address + instruction);
});
// In the emptyLoop listing the read of the byte stays in the loop
const atLoopStart = instruction => firstOfLoop('emptyLoop', instruction);
// After the comparison of sp the emptyLoop listing loads the compared register once more, from another field
const limitRegisterReloaded = named('emptyLoop: compared register loaded again after cmp sp', text => {
  const register = text.match(/: cmp sp, (x\d+)$/m)?.[1];
  if (!register) return text;
  const at = text.indexOf(`: cmp sp, ${register}`);
  return text.slice(0, at) + text.slice(at)
    .replace(new RegExp(`: ldr ${register}, \\[sp, #\\d+\\]`), `: ldur ${register}, [${register}, #-100]`);
});
// Between the load of the stack limit and the comparison of sp the emptyLoop listing loads another register
const otherLoadBeforeComparison = named('emptyLoop: load of another register before cmp sp', text => text.replace(
  /(ldur x(\d+), \[x\d+, #-?\d+\]\n\+0x[0-9a-f]+: )[^\n]*(\n\+0x[0-9a-f]+: cmp sp, x\2)$/m,
  (match, before, register, after) => {
    const other = register === '9' ? 'x10' : 'x9';
    return `${before}ldur ${other}, [${other}, #-100]${after}`;
  }));
// Makes the stride 2 on the large array the given number of times as fast as the stride 1
const secondStrideGain = gain => retimed('stride2', { size: '100000000' },
  named(`time of stride1 / ${gain}`, () => score('StrideBench', 'stride1', { size: '100000000' }) / gain));
// Sets the size of a cache line in the record of the machine to 32 bytes, four longs a line
const shortLine = named('cache line of 32 bytes', text => {
  const rows = text.split('\n');
  if (!/^\d+$/.test(rows[1] ?? '')) return text;
  rows[1] = '32';
  return rows.join('\n');
});
// Half the time of the pass over the list before the sort, so this pass is only twice as long as the changed one
const halfOfAllocation = named('half the time in the order of allocation',
  () => score('LocalityBench', 'sumIfLargeBranchy', { order: 'ALLOCATION', size: '10000000' }) / 2);
const fiftyNanoseconds = () => 50;
// A time of the step 16 that is 5 % below the time of the step 8 on the same 100 million longs
const belowStepEight = () => score('StrideBench', 'stride8', { size: '100000000' }) * 0.95;
const nearStepEight = named('10 % above the stride 8',
  () => score('StrideBench', 'stride8', { size: '100000000' }) * 1.1);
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
const sameAsLiteral = 'в основных циклах fromConst и literalZero совпадают все инструкции и их операнды';
const oneShape = 'при одной форме в теле цикла четыре инструкции ldr читают ссылки на объекты, а вызовов blr нет. После'
  + ' каждого чтения одна инструкция сравнивает форму объекта';
const fourShapes = 'при четырёх формах цикл читает один объект за итерацию без вызовов blr. Форму объекта сравнивают'
  + ' четыре инструкции, но переход b.eq после второй может пропустить последние две';
const fiveShapes = 'при пяти формах цикл читает один объект за итерацию и в каждом полном обороте вызывает функцию'
  + ' через blr, не загружая форму объекта';
// In the inner loop, cmp follows the ldur that loads the shape. Before the loop another load separates them.
const SHAPE_CHECK = `ldur (x\\d+), \\[x\\d+, #-1\\]${NEXT}cmp \\2, x\\d+${NEXT}`;
// In the loop for one shape, each of the four indexed loads has a separate shape check
const lastUncompared = named('one shape: tst replaces last shape comparison', text => {
  const checks = [...text.matchAll(new RegExp(`ldur (x\\d+), \\[x\\d+, #-1\\]${NEXT}(?=cmp \\1, x\\d+)`, 'g'))];
  if (checks.length !== 4) return text;
  const at = checks.at(-1).index + checks.at(-1)[0].length;
  return `${text.slice(0, at)}tst${text.slice(at + 3)}`;
});
const extraFirst = [new RegExp(`(${SHAPE_CHECK})b\\.ne [^\\n]+`), '$1cmp $2, $2'];
// The fifth read includes a shape check so the test isolates the number of objects read
const fifthRead = rewritten('one shape: fifth object load with its shape check',
  new RegExp(`([^]*ldur x\\d+, \\[x\\d+, #-1\\]${NEXT}cmp x\\d+, (x\\d+)${NEXT}b\\.ne [^\\n]+${NEXT})`
    + `ldur [^\\n]+(${NEXT})asr [^\\n]+(${NEXT})[^\\n]+`),
  '$1ldr x16, [x6, x16]$3ldur x17, [x16, #-1]$4cmp x17, $2');
// With four shapes, b.eq follows ccmp and can skip the last two cmp instructions
const TWO_OF_FOUR = `(${SHAPE_CHECK}ccmp \\2, x\\d+, #nZcv, ne${NEXT})`;
const THIRD = `ldr [^\\n]+${NEXT}cmp \\2, x\\d+`;
const TO_FOURTH = `cset [^\\n]+${NEXT}ldr [^\\n]+`;
const thirdToTst = [new RegExp(`${TWO_OF_FOUR}(b\\.eq [^\\n]+${NEXT}ldr [^\\n]+${NEXT})cmp`), '$1$3tst'];
const fourthToTst = [new RegExp(`${TWO_OF_FOUR}(b\\.eq [^\\n]+${NEXT}${THIRD}${NEXT}${TO_FOURTH}${NEXT})cmp`),
  '$1$3tst'];
const jumpBeforeSecond = rewritten('four shapes: b.eq before second comparison',
  new RegExp(`(${SHAPE_CHECK})(ccmp \\2, x\\d+, #nZcv, ne)(${NEXT})(b\\.eq [^\\n]+)`), '$1$5$4$3');
const jumpAfterThird = rewritten('four shapes: b.eq after third comparison',
  new RegExp(`${TWO_OF_FOUR}(b\\.eq [^\\n]+)(${NEXT}${THIRD}${NEXT})cset [^\\n]+`), '$1nop$4$3');
const jumpToField = rewritten('four shapes: b.eq leads to first field load',
  new RegExp(`${TWO_OF_FOUR}b\\.eq #\\+0x[0-9a-f]+(${NEXT}${THIRD}${NEXT}${TO_FOURTH}${NEXT}cmp \\2, x\\d+[^]*?`
    + '\\n\\+(0x[0-9a-f]+): ldur x\\d+, \\[x\\d+, #\\d+\\])'), '$1b.eq #+$4$3');
const jumpToFourth = rewritten('four shapes: b.eq skips third comparison only',
  new RegExp(`${TWO_OF_FOUR}b\\.eq #\\+0x[0-9a-f]+(${NEXT}${THIRD}${NEXT}${TO_FOURTH}\\n\\+(0x[0-9a-f]+): cmp)`),
  '$1b.eq #+$4$3');
// With five shapes, b.eq skips the mov that copies the object reference
const FIVE_READ = `(ldr (x\\d+), \\[x\\d+, x\\d+\\]${NEXT}cmp \\2, x\\d+${NEXT}b\\.eq [^\\n]+${NEXT})mov (x\\d+), \\2`;
// The extra ldr replaces the cmp that follows the indexed load in the inner loop
const oneMoreRead = [new RegExp(`(ldr (x\\d+), \\[x\\d+, x\\d+\\]${NEXT})cmp \\2, x\\d+`), '$1ldr $2, [x6, $2]'];
// Replacing the first indexed ldr with str preserves the operands so the test checks the opcode
const firstLoadToStore = [/ldr (x\d+, \[x\d+, x\d+\])/, 'str $1'];
const otherMultiplicand = named('next register as middle operand of every mul',
  text => text.replace(/(mul w\d+, w)(\d+)(?=, w\d+)/g, (match, before, register) => before + (Number(register) + 1)));
// The main loop of fromConst reads a byte and jumps back if the byte is zero: the change renames the register of both
const otherByteRegister = named('fromConst: next register in byte read and cbz', text => text.replace(
  /(ldurb w)(\d+)(, \[x\d+, #-?\d+\]\n\+0x[0-9a-f]+: cbz w)\2(?=, #\+0x[0-9a-f]+$)/m,
  (match, load, register, jump) => load + (Number(register) + 1) + jump + (Number(register) + 1)));
const otherShift = named('next shift amount of first eor',
  text => text.replace(/(eor w\d+, w\d+, w\d+, lsr #)(\d+)/, (match, before, shift) => before + (Number(shift) + 1)));
// Adds 8 to the target of the jump that the pattern captures after its first group
const otherTarget = (name, pattern) => named(name, text => text.replace(pattern,
  (match, before, target) => before + (parseInt(target, 16) + 8).toString(16)));
const otherMultiplier = named('next register as last operand of every mul',
  text => text.replace(/(mul w\d+, w\d+, w)(\d+)/g, (match, before, register) => before + (Number(register) + 1)));
const keepsMixed = 'в literalZero проверки переполнения i++ ведут к команде BitwiseAndSmi [0] и хранят результат mix';
const keepsNoProduct = 'в zeroAndStore проверки переполнения i++ ведут к команде Inc, и среди значений состояния'
  + ' кадра нет Mul';
// Adds the result of mix to the last frame state of the record, which belongs to zeroAndStore
const mixedInLastState = named('the result of mix in the last frame state', text => text.replace(
  /(значения состояния кадра: [^\n]+)\n$/, '$1, BitwiseXor от Mul и ShiftRightLogical\n'));
// The version of Node.js of the main measurement, as the generator shows it in its messages
const measuredNode = `Node ${readFileSync(join(root, 'results/node/version.txt'), 'utf8').split('\n')[0]}`;
// What the generator says when a number of the speaker notes differs from the record.
// The test checks this constant part of the message: the rest follows the wording of the note.
const noted = 'в заметках slides/slides.md нет строки с числом из замера';
// Writes the ratio 0,5 into the note about the list of 10 thousand objects
const otherNotedRatio = text => text.replace(
  /(сортировка замедлила обход только в )[\d,]+( раза)/, (match, before, after) => `${before}0,5${after}`);
const slightlySlower = time => time * 1.03;
const slightlyFaster = time => time / 1.03;

// The ratio of the read times of memory and of L1 that the case of its rounding gives: another one than the slide shows
const memoryRatio = /(?<![\d,])60(?![\d,])/.test(shownOn('Сколько ждать одно чтение: кэш и память')) ? 50 : 60;

// A time that a probe printed with a decimal point or with a decimal comma
const decimal = time => Number(time.replace(',', '.'));

// The reads of a pass of the cache ladder over an array of the given size in bytes: a pass makes as many full cycles
// over its 128-byte blocks as fit into 30 million reads
const ladderReads = bytes => bytes / 128 * Math.floor(30e6 / (bytes / 128));

// The record of the probe where a read of the 512 MB array takes twice as long: the time of a read follows from the
// doubled time of the pass
const slowerMemory = text => text.replace(/(512 MB +)([\d.,]+)( ms +)([\d.,]+)/, (match, size, ms, unit) => {
  const passed = (decimal(ms) * 2).toFixed(3);
  return `${size}${passed}${unit}${(passed * 1e6 / ladderReads(512 * 1024 ** 2)).toFixed(2)}`;
});

// Keeps the median read time of the four arrays that fit L1, because only the two extreme rows change.
// The row with the shortest read gets a quarter of its pass time,
// and the row with the longest read gets 2.45 ns per read, just below the limit of 2.5 ns of the generator.
const widerCachedReads = named('the extreme times of a read in L1 move apart', text => {
  const rows = ['16 KB', '32 KB', '64 KB', '128 KB']
    .map(size => text.match(new RegExp(`^ +${size} +([\\d.,]+) ms +[\\d.,]+ ns per read$`, 'm')))
    .map(([row, ms]) => ({ row, ms, reads: ladderReads(Number(row.match(/(\d+) KB/)[1]) * 1024) }))
    .toSorted((a, b) => decimal(a.ms) / a.reads - decimal(b.ms) / b.reads);
  // Both columns of a row are computed for one number of reads
  const timed = ({ row, ms, reads }, pass) => {
    const passed = pass(reads).toFixed(3);
    return row.replace(ms, () => passed).replace(/[\d.,]+( ns per read)$/, `${(passed * 1e6 / reads).toFixed(2)}$1`);
  };
  return text.replace(rows[0].row, () => timed(rows[0], () => decimal(rows[0].ms) / 4))
    .replace(rows.at(-1).row, () => timed(rows.at(-1), reads => 2.45 * reads / 1e6));
});
// Gives the 48 chains the pass time of the 32 chains plus 10 %.
// All the chains together make 6 million reads per pass, and the time of a read follows from the pass time.
const slowerMostChains = named('48 chains: the pass time of 32 chains + 10 %', text => {
  const passed = (decimal(text.match(/32 chains +([\d.,]+) ms/)[1]) * 1.1).toFixed(3);
  return text.replace(/(48 chains +)[\d.,]+( ms +)[\d.,]+/,
    (match, before, between) => `${before}${passed}${between}${(passed / 6).toFixed(2)}`);
});

// Gives the 4 chains the pass time of one chain divided by the speed-up, for the check of the given chart.
// Both make 6 million reads per pass, and the time of a read follows from the pass time.
const fasterFourChains = (speedup, chart) => named(`4 chains ${speedup} times as fast as one, chart ${chart}`, text => {
  const passed = (decimal(text.match(/ {2}1 chains +([\d.,]+) ms/)[1]) / speedup).toFixed(3);
  return text.replace(/( {2}4 chains +)[\d.,]+( ms +)[\d.,]+/,
    (match, before, between) => `${before}${passed}${between}${(passed / 6).toFixed(2)}`);
});

// Puts an array of 6400 MB, 52 428 800 blocks, in the place of the one of 64 MB in the cache ladder. The probe goes
// around such a chain once. The array gets the time per read of the one of 512 MB, the largest of the record, so the
// slide about the cache shows the same ratio. The second argument changes the printed time per read.
const longChain = (name, change) => named(`6400 MB: one turn of 52 428 800 reads, ${name}`, text => {
  const ns = decimal(text.match(/\n {2}512 MB +([\d.,]+) ms/)[1]) * 1e6 / ladderReads(512 * 1024 ** 2);
  return text.replace(/\n {2}64 MB .*/,
    `\n  6400 MB  ${(ns * 52.4288).toFixed(3)} ms  ${change(ns).toFixed(2)} ns per read`);
});

// Changes the metric of a JMH result: the function sets its score or its error, in the unit of the record
const noisy = (benchmark, params, change) => named(`${benchmark} ${Object.values(params).join(' ')} ${change.name}`,
  text => {
    const rows = JSON.parse(text);
    const { primaryMetric } = rows.find(row => row.benchmark.endsWith(`.${benchmark}`)
      && Object.entries(params).every(([name, value]) => row.params[name] === value));
    change(primaryMetric);
    return JSON.stringify(rows, null, 4);
  });

// Matches the two lines of a variant of BranchProbe up to and including one number of the second line.
// The second argument is a pattern of the second line before that number, and the group ends where the number starts.
const twoRuns = (variant, column) => new RegExp(
  `(${variant} +\\d+ iterations +\\d+ cycles +\\d+ branch misses\\n +${variant} +${column})\\d+`);

// Changes the rows of the two runs of a variant of BranchProbe
const branchRows = (variant, name, change) => named(`${variant}: ${name}`, text => {
  const rows = text.split('\n');
  const [first, second] = rows.flatMap((row, at) => (row.trim().startsWith(`${variant} `) ? [at] : []));
  [rows[first], rows[second]] = change(rows[first], rows[second]);
  return rows.join('\n');
});
// The second run makes three times the passes of the first one and not twice, and the estimates per element stay:
// each count grows by twice as much, and so does the number of iterations. The second run may count less than the first
// one, as both are separate processes. Both counts grow alike when the new one would fall below zero.
const threeTimesPasses = variant => branchRows(variant, 'the second run makes 3N passes', (first, second) => {
  const [counts, others] = [first, second].map(row => row.match(/\d+/g).map(Number));
  const grown = counts.map((count, i) => 2 * others[i] - count);
  const lift = grown.map(count => Math.max(0, -count));
  return [counts, grown].map((numbers, at) => {
    const lifted = numbers.map((count, i) => count + lift[i]);
    return [first, second][at].replace(/\d+/g, () => lifted.shift());
  });
});

// The record where the step 1 takes 15 % more time per number on 100 million longs than on 4000. The step 8 over 4000
// longs changes as much as the step 1, so the ratio of their vote stays.
const fasterInCache = named('the steps 1 and 8 over 4000 longs are faster', text => {
  const rows = JSON.parse(text);
  const metric = (step, size) => rows.find(row => row.benchmark.endsWith(`.${step}`)
    && row.params.size === size).primaryMetric;
  const factor = metric('stride1', '100000000').score / 100000000 * 4000 / 1.15 / metric('stride1', '4000').score;
  for (const step of ['stride1', 'stride8']) {
    scale(metric(step, '4000'), metric(step, '4000').score * factor);
  }
  return JSON.stringify(rows, null, 4);
});

// Reads the time per call from a record of results/jmh: the row of the benchmark with the given parameters
const score = (file, benchmark, params) => JSON.parse(readFileSync(join(root, `results/jmh/${file}.json`), 'utf8'))
  .find(row => row.benchmark.endsWith(`.${benchmark}`)
    && Object.entries(params).every(([name, value]) => row.params[name] === value))?.primaryMetric.score;

// Compare the call times of staticFinal and beanField at weight 3 for the array size shown on the slide
const weight3Ratio = score('TogglesBench', 'staticFinal', { weight: '3', size: '10000000' })
  / score('TogglesBench', 'beanField', { weight: '3', size: '10000000' });
const weight3Percent = Math.round(100 * (weight3Ratio - 1));
// Reduce the time of beanField so the increase is 1.46 percentage points above the rounded value in the notes.
// Rounding to tenths first would add two points instead of one.
const fasterField = named('staticFinal increase rounds down',
  time => time * weight3Ratio / (1 + (weight3Percent + 1.46) / 100));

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

// The file path must precede the command on the same error line.
// A period can end the sentence after the file path or the command.
const whole = name => `(?<=^|[\\s«"'(])${name.replaceAll('.', '\\.')}\\.?(?=[\\s»"'):,;]|$)`;
const recordAndCommand = (file, command) => `${whole(file)}.*${whole(command)}`;

// For a missing record the generator reports the command that writes it
const missingRecord = (file, command) => ({
  file,
  changes: null,
  expected: command,
  line: new RegExp(recordAndCommand(file, command)),
});

// If Node.js versions differ, the error must show the recorded version and the command to run
const otherNode = (file, command) => {
  const version = 'v0.0.1';
  return {
    file,
    // The version line starts with Node in v8-branch-log.txt but not in v8-node-version.txt
    changes: [[/^(Node )?v[\d.]+$/m, `$1${version}`]],
    expected: command,
    line: new RegExp(`${whole(command)}».*${whole(`Node ${version}`)}`),
  };
};

// A change is a pair of a text or a pattern and its replacement or a function of the whole text.
// A case may start from a fixed copy of the file and pass arguments to the generator.
// The generator must report the expected text. It must pass when the expected text is null.
// If a case sets line, one line of the generator's error output must match the pattern.
const cases = [
  { file: 'results/node/constant.txt', changes: [steady(after(/(литерал 0 в коде +)[\d.]+/, '99.00'))],
    expected: 'с нулём в коде проход быстрее, чем с параметром' },
  { file: 'results/live/toggle.txt', changes: [after(/(t= +3[.,]5 с +weight=0 +)[\d,.\u00a0\u202f]+/, '60,000.0'),
    after(/(t= +(?:9[.,]5|1\d[.,]\d) с +weight=0 +)[\d,.\u00a0\u202f]+/g, '9.7')],
    expected: 'есть медленное окно после второго переключения на вес 0' },
  { file: 'results/extra/cache-probe.txt',
    changes: [rowTimes('64 KB, 1 sum, xor inside the sum', '64 KB, 8 sums')],
    expected: 'в записи пробы с xor внутри суммы', args: ['16'] },
  { file: 'results/extra/cache-probe.txt',
    changes: [rowTimes('then a read at \\+64 B', 'then a read at \\+32 B')],
    expected: 'медленнее цепочки со вторым чтением через 32 байта в 1,2 раза' },
  { file: 'results/extra/stride-probe.txt', changes: [slowerSecondHalf],
    expected: 'времена чтения a[i + 8] и чтения a[i] различаются меньше чем в 1,1 раза' },
  // Both times stay close to the ones of the main record, so only the gain from the sort breaks a claim. The longer of
  // the two main times is the base, because the main record allows more time on the sorted data.
  { file: 'results/extra/BranchNoSuperWord.json',
    changes: [sortedAt(0.97, () => Math.max(...['false', 'true']
      .map(sorted => score('BranchBench', 'sumIfLarge', { size: '1000000', sorted }))))],
    expected: 'без векторизации сортировка не ускоряет' },
  { file: branches, changes: null, expected: 'Нет результатов в results/extra/branch-misses.txt', args: ['08'],
    intact: 'slides/charts/08-branch-predictor.svg' },
  { file: branches, changes: [after(twoRuns('branch-random', '\\d+ iterations +\\d+ cycles +'), '1')],
    expected: 'от 0,40 до 0,55 на элемент' },
  ...['branch-random', 'branch-sorted', 'cmov-random', 'cmov-sorted'].map(variant => ({ file: branches,
    changes: [threeTimesPasses(variant)],
    expected: `У варианта «${variant}» в записи branch-misses нужны два запуска: с N и с 2N проходов. Итераций в`
      + ' записи: 2000000000, 6000000000' })),
  { file: branches,
    changes: [branchRows('branch-random', 'the runs change places', (first, second) => [second, first])],
    expected: 'нужны два запуска: с N и с 2N проходов. Итераций в записи: 4000000000, 2000000000' },
  // The right words stand on another slide
  { file: slides, changes: [['показаний за 2N и N проходов', 'показаний за 3N и N проходов'],
    lineOn('Процессор угадывает переход по истории', 'Разность показаний за 2N и N проходов')],
    expected: 'на слайде «Цикл с переходом и цикл с cmov в тактах» есть слова «показаний за 2N и N проходов»' },
  // The title of that slide stands right after the line that separates the slides
  { file: slides, changes: [[/(\n---\n)\n(<!-- _class: cpu -->\n)\n(## Цикл с переходом и цикл с cmov в тактах\n)/,
    '$1$3\n$2']], expected: null },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/(delete +в режиме словаря )500/, '$10']],
    expected: 'в режиме словаря все 500 объектов после delete и только они', args: ['24'] },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/(delete [^\n]*из них без b )500/, '$10']],
    expected: 'в режиме словаря все 500 объектов после delete и только они', args: ['24'] },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/(все поля заданы сразу [^\n]*всего без b )0/, '$11']],
    expected: 'в режиме словаря все 500 объектов после delete и только они', args: ['24'] },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/(delete [^\n]*всего без b )500/, '$1600']],
    expected: 'в режиме словаря все 500 объектов после delete и только они', args: ['24'] },
  { file: 'results/extra/howto-jol.txt', changes: [after(/(Instance size: )\d+/, '32')],
    expected: '«32 байта» (нужно' },
  { file: 'results/extra/asm-stride1.s', fixture: 'tests/fixtures/asm-stride1.s',
    changes: [['ldr w29, [x1, #0x10]', 'ldr w29, [x2, #0x10]']],
    expected: 'в x1». Значения: x2#0x10' },
  { file: 'results/extra/asm-sum-xor-outside.s', fixture: 'tests/fixtures/asm-sum-xor-outside.s',
    changes: [['ldr x2, [x15, #0x78]', 'ldr x2, [x1, #0x78]']],
    expected: 'маска в циклах с xor прочитана из поля класса CacheProbe' },
  // The way back from the end of the outer loop to the inner one loads the mask from the array
  { file: 'results/extra/asm-sum-xor-outside.s', fixture: 'tests/fixtures/asm-sum-xor-outside.s',
    changes: [['+0x134: cmp w11, w13', '+0x132: ldr x2, [x14, #0x10]\n+0x134: cmp w11, w13']],
    expected: 'регистр x2 пишет и код, откуда путь ведёт назад, к +0xc0' },
  // The end of the outer loop moves the array that the inner one reads from the register of the argument
  { file: 'results/extra/asm-sum-pair.s',
    changes: [['+0x108: b.lt #+0x84', '+0x106: add x1, x1, #8\n+0x108: b.lt #+0x84']],
    expected: 'регистр x1 пишет и код, откуда путь ведёт назад, к +0x' },
  // A load of a pair writes the mask again before the loop
  { file: 'results/extra/asm-sum-xor-outside.s', fixture: 'tests/fixtures/asm-sum-xor-outside.s',
    changes: [['+0x50: sub x12, x12, #1\n+0x54: ldr x2, [x15, #0x78]',
      '+0x50: ldr x2, [x15, #0x78]\n+0x54: ldnp x16, x2, [x1, #0x10]']],
    expected: 'регистр x2 до цикла записан несколько раз' },
  { file: 'results/extra/asm-stride1.s', fixture: 'tests/fixtures/asm-stride1.s',
    changes: [['ldr w29, [x1, #0x10]', 'ldr w29, [x1, #16]']], expected: null },
  { file: 'README.md', changes: [['разные формы объектов»', 'равные формы объектов»']],
    expected: 'Документы называют слайды, которых нет' },
  ...['AUTHORING.md', 'ANSWERS.md'].map(file => ({ file, changes: [quoteUnknownSlide], expected: UNKNOWN_SLIDE })),
  { file: 'ANSWERS.md', changes: [quoteUnknownSecondSlide], expected: UNKNOWN_SLIDE },
  { file: slides,
    changes: [otherNumber(/(<td>cmov \(по умолчанию\)<\/td><td>случайные<\/td><td>меньше 0,001<\/td><td>)(\d,\d)/)],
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
  // The next line continues the text of the option
  { file: slides, changes: [['- **D** В миллионы раз\n', '- **D** В миллионы раз\n  медленнее\n']],
    expected: 'строка после варианта ответа продолжает его: «  медленнее»' },
  { file: slides, changes: [['<div class="answer">Ответ: C</div>',
    '<div class="answer">Ответ: C</div>\n<div class="answer">Ответ: B</div>']],
    expected: 'каждый слайд результата называет один ответ' },
  { file: slides, changes: [['<div class="answer">Ответ: C</div>',
    '<div class="answer">Ответ: C</div>\n<div class=\'answer\'>Ответ: B</div>']],
    expected: 'каждый слайд результата называет один ответ' },
  { file: slides, changes: [['<div class="answer">Ответ: C</div>',
    '<div class="answer">Ответ: C</div>\n<div class = answer>Ответ: B</div>']],
    expected: 'каждый слайд результата называет один ответ' },
  { file: slides, changes: [['<div class="answer">Ответ: C</div>',
    '<div class="answer">Ответ: C</div>\n<div class=\n"answer">Ответ: B</div>']],
    expected: 'каждый слайд результата называет один ответ' },
  { file: slides, changes: [['<div class="answer">Ответ: C</div>',
    '<div class="answer">Ответ: C</div>\n<div CLASS="answer">Ответ: B</div>']],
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
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/(не задано сразу +в режиме словаря )0/, '$1500']],
    expected: 'в режиме словаря все 500 объектов после delete и только они', args: ['24'] },
  { file: 'results/extra/howto-node-dictionary.txt',
    changes: [[/(не задано сразу +в режиме словаря )0( из 1000, из них без b )0/, '$1500$2500']],
    expected: 'в режиме словаря все 500 объектов после delete и только они', args: ['24'] },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/(не задано сразу [^\n]*всего без b )500/, '$10']],
    expected: 'в режиме словаря все 500 объектов после delete и только они', args: ['24'] },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/(не задано сразу [^\n]*), всего без b 500/, '$1']],
    expected: 'всего без b N», есть «поле не задано сразу', args: ['24'] },
  // In doubles 0.74 * 1.5 is 1.1099999999999999, so the check 1.11 > 0.74 * 1.5 wrongly passes
  { file: 'results/node/shapes-real.txt',
    changes: [realTimes(
      'time after delete = 1.5 × time with all fields', { whole: '0.74', created: '0.50', deleted: '1.11' })],
    expected: 'после delete время обхода выросло более чем в 1,5 раза', args: ['24'] },
  { file: 'results/node/shapes-real.txt',
    changes: [realTimes(
      'time after delete = 1.5 × time without b from creation', { whole: '0.50', created: '0.74', deleted: '1.11' })],
    expected: 'время обхода после delete превышает 150 % времени обхода массива, где половину объектов создали без b',
    args: ['24'] },
  { file: 'results/node/shapes-real.txt', changes: [createdWithoutAsAfterDelete],
    expected: 'время обхода после delete превышает 150 % времени обхода массива, где половину объектов создали без b',
    args: ['24'] },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/^Node v[\d.]+$/m, 'Node v0.0.1']],
    expected: 'режим словаря проверен той же версией Node.js, что и замеры». Значения: в записи опыта Node v0.0.1,'
      + ` в основном замере ${measuredNode}`,
    args: ['24'] },
  { file: young, changes: [[/(умолчанию +в молодом поколении после сортировки )0/, '$110000']],
    expected: 'после сортировки и после сборки: с настройками по умолчанию ни одного', args: ['21'] },
  { file: young,
    changes: [[/(semi-space 512 МБ +в молодом поколении после сортировки \d+ из 10000), после сборки \d+ из 10000/,
      '$1']],
    expected: 'после сборки N из 10000», есть «semi-space 512 МБ',
    line: new RegExp(recordAndCommand(young, 'make record-howto')) },
  { file: young, changes: [[/^semi-space 512 МБ[^\n]*\n/m, '']],
    expected: 'после сборки N из 10000». Перезапишите: make record-howto',
    line: new RegExp(recordAndCommand(young, 'make record-howto')) },
  { file: young, changes: [[/(semi-space 512 МБ +в молодом поколении после сортировки )\d+/, '$19899']],
    expected: 'ни одного, с большим молодым поколением не меньше 99 %', args: ['21'] },
  { file: young, changes: [[/(semi-space 512 МБ [^\n]*после сборки )\d+/, '$19899']],
    expected: 'ни одного, с большим молодым поколением не меньше 99 %', args: ['21'] },
  { file: young, changes: [youngAtThreshold], expected: null, args: ['21'] },
  // The notes name the count before the collection, and the record holds the count after it on the same line
  { file: young, changes: [otherNumber(/(semi-space 512 МБ +в молодом поколении после сортировки )(\d+)/)],
    expected: noted },
  { file: young, changes: [[/^Node v[\d.]+$/m, 'Node v0.0.1']],
    expected: 'молодое поколение проверено той же версией Node.js', args: ['21'] },
  // The record of node/locality.js comes from another size of the young generation than the slide names
  { file: 'results/node/locality.txt',
    changes: [['--min-semi-space-size=512 --max-semi-space-size=512',
      '--min-semi-space-size=768 --max-semi-space-size=768']],
    expected: 'в опыте Node.js у большого молодого поколения semi-space 512 МБ', args: ['21'] },
  { file: 'results/extra/howto-node-ic.txt', changes: [['  arr[i].x: P -> N', '  arr[i].x: P -> P']],
    expected: 'на пятой форме становится мегаморфным', args: ['19'] },
  // The records of Node.js come from arrays of another size than the charts name
  { file: 'results/node/shapes.txt', changes: [['у 1000 объектов', 'у 2000 объектов']],
    expected: 'в замере складывают значения поля x у 1000 объектов', args: ['19'] },
  { file: 'results/node/branch.txt', changes: [['1 млн чисел', '2 млн чисел']],
    expected: 'в опыте Node.js 1 млн чисел', args: ['20'] },
  // The control with the raised limit of V8
  { file: 'results/extra/howto-node-ic.txt', changes: [raisedStates(5, 'last state megamorphic', lastEntering('N'))],
    expected: raisedFive, args: ['19'] },
  { file: 'results/extra/howto-node-ic.txt', changes: [raisedStates(5, 'no last state', withoutLast)],
    expected: raisedFive, args: ['19'] },
  { file: 'results/extra/howto-node-ic.txt', changes: [raisedStates(5, 'last state twice', lastTwice)],
    expected: raisedFive, args: ['19'] },
  { file: 'results/extra/howto-node-ic.txt', changes: [raisedStates(6, 'last state polymorphic', lastEntering('P'))],
    expected: raisedSix, args: ['19'] },
  { file: 'results/extra/howto-node-ic.txt', changes: [raisedStates(6, 'megamorphic earlier', megamorphicEarlier)],
    expected: raisedSix, args: ['19'] },
  { file: 'results/extra/howto-node-ic.txt', changes: [raisedStates(6, 'no last state', withoutLast)],
    expected: raisedSix, args: ['19'] },
  { file: 'results/extra/howto-node-ic.txt', changes: [raisedStates(6, 'last state twice', lastTwice)],
    expected: raisedSix, args: ['19'] },
  // The heading of a run names the flag with its value: the record of a run with another limit is another section
  { file: loadSites, changes: [[/(\nформ объектов: 5, --[^=\n]+=)(\d+)(\n)/, nextNumber]], expected: raisedHeading,
    line: new RegExp(`${whole(raisedHeading)}.*${recordAndCommand(loadSites, 'make record-howto')}`), args: ['19'] },
  // A line of a record of Node.js holds the median of the series after the best time
  { file: 'results/node/constant.txt', changes: [[/(литерал 0 в коде +[\d.]+ мс) +медиана [\d.]+/, '$1']],
    expected: 'строк «литерал 0 в коде» с лучшим временем и медианой' },
  { file: 'results/extra/v8-branch-log.txt', changes: [[/(отсортированный, с if +[\d.]+ мс) +медиана [\d.]+/, '$1']],
    expected: 'сортировка ускорила цикл с переходом больше чем вдвое' },
  // The median of a series may exceed the best time by 15 % and not by more.
  // With the median at the bound the generator passes and takes the best time for the slides.
  // Above the bound its message names the command for the script and the series with its section.
  { file: 'results/node/constant.txt',
    changes: [medianBy('literal zero: median at 15 % bound', literalZero, atBound)], expected: null },
  { file: 'results/node/constant.txt',
    changes: [medianBy('literal zero: median 0.0001 ms above 15 % bound', literalZero, aboveBound)],
    expected: 'make measure-node NODE_SCRIPTS=constant' },
  { file: 'results/node/shapes.txt',
    changes: [medianBy('raised limit, 5 shapes: median 0.0001 ns above 15 % bound', raisedFiveShapes, aboveBound)],
    expected: 'в серии «форм объектов: 5» раздела «С флагом' },
  // The record of node/stride.js holds the medians on a line of their own
  { file: 'results/node/stride.txt', changes: [strideMedianAbove(16)],
    expected: 'make measure-node NODE_SCRIPTS=stride' },
  { file: 'results/node/stride.txt', changes: [strideMedianAbove(32)], expected: '«100 млн чисел, шаг 32»' },
  { file: 'results/node/stride.txt', changes: [[/^медианы, 100 млн чисел/m, 'медианы,  100 млн чисел']],
    expected: 'Нет строки «медианы, 100 млн чисел»' },
  { file: 'results/node/stride.txt', changes: [[/^(медианы, 100 млн чисел, мс:.*?)шаг 16: [\d.]+ +/m, '$1']],
    expected: 'В строке «медианы, 100 млн чисел» значений «шаг 16»: 0' },
  { file: 'results/node/shapes.txt', changes: [shapesTime({ of: 4, from: 1, times: 0.9 })],
    expected: 'с 4 формами обход дольше, чем с одной', args: ['19'] },
  { file: 'results/node/shapes.txt', changes: [shapesTime({ of: 4, from: 5, times: 0.7 })],
    expected: 'при переходе от 4 форм к 5 время обхода превышает 150 % исходного', args: ['19'] },
  { file: 'results/node/shapes.txt',
    changes: [shapesTimes('raised limit: time[5] = 0.5 × default time[4]', [...plainShapes, ['raised', 5, '0.50']])],
    expected: 'время на объект при 5 формах и пороге V8 в 5 форм отличается от времени при 4 формах' },
  { file: 'results/node/shapes.txt',
    changes: [shapesTimes('raised limit: time[5] = 1.15 × default time[4]', [...plainShapes, ['raised', 5, '1.15']])],
    expected: 'время на объект при 5 формах и пороге V8 в 5 форм отличается от времени при 4 формах',
    intact: 'slides/charts/19-node-shapes.svg' },
  // The times of four and of five shapes differ, so the case shows that the jump to six shapes is measured from five
  { file: 'results/node/shapes.txt',
    changes: [shapesTimes('raised limit: time[6] = 1.5 × time[5]',
      [...plainShapes, ['raised', 5, '1.10'], ['raised', 6, '1.65']])],
    expected: 'с порогом V8 в 5 форм при переходе от 5 форм к 6 время на объект превышает 150 % исходного',
    intact: 'slides/charts/19-node-shapes.svg' },
  { file: 'results/node/shapes.txt', changes: [[/\nС флагом[\s\S]*$/, '\n']],
    expected: 'нет раздела «С флагом --max-valid-polymorphic-map-count=5»' },
  { file: 'results/node/shapes.txt', changes: [shapesTime({ of: 8, from: 5, times: 1.2 })],
    expected: 'при переходе от 5 форм к 8 время обхода меняется меньше чем на 10 %', args: ['19'] },
  { file: 'results/extra/howto-node-ic.txt', changes: [[/^Node v[\d.]+$/m, 'Node v0.0.1']],
    expected: 'состояния места чтения записаны той же версией Node.js', args: ['19'] },
  { file: 'results/jmh/LocalityBench.json',
    changes: [retimed('sumIfLargeBranchy', { order: 'SORTED_THEN_YOUNG_GC', size: '10000000' }, halfOfAllocation)],
    expected: 'обход в порядке добавления более чем втрое дольше обхода после сортировки', args: ['11'] },
  // After the sort the long[] takes 4 % longer, while the notes say that the sort did not slow it down
  { file: 'results/jmh/LocalityBench.json', changes: [sortedArraySlower],
    expected: 'после сортировки обход long[] занимает меньше 102 % времени до сортировки', args: ['09'] },
  // One case changes the measured ratio for 10,000 objects. The other changes the ratio in the speaker notes.
  { file: 'results/jmh/LocalityBench.json', changes: [retimed('sum', { order: 'SORTED', size: '10000' }, slower)],
    expected: noted },
  { file: 'slides/slides.md', changes: [otherNotedRatio], expected: noted },
  // The generator flags extra numbers on slides with and without entries in numbered
  { file: slides, changes: [lineOn(takeaway, 'Проверка: 771 мс')], expected: extraOn(takeaway, added('771 мс')) },
  { file: slides, changes: [lineOn(mixSlide, 'Проверка: 772 мс')], expected: extraOn(mixSlide, added('772 мс')) },
  // The generator lists distinct values separately and reports how many times each occurs
  { file: slides, changes: [lineOn(takeaway, 'Проверка: 773 мс и 774 нс')],
    expected: extraOn(takeaway, added('773 мс'), added('774 нс')) },
  { file: slides, changes: [lineOn(takeaway, 'Проверка: 775 мс и 775 мс')],
    expected: extraOn(takeaway, counted('775 мс', { asked: 0, shown: 2 })) },
  // The generator rejects a repeated time, the time on another slide and the time with another unit
  { file: slides, changes: [mixTimeOn(mixSlide)],
    expected: extraOn(mixSlide, counted(mixTime, { asked: 1, shown: 2 })) },
  { file: slides, changes: [mixTimeOn(takeaway)], expected: extraOn(takeaway, added(mixTime)) },
  { file: slides, changes: [mixTimeOn(mixSlide, mixTimeInNs)], expected: extraOn(mixSlide, added(mixTimeInNs)) },
  // The generator reports the old time as missing and the new time as extra
  { file: slides, changes: [mixTimeReplaced],
    expected: `${lacks(mixSlide)}: ${counted(mixTime, { asked: 1, shown: 0 })}.` },
  { file: slides, changes: [mixTimeReplaced], expected: extraOn(mixSlide, added('783 мс')) },
  // The generator reports every slide with an extra number
  { file: slides, changes: onTwoSlides, expected: extraOn(takeaway, added('791 мс')) },
  { file: slides, changes: onTwoSlides, expected: extraOn(mixSlide, added('792 мс')) },
  // The generator flags extra numbers in a poll question and in an option copied to another slide
  { file: slides, changes: [lineOn(staticQuestion, 'Проверка: 776 мс')],
    expected: extraOn(staticQuestion, added('776 мс')) },
  { file: slides, changes: [optionOnTakeaway],
    expected: extraOn(takeaway, added(staticOption?.match(/\d+ раза?/)?.[0])) },
  // The generator checks a question and an answer from different polls. Neither slide appears in numbered.
  { file: slides, changes: [lineOn(plainQuestion, 'Проверка: 793 мс')],
    expected: extraOn(plainQuestion, added('793 мс')) },
  { file: slides, changes: [afterAnswer('Проверка: 794 мс')], expected: extraOn(answerSlide, added('794 мс')) },
  // The generator accepts a different factor for option C when D remains the sole match
  { file: slides, changes: [onSlide(staticQuestion, /(\*\*C\*\* В )(\d+)( раз)/, nextNumber)], expected: null },
  // The generator skips list markers, link targets and addresses but counts numbers beside them
  { file: slides, changes: [onSlide(mixSlide, /^(1\) )/m, '$1(из 777) ')], expected: extraOn(mixSlide, added('777')) },
  { file: slides, changes: [lineOn(takeaway, '10. Проверка')], expected: null },
  { file: slides, changes: [afterPicture(' 778 мс')], expected: extraOn(pictureSlide, added('778 мс')) },
  { file: slides, changes: [afterPicture(' проверка')], expected: null },
  { file: slides, changes: [lineOn(takeaway, '[Java](results/2024/a.txt) — 796 мс, [Node.js](results/2025/b.txt)')],
    expected: extraOn(takeaway, added('796 мс')) },
  { file: slides, changes: [lineOn(takeaway, '[Запись](results/run.txt "Результаты 2024")')], expected: null },
  { file: slides, changes: [lineOn(takeaway, '[779 мс](results/run.txt)')],
    expected: extraOn(takeaway, added('779 мс')) },
  { file: slides, changes: [lineOn(takeaway, 'См. https://example.org/v2 и 781 мс')],
    expected: extraOn(takeaway, added('781 мс')) },
  { file: slides, changes: [lineOn(takeaway, 'См. https://example.org/2024/ и https://example.org/2025/')],
    expected: null },
  { file: slides, changes: [lineOn(takeaway, 'См. http://example.org/2024/')], expected: null },
  { file: slides, changes: [lineOn(takeaway, '<a href="https://example.org/">782 мс</a>')],
    expected: extraOn(takeaway, added('782 мс')) },
  { file: slides, changes: [lineOn(takeaway, "<a href='https://example.org/'>795 мс</a>")],
    expected: extraOn(takeaway, added('795 мс')) },
  { file: slides, changes: [lineOn(takeaway, 'https://example.org/<br>784 мс')],
    expected: extraOn(takeaway, added('784 мс')) },
  // A link target ends with its line, and an address in inline code does not hide the number after it
  { file: slides, changes: [lineOn(takeaway, '[Запись](results/run.txt\n(780 мс)')],
    expected: extraOn(takeaway, added('780 мс')) },
  { file: slides, changes: [lineOn(takeaway, 'Адрес `https://example.org/`: 785 мс на `fetch`')],
    expected: extraOn(takeaway, added('785 мс')) },
  // The generator accepts either decimal separator and ignores version numbers with three parts
  { file: slides, changes: [lineOn(takeaway, '2.5 мс и 0.42 мс')],
    expected: extraOn(takeaway, added('2,5 мс'), added('0,42 мс')) },
  { file: 'charts/build.mjs', changes: [["    'JEP 500',\n", "    'JEP 500.5',\n"]],
    expected: `${lacks('Что JIT считает константой')}: ${counted('500,5', { asked: 1, shown: 0 })}.` },
  { file: slides, changes: [lineOn(takeaway, 'Node 26.15.0')], expected: null },
  // The generator ignores a number inside a template literal in a fenced code block
  { file: slides, changes: [lineOn(takeaway, '```js\nconst s = `786 мс`;\n```')], expected: null },
  // The generator ignores a number in the front matter
  { file: slides, changes: [['\nmarp: true\n', '\nmarp: true\ndescription: 2026\n']], expected: null },
  // The generator checks the first slide
  { file: slides, changes: [yearOnFirstSlide],
    expected: `на слайде с первой строкой «${talkHeading}» лишние числа: ${added('2026')}.` },
  // The generator rejects an unknown numeric heading and an extra measurement after the act number
  { file: slides, changes: [onSlide(takeaway, heading(takeaway), '$&: 787 мс')],
    expected: `неизвестен заголовок с числом «${takeaway}: 787 мс»` },
  { file: slides, changes: [onSlide(takeaway, heading(takeaway), '$&: 0.5 мс')],
    expected: `неизвестен заголовок с числом «${takeaway}: 0.5 мс»` },
  { file: slides, changes: [actWith('788 мс')],
    expected: `на слайде с первой строкой «${actHeading} и 788 мс» лишние числа: ${added('788 мс')}.` },
  // A numeric heading does not hide an extra number in the body of its slide
  { file: slides, changes: [lineOn(takeaway, 'Проверка: 790 мс'), onSlide(takeaway, heading(takeaway), '$&: 789 мс')],
    expected: `лишние числа: ${added('790 мс')}.` },
  { file: toplevel, changes: [toplevelTimes(1, atTop, bestFirst(1, 1.1), 'spread at 10 %')],
    expected: spreadsAtTop(1) },
  { file: toplevel, changes: [toplevelTimes(5, atTop, bestLast(1, 1.1), 'spread at 10 %')], expected: spreadsAtTop(5) },
  { file: toplevel, changes: [toplevelTimes(1, withFlag, bestFirst(3, 3.15), 'spread at 5 %')],
    expected: steadyWithFlag(1) },
  { file: toplevel, changes: [toplevelTimes(5, withFlag, bestLast(3, 3.15), 'spread at 5 %')],
    expected: steadyWithFlag(5) },
  { file: toplevel, changes: [toplevelTimes(1, inFunction, bestFirst(3, 3.15), 'spread at 5 %')],
    expected: steadyInFunction(1) },
  { file: toplevel, changes: [toplevelTimes(5, inFunction, bestLast(3, 3.15), 'spread at 5 %')],
    expected: steadyInFunction(5) },
  { file: toplevel, changes: [toplevelTimes(1, atTop, bestFirst(1, 1.11), 'spread at 11 %')], expected: null },
  { file: toplevel, changes: [toplevelTimes(1, withFlag, bestFirst(1, 1.04), 'spread at 4 %')], expected: null },
  { file: toplevel, changes: [toplevelTimes(1, inFunction, bestFirst(1, 1.04), 'spread at 4 %')], expected: null },
  { file: toplevel, changes: [toplevelTimes(1, inFunction, runs(Array(8).fill(1)), '8 runs')],
    expected: seriesFound(1, 2) },
  { file: toplevel, changes: [toplevelTimes(5, inFunction, runs(Array(10).fill(1)), '10 runs')],
    expected: seriesFound(5, 2) },
  { file: toplevel, changes: [['форм объектов: 5\n', 'форм объектов: 6\n']], expected: seriesFound(5, 0) },
  { file: toplevel, changes: [[/^Node v[\d.]+/, 'Node v1.0.0']],
    expected: 'версия Node.js в записи make record-node-toplevel совпадает с версией основного замера' },
  // Each case changes one sumIfLarge time in the JMH record or the speaker notes
  ...['ALLOCATION', 'SORTED', 'SORTED_THEN_YOUNG_GC'].map(order => ({ file: 'results/jmh/LocalityBench.json',
    changes: [retimed('sumIfLarge', { order, size: '10000000' }, slower)], expected: noted })),
  ...[/(по умолчанию обход занял )(\d+(?:,\d+)?)/, /^()(\d+(?:,\d+)?)(?= мс после сортировки и )/m,
    /(мс после сортировки и )(\d+(?:,\d+)?)(?= мс после сортировки и сборки мусора)/]
    .map(pattern => ({ file: slides, changes: [otherNumber(pattern, { notes: true })], expected: noted })),
  // Each case changes one bytecode offset of the frame states in the speaker notes or in the record
  ...[/(команда BitwiseAndSmi стоит по смещению )(\d+)/, /(команда Inc — по смещению )(\d+)/]
    .map(pattern => ({ file: slides, changes: [otherNumber(pattern, { notes: true })], expected: noted })),
  ...['BitwiseAndSmi', 'Inc'].map(command => ({ file: frameStates, changes: [offsetMoved(command)], expected: noted })),
  // The large array: the times for strides 4 and 8, then both limits on the speedup from stride 1 to stride 2
  { file: slides, changes: [onSlide('Шаг 1 и шаг 8 на 100 млн чисел', /(одинаково: [\d,]*)(\d)( и )/, nextDigit)],
    expected: lacks('Шаг 1 и шаг 8 на 100 млн чисел') },
  { file: slides,
    changes: [onSlide('Шаг 1 и шаг 8 на 100 млн чисел', /(одинаково: [\d,]+ и [\d,]*)(\d)( мс)/, nextDigit)],
    expected: lacks('Шаг 1 и шаг 8 на 100 млн чисел') },
  { file: 'results/jmh/StrideBench.json', changes: [secondStrideGain(1.79)],
    expected: 'на 100 млн чисел шаг 2 быстрее шага 1 больше чем в 1,8 раза и меньше чем в 2,2 раза' },
  { file: 'results/jmh/StrideBench.json', changes: [secondStrideGain(2.21)],
    expected: 'на 100 млн чисел шаг 2 быстрее шага 1 больше чем в 1,8 раза и меньше чем в 2,2 раза' },
  { file: 'results/jmh/StrideBench.json', changes: [retimed('stride4', { size: '100000000' }, nearStepEight)],
    expected: 'на 100 млн чисел времена шагов 4 и 8 различаются меньше чем на 5 %' },
  { file: 'results/jmh/StrideBench.json', changes: [retimed('stride16', { size: '100000000' }, belowStepEight)],
    // The record holds microseconds, and the message gives milliseconds
    expected: `время шага 16 превышает время шага 8 более чем в 1,15 раза». Значения: `
      + `${sixDigits(belowStepEight() / 1e3)}, ` },
  { file: 'results/jmh/StrideBench.json', changes: [retimed('stride16', { size: '100000000' }, nearStepEight)],
    expected: 'время шага 16 превышает время шага 8 более чем в 1,15 раза' },
  // The checks of the charts 07 and 20 must refuse a gain of 3 % from the sorted data
  { file: 'results/jmh/BranchBench.json', changes: [sortedAt(0.97)],
    expected: 'по умолчанию сортировка не ускоряет цикл больше чем на 2 %', args: ['07'] },
  { file: 'results/jmh/BranchBench.json', changes: [sortedAt(0.97)],
    expected: 'в Java сортировка не ускоряет цикл больше чем на 2 %', args: ['20'] },
  { file: 'results/live/jit.txt', changes: [laterLastReset],
    // The message gives pairs of times since the first reset and since the first switch, so it starts with two zeros
    expected: 'от первой смены различаются меньше чем на полсекунды». Значения: 0, 0, ', args: ['05'],
    intact: 'slides/charts/05-live-toggle.svg' },
  // The two logs count the time from different moments, so a common shift of the JIT log is fine
  { file: 'results/live/jit.txt', changes: [allLinesLater], expected: null, args: ['05'] },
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
  // A mark of a listing without the space after <!-- keeps its block in the check, and the message shows this mark,
  // the last one before an armasm block
  { file: slides, changes: [[/([^]*)<!-- listing: (\S+ -->\n```armasm\n)/, '$1<!--listing: $2']],
    expected: 'Пометка listing пишется как <!-- listing: путь -->', line: /В строке \d+ стоит «<!--listing: \S+ -->»/ },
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
    expected: trustClaim },
  // The main loop moves its counter with adds, which sets flags, and then also loses both multiplications
  { file: 'results/extra/asm-trust-double.s', changes: [[/: add (w\d+), \1, #2$/m, ': adds $1, $1, #2']],
    expected: trustClaim },
  { file: 'results/extra/asm-trust-double.s', changes: [[/: add (w\d+), \1, #2$/m, ': adds $1, $1, #2'],
    ...Array(2).fill([/(fmul [^\n]*\n[^]*?)fmul (d\d+), d\d+, (d\d+)/, '$1fmov $2, $3'])],
    expected: trustClaim },
  // The second multiplication of the main loop takes the sum instead of its own element
  { file: 'results/extra/asm-trust-double.s', changes: [['+0x11c: fmul d18, d18, d16', '+0x11c: fmul d18, d17, d16']],
    expected: trustClaim },
  // A jump on the hash of the second element skips its multiplication
  { file: 'results/extra/asm-trust-double.s',
    changes: [['+0x11c: fmul d18, d18, d16', '+0x11a: cbz x10, #+0x120\n+0x11c: fmul d18, d18, d16']],
    expected: trustClaim },
  // The second read of the main loop takes the element of the first one
  { file: 'results/extra/asm-trust-double.s',
    changes: [['+0xd0: ldr x10, [x10, #0x18]', '+0xd0: ldr x10, [x10, #0x10]']], expected: trustClaim },
  // After movi and before the loops an instruction overwrites the zero as the second register of ldp, as the whole
  // vector register or on one way only
  { file: 'results/extra/asm-trust-double.s', changes: [['+0x38: cbz', '+0x36: ldp d19, d16, [sp, #0x10]\n+0x38: cbz']],
    expected: trustClaim },
  { file: 'results/extra/asm-trust-double.s', changes: [['+0x38: cbz', '+0x36: ldr q16, [sp, #0x10]\n+0x38: cbz']],
    expected: trustClaim },
  { file: 'results/extra/asm-trust-double.s', changes: [['+0x90: mov w16, #1', '+0x90: fmov d16, #1.0']],
    expected: trustClaim },
  // On one way to the second fmul the register of the element gets the zero instead
  { file: 'results/extra/asm-trust-double.s',
    changes: [['+0x110: fmul d17, d17, d16',
      '+0x10d: cbz x10, #+0x110\n+0x10e: fmov d17, d16\n+0x110: fmul d17, d17, d16']],
    expected: trustClaim },
  // After movi a move writes the lower lane of the zero register
  { file: 'results/extra/asm-trust-double.s', changes: [['+0x38: cbz', '+0x36: mov v16.d[0], x1\n+0x38: cbz']],
    expected: trustClaim },
  // The main loop moves the counter of the address by one element and another register by one, and multiplies two
  { file: 'results/extra/asm-trust-double.s',
    changes: [['+0x120: add w16, w16, #2', '+0x120: add w16, w16, #1\n+0x122: add w9, w9, #1']], expected: trustClaim },
  // The second multiplication of the listing, in the main loop, gives way to a move of the zero
  { file: 'results/extra/asm-trust-double.s',
    changes: [[/(fmul [^\n]*\n[^]*?)fmul (d\d+), d\d+, (d\d+)/, '$1fmov $2, $3']],
    expected: 'в staticFinalDouble умножение на константу 0.0 осталось в цикле: в каждом цикле по массиву' },
  ...[
    ['make record-howto', 'howto-jol.txt', 'howto-node-deopt.txt', 'howto-node-dictionary.txt', 'howto-node-ic.txt',
      'howto-node-young.txt'],
    ['make record-node-branch-asm', 'v8-branch-log.txt'],
    ['make record-node-toplevel', 'v8-toplevel.txt'],
    ['make record-node-asm', 'v8-frame-states.txt', 'v8-node-version.txt', 'v8-trace-opt.txt'],
    ['make record-asm', 'asm-sum-four.s', 'asm-sum-one.s', 'asm-sums-log.txt'],
    ['make measure', 'l1d-misses.txt'],
  ].flatMap(([command, ...names]) => names.map(name => missingRecord(`results/extra/${name}`, command))),
  // Three changes to the zeroAndStore listing: a multiplication in the loop, a word load in the loop
  // and no jumps, which leaves no loop
  { file: storeListing, changes: [[/adds (w\d+), (w\d+), #0x1 \(1\)/g, 'mul $1, $2, $2']], expected: noWorkWithStore },
  { file: storeListing, changes: [[/ldurb w(\d+), \[x\d+, #-?\d+\]/g, 'ldr w$1, [x5, x6]']],
    expected: noWorkWithStore },
  { file: storeListing, changes: [[/\b(?:b|cbz|cbnz|tbz|tbnz|b\.\w+) .*$/gm, 'nop']], expected: noWorkWithStore },
  // A part of a turn of the loop after the method multiplies or reads an element, in the zeroAndStore listing and in
  // the emptyLoop one
  ...['mul w6, w5, w5', 'ldr w6, [x5, x6, lsl #2]'].map(work => ({ file: storeListing,
    changes: [['+0x170: ldurb w9, [x26, #-207]', '+0x170: ldurb w9, [x26, #-207]\n+0x172: b #+0x2d8'],
      ['+0x2d4: bl #+0x288', `+0x2d4: bl #+0x288\n+0x2d8: ${work}\n+0x2dc: b #+0x174`]],
    expected: noWorkWithStore })),
  // The main loop of zeroAndStore leaves for a loop over the rest of the array, which b closes and which multiplies
  { file: storeListing,
    changes: [['+0x100: b.ge #+0x17c', '+0x100: b.ge #+0x2dc'],
      ['+0x2d4: bl #+0x288', '+0x2d4: bl #+0x288\n+0x2d8: b #+0x288\n+0x2dc: cmp w5, w3\n+0x2e0: b.ge #+0x2f0\n'
        + '+0x2e4: mul w6, w5, w5\n+0x2e8: add w5, w5, #0x1 (1)\n+0x2ec: b #+0x2dc\n+0x2f0: b #+0x17c']],
    expected: noWorkWithStore },
  ...['mul w6, w4, w4', 'ldr w6, [x4, x6, lsl #2]'].map(work => ({ file: emptyListing,
    changes: [['+0xd4: ldurb w5, [x26, #-207]', '+0xd4: ldurb w5, [x26, #-207]\n+0xd6: b #+0x1f0'],
      ['+0x1ec: bl #+0x1c0', `+0x1ec: bl #+0x1c0\n+0x1f0: ${work}\n+0x1f4: b #+0xd8`]],
    expected: 'единственная загрузка в каждом цикле листинга пустого цикла — чтение байта, и умножений в циклах нет',
  })),
  // The empty loop leaves for a loop over the rest of the array, which b closes and which multiplies
  { file: emptyListing,
    changes: [['+0x98: b.ge #+0xe0', '+0x98: b.ge #+0x1f4'], ['+0x1ec: bl #+0x1c0', '+0x1ec: bl #+0x1c0\n'
      + '+0x1f0: b #+0x1c0\n+0x1f4: cmp w4, w3\n+0x1f8: b.ge #+0x204\n+0x1fc: mul w6, w4, w4\n+0x200: b #+0x1f4\n'
      + '+0x204: b #+0xe0']],
    expected: 'единственная загрузка в каждом цикле листинга пустого цикла — чтение байта, и умножений в циклах нет' },
  // A part of a turn of the empty loop after the method increments the counter without a jump on overflow
  { file: emptyListing,
    changes: [['+0xd4: ldurb w5, [x26, #-207]', '+0xd4: ldurb w5, [x26, #-207]\n+0xd6: b #+0x1f0'],
      ['+0x1ec: bl #+0x1c0', '+0x1ec: bl #+0x1c0\n+0x1f0: adds w6, w4, #0x1 (1)\n+0x1f4: b #+0xd8']],
    expected: emptyClaim },
  // Changes to the emptyLoop listing that the generator must refuse. Each case breaks one property of the loop.
  // Every increment of the counter sets flags and is followed by a jump on overflow.
  // The only load of the loop reads a byte, and the loop has no multiplications.
  // The byte lies 17 bytes after the field of the stack limit and has the same base register.
  { file: emptyListing, changes: [[/adds (w\d+), (w\d+), #0x1 \(1\)/g, 'mov $1, $2']],
    expected: emptyClaim },
  { file: emptyListing, changes: [[/adds (w\d+, w\d+, #0x1 \(1\))/, 'add $1']],
    expected: emptyClaim },
  // One or both updates of a register of the counter move it by two from that register, without a jump on overflow
  { file: emptyListing, changes: [['+0xac: adds w4, w5, #0x1 (1)\n+0xb0: b.vs #+0x1d8',
    '+0xac: add w4, w4, #0x2 (2)\n+0xb0: nop']], expected: emptyClaim },
  { file: emptyListing, changes: [['+0xac: adds w4, w5, #0x1 (1)\n+0xb0: b.vs #+0x1d8',
    '+0xac: add w4, w4, #0x2 (2)\n+0xb0: nop'], ['+0xcc: adds w4, w5, #0x1 (1)\n+0xd0: b.vs #+0x1e0',
    '+0xcc: add w4, w4, #0x2 (2)\n+0xd0: nop']], expected: emptyClaim },
  // A load from the stack in the body of the empty loop runs on every turn, not only when the loop is interrupted
  { file: emptyListing,
    changes: [['+0xd4: ldurb w5, [x26, #-207]', '+0xd2: ldr x2, [sp, #72]\n+0xd4: ldurb w5, [x26, #-207]']],
    expected: 'единственная загрузка в каждом цикле листинга пустого цикла — чтение байта, и умножений в циклах нет' },
  { file: emptyListing, changes: [[/(adds w\d+, w\d+, #0x1 \(1\)\n\+0x[0-9a-f]+: )b\.vs #\+0x[0-9a-f]+/, '$1nop']],
    expected: emptyClaim },
  { file: emptyListing, changes: [atLoopStart('ldurb w9, [x26, #-100]')],
    expected: 'единственная загрузка в каждом цикле листинга пустого цикла — чтение байта' },
  { file: emptyListing, changes: [atLoopStart('ldur x9, [x2, #8]')],
    expected: 'единственная загрузка в каждом цикле листинга пустого цикла — чтение байта' },
  { file: emptyListing,
    changes: [[/ldur (x\d+), \[x\d+, #-?\d+\](\n\+0x[0-9a-f]+: [^\n]*\n\+0x[0-9a-f]+: cmp sp, \1)$/m,
      'movz $1, #0x0$2']],
    expected: 'и лежит на 17 байт дальше' },
  { file: emptyListing, changes: [[/cmp (w\d+), (w\d+)$/gm, 'mul $1, $1, $2']],
    expected: 'единственная загрузка в каждом цикле листинга пустого цикла — чтение байта' },
  { file: emptyListing, changes: [[/cmp sp, (x\d+)/, 'cmp x3, $1']], expected: 'и лежит на 17 байт дальше' },
  { file: emptyListing, changes: [[/b\.vs (#\+0x[0-9a-f]+)(?![\s\S]*b\.vs )/, 'b.vc $1']],
    expected: emptyClaim },
  // The counter of the loop is a register of 64 bits
  { file: emptyListing, changes: [[/adds w(\d+), w(\d+), #0x1 \(1\)/, 'adds x$1, x$2, #0x1 (1)']],
    expected: emptyClaim },
  { file: emptyListing, changes: [[/ldurb (w\d+), \[x\d+, #-?\d+\]/g, 'movz $1, #0x0']],
    expected: 'единственная загрузка в каждом цикле листинга пустого цикла — чтение байта' },
  // The address of the byte in the loop or of the stack limit has a register in place of the offset
  { file: emptyListing, changes: [[/(ldurb w\d+, \[x\d+), #-?\d+(\]\n\+0x[0-9a-f]+: cbz )/, '$1, x3$2']],
    expected: 'и лежит на 17 байт дальше' },
  { file: emptyListing,
    changes: [[/(ldur (x\d+), \[x\d+), #-?\d+(\]\n\+0x[0-9a-f]+: [^\n]*\n\+0x[0-9a-f]+: cmp sp, \2)$/m, '$1, x3$3']],
    expected: 'и лежит на 17 байт дальше' },
  // Only the read of the byte in the loop changes: the jump back follows it
  { file: emptyListing, changes: [[/(ldurb w\d+, \[x\d+, #-)(\d+)(\]\n\+0x[0-9a-f]+: cbz )/, nextNumber]],
    expected: 'и лежит на 17 байт дальше' },
  { file: emptyListing, changes: [[/(ldurb w\d+, \[x)(\d+)(, #-?\d+\]\n\+0x[0-9a-f]+: cbz )/, nextNumber]],
    expected: 'и лежит на 17 байт дальше' },
  // Changes to the emptyLoop listing that the generator must accept: an addition that is not an increment by one,
  // a later load of the register compared with sp and a load of another register before the comparison
  { file: emptyListing, changes: [atLoopStart('add x9, x9, #0x8 (8)')], expected: null },
  { file: emptyListing, changes: [limitRegisterReloaded], expected: null },
  { file: emptyListing, changes: [otherLoadBeforeComparison], expected: null },
  // The main loop of fromConst must repeat the one of literalZero, from its first instruction to the jump back.
  // A listing of fromConst without reads of elements has no main loop.
  // The instructions before the loop and after its jump back may differ from the ones of literalZero.
  // The target of a jump is an operand: it must be the same in the loop and may differ after it.
  // The generator compares every operand: the cases change the first, the middle or the last one.
  { file: constListing, changes: [otherMultiplier], expected: sameAsLiteral },
  { file: constListing, changes: [otherMultiplicand], expected: sameAsLiteral },
  { file: constListing, changes: [otherByteRegister], expected: sameAsLiteral },
  { file: constListing, changes: [otherShift], expected: sameAsLiteral },
  { file: constListing,
    changes: [[/ldr (w\d+), \[x\d+, [xw]\d+, (?:lsl|uxtw|sxtw) #2\]/g, 'mov $1, $1']],
    expected: sameAsLiteral },
  { file: constListing, changes: [[/eor (w\d+, w\d+, w\d+, lsr #\d+)/g, 'orr $1']], expected: sameAsLiteral },
  { file: constListing, changes: [firstOfLoop('fromConst', 'nop')], expected: sameAsLiteral },
  { file: constListing,
    changes: [[/(ldurb (w\d+), \[x\d+, #-?\d+\]\n\+0x[0-9a-f]+: )cbz( \2, #\+0x[0-9a-f]+)$/m, '$1cbnz$3']],
    expected: sameAsLiteral },
  { file: constListing, changes: [besideLoop('fromConst', 'before', 'nop')], expected: null },
  { file: constListing, changes: [besideLoop('fromConst', 'after', 'nop')], expected: null },
  { file: constListing,
    changes: [otherTarget('fromConst: other target of b.vs in loop', /(b\.vs #\+0x)([0-9a-f]+)/)],
    expected: sameAsLiteral },
  { file: constListing,
    changes: [otherTarget('fromConst: other target of b after loop',
      /(cbz w\d+, #\+0x[0-9a-f]+\n\+0x[0-9a-f]+: b #\+0x)([0-9a-f]+)/)],
    expected: null },
  // The generator checks each read separately because two comparisons at one read can mask a missing one at another.
  // A cmp on the object reference cannot replace a cmp on its shape.
  // The other cases remove a shape load, change the number of object loads or add a blr to the loop.
  // The generator must ignore an ldur with a different base register and a blr outside the inner loop.
  // It must also ignore a cmp of the shape register before the shape load.
  { file: shapeListing(1),
    changes: [[new RegExp(`(ldur (x\\d+), \\[x\\d+, #-1\\]${NEXT})cmp (\\2, x\\d+)`), '$1tst $3']],
    expected: oneShape },
  { file: shapeListing(1), changes: [lastUncompared], expected: oneShape },
  { file: shapeListing(1), changes: [extraFirst], expected: oneShape },
  { file: shapeListing(1), changes: [lastUncompared, extraFirst], expected: oneShape },
  { file: shapeListing(1),
    changes: [[new RegExp(`(ldur (x\\d+), \\[(x\\d+), #-1\\]${NEXT}cmp )\\2(, x\\d+)`), '$1$3$4']],
    expected: oneShape },
  { file: shapeListing(1),
    changes: [[new RegExp(`ldur (x\\d+), \\[x\\d+, #-1\\](${NEXT}cmp \\1, x\\d+)`), 'nop$2']],
    expected: oneShape },
  { file: shapeListing(1), changes: [firstLoadToStore], expected: oneShape },
  { file: shapeListing(1), changes: [fifthRead], expected: oneShape },
  { file: shapeListing(1),
    changes: [[new RegExp(`(${SHAPE_CHECK}b\\.ne [^\\n]+${NEXT}ldur [^\\n]+${NEXT})asr [^\\n]+`), '$1blr x16']],
    expected: oneShape },
  { file: shapeListing(1), changes: [firstOfLoop('one shape', 'blr x16')], expected: oneShape },
  { file: shapeListing(1),
    changes: [[new RegExp('(ldr (x\\d+), \\[x\\d+, x\\d+\\][^]*?)tst \\2, #0x1'), '$1ldur x16, [x26, #23]']],
    expected: null },
  { file: shapeListing(1),
    changes: [[new RegExp('(ldr (x\\d+), \\[x\\d+, x\\d+\\][^]*?)tst \\2, #0x1'
      + `(${NEXT}b\\.eq [^\\n]+${NEXT}ldur (x\\d+), )`), '$1cmp $4, $4$3']],
    expected: null },
  { file: shapeListing(1), changes: [besideLoop('one shape', 'before', 'blr x16')], expected: null },
  { file: shapeListing(1), changes: [besideLoop('one shape', 'after', 'blr x16')], expected: null },
  // For four shapes, these cases leave two, three or five shape comparisons in the inner loop.
  // Other cases add a blr or change the number of object loads.
  // The branch after the second comparison must be b.eq and its target must follow the fourth comparison.
  { file: shapeListing(4), changes: [fourthToTst], expected: fourShapes },
  { file: shapeListing(4), changes: [fourthToTst, thirdToTst], expected: fourShapes },
  { file: shapeListing(4),
    changes: [[new RegExp(`${TWO_OF_FOUR}(b\\.eq [^\\n]+${NEXT}${THIRD}${NEXT})cset [^\\n]+`), '$1$3cmp $2, $2']],
    expected: fourShapes },
  { file: shapeListing(4),
    changes: [[new RegExp(`${TWO_OF_FOUR}(b\\.eq [^\\n]+${NEXT})ldr [^\\n]+`), '$1$3blr x16']],
    expected: fourShapes },
  { file: shapeListing(4), changes: [firstLoadToStore], expected: fourShapes },
  { file: shapeListing(4), changes: [oneMoreRead], expected: fourShapes },
  { file: shapeListing(4), changes: [[new RegExp(`${TWO_OF_FOUR}b\\.eq`), '$1b.ne']], expected: fourShapes },
  { file: shapeListing(4), changes: [jumpBeforeSecond], expected: fourShapes },
  // b.eq after the second comparison leads past the field load of this object. Another jump after it leads to the
  // field: b.ne, or b.eq on the same flags, which never jumps
  ...['b.ne', 'b.eq'].map(jump => ({ file: shapeListing(4),
    changes: [['+0x144: b.eq #+0x178', `+0x144: b.eq #+0x180\n+0x146: ${jump} #+0x178`]], expected: fourShapes })),
  // A conditional jump after the load of the shape goes around the first comparison, so on that way b.eq reads the
  // flags of the first comparison made
  { file: shapeListing(4),
    changes: [['+0x138: ldur x14, [x13, #-1]', '+0x138: ldur x14, [x13, #-1]\n+0x13a: cbz x14, #+0x140']],
    expected: fourShapes },
  // A conditional jump after the first comparison goes around the second one, and b.eq after the third one leads to the
  // field: on that way b.eq skips only the fourth comparison
  { file: shapeListing(4), changes: [['+0x13c: cmp x14, x11', '+0x13c: cmp x14, x11\n+0x13e: b.ne #+0x148'],
    ['+0x150: cset x15, eq', '+0x150: b.eq #+0x178']], expected: fourShapes },
  // The third and the fourth comparison move to code after the method that runs between the first two, so b.eq after
  // the second one in the listing reads the flags of the fourth one on the way
  { file: shapeListing(4), changes: [['+0x13c: cmp x14, x11', '+0x13c: cmp x14, x11\n+0x13e: b #+0x410'],
    ['+0x14c: cmp x14, x15', '+0x14c: nop'], ['+0x158: cmp x14, x19', '+0x158: nop'],
    ['+0x40c: bl #+0x3d8', '+0x40c: bl #+0x3d8\n+0x40e: b #+0x3d8\n+0x410: cmp x14, x15\n+0x414: cmp x14, x19\n'
      + '+0x418: b #+0x140']],
  expected: fourShapes },
  { file: shapeListing(4), changes: [jumpAfterThird], expected: fourShapes },
  { file: shapeListing(4), changes: [jumpToFourth], expected: fourShapes },
  { file: shapeListing(4), changes: [jumpToField], expected: null },
  // The loop of five shapes copies the reference, and the way through the check of an interrupt loads the shape by the
  // copy before it goes back into the loop
  { file: shapeListing(5),
    changes: [['+0x124: cmp x7, x6', '+0x122: mov x10, x7\n+0x124: cmp x7, x6'],
      ['+0x288: str x4, [sp]', '+0x288: str x4, [sp]\n+0x28a: ldur x9, [x10, #-1]']],
    expected: fiveShapes },
  // The way of b.eq to the second field load passes three more comparisons of the shape
  { file: shapeListing(4),
    changes: [['+0x178: ldur x13, [x13, #31]', '+0x178: cmp x14, x15\n+0x179: ccmp x14, x19, #nZcv, ne'
      + '\n+0x17a: cmp x14, x11\n+0x17b: ldur x13, [x13, #31]']],
    expected: fourShapes },
  // After the first field load the way goes on to the second one through a comparison of the shape register:
  // each way ends at its first field load, so the comparison does not count
  { file: shapeListing(4), changes: [['+0x174: b #+0x180', '+0x172: cmp x14, x11\n+0x174: b #+0x178']],
    expected: null },
  // A fifth comparison takes the shape as its second operand, or compares it by ccmn
  ...['ccmp x20, x14, #nZcv, ne', 'ccmn x14, x20, #nZcv, ne'].map(comparison => ({ file: shapeListing(4),
    changes: [['+0x15c: cset x14, eq', `+0x15a: ${comparison}\n+0x15c: cset x14, eq`]], expected: fourShapes })),
  // The way to the field loads the shape again into another register and compares it once more
  { file: shapeListing(4), changes: [['+0x16c: ldur x13, [x13, #23]',
    '+0x169: ldur x20, [x13, #-1]\n+0x16a: cmp x20, x11\n+0x16c: ldur x13, [x13, #23]']], expected: fourShapes },
  // After cset the shape register holds a flag, so a comparison of that register is no comparison of the shape
  { file: shapeListing(4), changes: [['+0x160: orr w14, w15, w14', '+0x15e: cmp x14, x11\n+0x160: orr w14, w15, w14']],
    expected: null },
  // The last copy of the body reads its element by an address that an add makes, compares it with 127 and picks the
  // sum by csel, so neither the read nor the comparison with 128 is in the pairs of the loop
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0x188: ldr w7, [x7, x8, lsl #2]', '+0x186: add x7, x7, x8, lsl #2\n+0x188: ldr w7, [x7]'],
      ['+0x18c: cmp w7, #0x80 (128)', '+0x18c: adds w9, w6, w7'],
      ['+0x190: b.lt #+0x1a8', '+0x190: cmp w7, #0x7f (127)'],
      ['+0x194: add x7, x4, x5', '+0x194: csel w6, w9, w6, gt'], ['+0x198: ldr w7, [x7, x8, lsl #2]', '+0x198: nop '],
      ['+0x19c: adds w7, w6, w7', '+0x19c: nop '], ['+0x1a0: b.vs #+0x308', '+0x1a0: nop '],
      ['+0x1a4: mov x6, x7', '+0x1a4: nop ']],
    expected: branchClaim },
  // The second read loads a half of a word by the same index, takes the index with another shift or takes its
  // address from an add of the index instead of the address itself
  ...[['+0xe4: ldrh w8, [x9, x8, lsl #2]'], ['+0xe4: ldr w8, [x9, x8, lsl #3]'],
    ['+0xe2: add x9, x9, x8, lsl #2\n+0xe4: ldr w8, [x9]']]
    .map(([read]) => ({ file: 'results/extra/asm-v8-with-branch.s',
      changes: [['+0xe4: ldr w8, [x9, x8, lsl #2]', read]], expected: branchClaim })),
  // The read again of the first element takes 64 bits, two elements, from the address of the first read
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0xd4: ldr w9, [x9, x8, lsl #2]', '+0xd2: lsl x10, x8, #2\n+0xd4: ldr w9, [x9, x10]'],
      ['+0xe4: ldr w8, [x9, x8, lsl #2]\n+0xe8: adds w8, w6, w8', '+0xe4: ldr x8, [x9, x10]\n+0xe8: adds x8, x6, x8']],
    expected: branchClaim },
  // The read again of the first element takes its address from adds
  { file: 'results/extra/asm-v8-with-branch.s', changes: [['+0xe0: add x9, x4, x5', '+0xe0: adds x9, x4, x5']],
    expected: null },
  // The jump after the first comparison goes around a read of another element as well as the read again of the
  // compared one
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0xe0: add x9, x4, x5', '+0xe0: add x9, x4, x5\n+0xe2: ldr w10, [x9, #8]']], expected: branchClaim },
  // The jump after the third comparison goes to a block after the method, which comes back to the increment of the
  // counter, and the last copy of the body compares its element with 127 and picks the sum by csel: the jump goes
  // around the read of the next element only by its offsets
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0x154: b.lt #+0x16c', '+0x154: b.lt #+0x29e'], ['+0x29c: nop', '+0x29c: nop\n+0x29e: b #+0x16c'],
      ['+0x188: ldr w7, [x7, x8, lsl #2]', '+0x186: add x7, x7, x8, lsl #2\n+0x188: ldr w7, [x7]'],
      ['+0x18c: cmp w7, #0x80 (128)', '+0x18c: adds w9, w6, w7'],
      ['+0x190: b.lt #+0x1a8', '+0x190: cmp w7, #0x7f (127)'],
      ['+0x194: add x7, x4, x5', '+0x194: csel w6, w9, w6, gt'], ['+0x198: ldr w7, [x7, x8, lsl #2]', '+0x198: nop '],
      ['+0x19c: adds w7, w6, w7', '+0x19c: nop '], ['+0x1a0: b.vs #+0x308', '+0x1a0: nop '],
      ['+0x1a4: mov x6, x7', '+0x1a4: nop ']],
    expected: branchClaim },
  // The last copy of the body stands after the method, where it compares its element with 127 and picks the sum by
  // csel
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0x184: add x7, x4, x5', '+0x184: b #+0x31c'],
      ...['+0x188: ldr w7, [x7, x8, lsl #2]', '+0x18c: cmp w7, #0x80 (128)', '+0x190: b.lt #+0x1a8',
        '+0x194: add x7, x4, x5', '+0x198: ldr w7, [x7, x8, lsl #2]', '+0x19c: adds w7, w6, w7', '+0x1a0: b.vs #+0x308',
        '+0x1a4: mov x6, x7'].map(row => [row, `${row.split(' ')[0]} nop `]),
      ['+0x318: bl #+0x2c8', '+0x318: bl #+0x2c8\n+0x31c: add x7, x4, x5\n+0x320: ldr w7, [x7, x8, lsl #2]\n'
        + '+0x324: adds w9, w6, w7\n+0x328: cmp w7, #0x7f (127)\n+0x32c: csel w6, w9, w6, gt\n+0x330: b #+0x1a8']],
    expected: branchClaim },
  // b.eq leads to code after the loop, which jumps back to the third comparison
  { file: shapeListing(4),
    changes: [['+0x144: b.eq #+0x178', '+0x144: b.eq #+0x37e'],
      ['+0x37c: b #+0x1e8', '+0x37c: b #+0x1e8\n+0x37e: b #+0x14c']],
    expected: fourShapes },
  // b.eq reads the flags of a test of the reference, not of the second comparison
  { file: shapeListing(4), changes: [['+0x144: b.eq #+0x178', '+0x142: tst x13, #0x1\n+0x144: b.eq #+0x178']],
    expected: fourShapes },
  // With five shapes, the loop must load one object and call through blr without loading that object's shape.
  // The generator must ignore two other ldur instructions: one uses offset -1 with another base register,
  // and the other uses the object reference with another negative offset.
  { file: shapeListing(5),
    changes: [[new RegExp('(ldr x\\d+, \\[x\\d+, x\\d+\\][^]*?)blr x\\d+'), '$1nop']],
    expected: fiveShapes },
  { file: shapeListing(5), changes: [[new RegExp(FIVE_READ), '$1ldur $3, [$2, #-1]']], expected: fiveShapes },
  // The loop copies the reference for the call and loads the shape through the copy before the call
  { file: shapeListing(5),
    changes: [[new RegExp(`${FIVE_READ}(${NEXT}b [^\\n]+${NEXT}ldr [^\\n]+${NEXT}ldr cp, [^\\n]+${NEXT})`
      + 'ldr x2, [^\\n]+'), '$1mov $3, $2$4ldur x9, [$3, #-1]']],
    expected: fiveShapes },
  // The copy of the reference for the call moves out of the loop, and the loop loads the shape through the copy
  { file: shapeListing(5),
    changes: [['+0x12c: mov x1, x7', '+0x12c: b #+0x224'], ['+0x224: lsl x0, x4, #32', '+0x224: mov x1, x7'],
      ['+0x228: b #+0x1fc', '+0x228: b #+0x138'], ['+0x13c: ldr x2, [x26, #4024]', '+0x13c: ldur x2, [x1, #-1]']],
    expected: fiveShapes },
  // The loop loads the shape in code outside the loop on the way from the comparison of the reference to the call,
  // or a jump after that comparison skips the call
  { file: shapeListing(5),
    changes: [['+0x130: b #+0x138', '+0x130: b #+0x224'], ['+0x224: lsl x0, x4, #32', '+0x224: ldur x9, [x1, #-1]'],
      ['+0x228: b #+0x1fc', '+0x228: b #+0x138']],
    expected: fiveShapes },
  { file: shapeListing(5), changes: [['+0x134: ldr x1, [x26, #432]', '+0x134: b #+0x150']], expected: fiveShapes },
  // Code outside the loop on the way to the call reads the reference again and loads its shape. The address of the
  // reference is the sum of two registers in the load or in an add before it.
  { file: shapeListing(5),
    changes: [['+0x130: b #+0x138', '+0x130: b #+0x222'],
      ['+0x224: lsl x0, x4, #32', '+0x222: ldur x1, [x4, #15]\n+0x223: ldr x1, [x1, x9]\n+0x224: ldur x10, [x1, #-1]'],
      ['+0x228: b #+0x1fc', '+0x228: b #+0x138']],
    expected: fiveShapes },
  { file: shapeListing(5),
    changes: [['+0x130: b #+0x138', '+0x130: b #+0x221'], ['+0x224: lsl x0, x4, #32',
      '+0x221: ldur x1, [x4, #15]\n+0x222: add x1, x1, x9\n+0x223: ldr x1, [x1]\n+0x224: ldur x10, [x1, #-1]'],
    ['+0x228: b #+0x1fc', '+0x228: b #+0x138']],
    expected: fiveShapes },
  // The outer loop reads the first object before the inner loop with an offset in a register: that read is not a turn
  // of the inner loop
  { file: shapeListing(5), changes: [['+0x84: ldur x7, [x7, #15]', '+0x84: ldr x7, [x7, x10]']], expected: null },
  // A load of a byte reads no reference to an object
  { file: shapeListing(5), changes: [['+0x120: ldr x7, [x7, x9]', '+0x120: ldrb w7, [x7, x9]']], expected: fiveShapes },
  // A load of a pair reads two objects in one instruction
  ...[[1, '+0xdc: ldr x12, [x6, x12]', '+0xda: add x12, x6, x12\n+0xdc: ldp x12, x20, [x12]', oneShape],
    [4, '+0x120: ldr x13, [x6, x13]', '+0x11e: add x13, x6, x13\n+0x120: ldp x13, x20, [x13]', fourShapes],
    [5, '+0x120: ldr x7, [x7, x9]', '+0x11e: add x7, x7, x9\n+0x120: ldp x7, x20, [x7]', fiveShapes],
  ].map(([shapes, read, pair, expected]) => ({ file: shapeListing(shapes), changes: [[read, pair]], expected })),
  // With one shape, code outside the loop loads the shape on the way to its comparison, or compares the shape once
  // more on the way to the load of the field
  { file: shapeListing(1),
    changes: [['+0xf4: ldur x13, [x12, #-1]', '+0xf4: b #+0x329'],
      ['+0x328: b #+0xc4', '+0x328: b #+0xc4\n+0x329: ldur x13, [x12, #-1]\n+0x32a: b #+0xf8']],
    expected: null },
  { file: shapeListing(1),
    changes: [['+0xfc: b.ne #+0x43c', '+0xfc: b #+0x329'],
      ['+0x328: b #+0xc4', '+0x328: b #+0xc4\n+0x329: cmp x13, x10\n+0x32a: b.ne #+0x43c\n+0x32b: b #+0x100']],
    expected: oneShape },
  { file: shapeListing(5), changes: [firstLoadToStore], expected: fiveShapes },
  { file: shapeListing(5), changes: [oneMoreRead], expected: fiveShapes },
  { file: shapeListing(5), changes: [[new RegExp(FIVE_READ), '$1ldur $3, [x26, #-1]']], expected: null },
  { file: shapeListing(5), changes: [[new RegExp(FIVE_READ), '$1ldur $3, [$2, #-9]']], expected: null },
  { file: 'results/node/constant.txt', changes: [steady(after(/(литерал 0 и запись в массив +)[\d.]+/, '9.00'))],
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
    expected: branchClaim },
  // The last copy of the body compares the element with 127, so the check of 128 does not see it
  { file: 'results/extra/asm-v8-with-branch.s', changes: [[/([^]*: cmp w\d+, )#0x80 \(128\)/, '$1#0x7f (127)']],
    expected: branchClaim },
  { file: 'results/extra/asm-v8-without-branch.s', changes: [[/([^]*: cmp w\d+, )#0x80 \(128\)/, '$1#0x7f (127)']],
    expected: csetClaim },
  // One increment of the counter in the main loop of literalZero goes on without the check of the overflow
  { file: 'results/extra/asm-v8-literal-zero.s', changes: [['+0xec: b.vs #+0x2c4', '+0xec: nop']],
    expected: literalClaim },
  // Code outside the main loop of literalZero jumps into it past the first read of an element
  { file: 'results/extra/asm-v8-literal-zero.s', changes: [['+0x274: b #+0xb4', '+0x274: b #+0xd4']],
    expected: 'в основной цикл literalZero после первого чтения элемента не ведут переходы' },
  // A jump after the first multiplication leaves the main loop of literalZero and comes back to its start, so the
  // iteration skips the rest of the loop
  { file: 'results/extra/asm-v8-literal-zero.s',
    changes: [['+0xd8: mul w9, w9, w7', '+0xd8: mul w9, w9, w7\n+0xda: cbz w9, #+0x276'],
      ['+0x274: b #+0xb4', '+0x274: b #+0xb4\n+0x276: b #+0xb4']],
    expected: 'в основной цикл literalZero после первого чтения элемента не ведут переходы, и каждый полный оборот' },
  // A part of a turn after the method reads an element again without multiplications
  { file: 'results/extra/asm-v8-literal-zero.s',
    changes: [['+0x184: adds w9, w10, #0x1 (1)', '+0x184: b #+0x2ec'],
      ['+0x2e8: bl #+0x2a8', '+0x2e8: bl #+0x2a8\n+0x2ec: ldr w11, [x6, x10, lsl #2]\n+0x2f0: adds w9, w10, #0x1 (1)\n'
        + '+0x2f4: b #+0x188']],
    expected: 'в основном цикле literalZero после каждого чтения элемента идут два умножения' },
  // Code outside the loop on the way to the first read of a turn reads the array by an index in bytes, puts a mask,
  // accumulates a sum or increments a counter without a jump on overflow. A jump after the last call of the listing
  // keeps the way by which the call would return out of this code.
  ...[['ldr w11, [x6, x10]', 'в основном цикле literalZero каждое чтение элемента берёт адрес из двух полей'],
    ['and w11, w9, w12', 'в основном цикле literalZero нет and и накопления xor'],
    ['eor w11, w11, w12', 'в основном цикле literalZero нет and и накопления xor'],
    ['adds w11, w9, #0x1 (1)', 'в основном цикле literalZero 32-битный счётчик увеличивается один раз на каждое']]
    .map(([work, expected]) => ({ file: 'results/extra/asm-v8-literal-zero.s',
      changes: [['+0xc0: mov w9, w6', '+0xc0: b #+0x2f0'], ['+0x2e8: bl #+0x2a8',
        `+0x2e8: bl #+0x2a8\n+0x2ec: b #+0x2a8\n+0x2f0: ${work}\n+0x2f4: mov w9, w6\n+0x2f8: b #+0xc4`]],
      expected })),
  // A third multiplication, a long product with negation, follows the first read of literalZero
  { file: 'results/extra/asm-v8-literal-zero.s',
    changes: [['+0xd8: mul w9, w9, w7', '+0xd8: mul w9, w9, w7\n+0xda: smnegl x9, w9, w7']],
    expected: 'в основном цикле literalZero после каждого чтения элемента идут два умножения' },
  // One increment of the counter in the main loop of literalZero writes a register of 64 bits
  { file: 'results/extra/asm-v8-literal-zero.s',
    changes: [['+0xe8: adds w10, w6, #0x1 (1)', '+0xe8: adds x10, x6, #0x1 (1)']], expected: literalClaim },
  // The loop with if counts the elements instead of adding them, by adding one or the element shifted by 7 bits:
  // every element from 128 to 255 gives one
  { file: 'results/extra/asm-v8-with-branch.s', changes: [['+0xe8: adds w8, w6, w8', '+0xe8: adds w8, w6, #0x1 (1)']],
    expected: branchClaim },
  { file: 'results/extra/asm-v8-with-branch.s', changes: [['+0xe8: adds w8, w6, w8', '+0xe8: adds w8, w6, w8, lsr #7']],
    expected: branchClaim },
  // The addition adds the element to the index instead of the sum, or to a register that the listing never writes,
  // or another adds overwrites its result before mov copies it to the sum
  ...['w7', 'w20'].map(register => ({ file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0xe8: adds w8, w6, w8', `+0xe8: adds w8, ${register}, w8`]], expected: branchClaim })),
  { file: 'results/extra/asm-v8-with-branch.s', changes: [['+0xec: b.vs #+0x2e4', '+0xec: adds w8, w7, w7']],
    expected: branchClaim },
  // No mov copies the result of the first addition into the sum, or a mov copies it by the w names of the registers
  { file: 'results/extra/asm-v8-with-branch.s', changes: [['+0xf0: mov x6, x8', '+0xf0: nop']], expected: branchClaim },
  { file: 'results/extra/asm-v8-with-branch.s', changes: [['+0xf0: mov x6, x8', '+0xf0: mov w6, w8']], expected: null },
  // Both reads of an element load four bytes with a sign extension into an x register, which the comparison and the
  // addition take by its w name
  { file: 'results/extra/asm-v8-with-branch.s', changes: [['+0xd4: ldr w9, [x9, x8, lsl #2]',
    '+0xd4: ldrsw x9, [x9, x8, lsl #2]'], ['+0xe4: ldr w8, [x9, x8, lsl #2]', '+0xe4: ldrsw x8, [x9, x8, lsl #2]']],
  expected: null },
  { file: 'results/extra/asm-v8-without-branch.s',
    changes: [['+0xcc: ldr w8, [x9, x8, lsl #2]', '+0xcc: ldrsw x8, [x9, x8, lsl #2]']], expected: null },
  // One add gives the start of the array to both reads of the element
  { file: 'results/extra/asm-v8-with-branch.s', changes: [['+0xd0: add x9, x4, x5', '+0xd0: add x10, x4, x5'],
    ['+0xd4: ldr w9, [x9, x8, lsl #2]', '+0xd4: ldr w9, [x10, x8, lsl #2]'], ['+0xe0: add x9, x4, x5', '+0xe0: nop'],
    ['+0xe4: ldr w8, [x9, x8, lsl #2]', '+0xe4: ldr w8, [x10, x8, lsl #2]']], expected: null },
  // The addition takes a read by another index, or the index changes between the two reads of the element
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0xe4: ldr w8, [x9, x8, lsl #2]', '+0xe4: ldr w8, [x9, x7, lsl #2]']], expected: branchClaim },
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0xe0: add x9, x4, x5', '+0xe0: add x9, x4, x5\n+0xe2: add x8, x8, #0x1 (1)']], expected: branchClaim },
  // The element read again is overwritten before the addition takes it
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0xe8: adds w8, w6, w8', '+0xe6: mov w8, w6\n+0xe8: adds w8, w6, w8']], expected: branchClaim },
  // A jump after the check of the index also leads to the jump over the addition, past the comparison of the element
  { file: 'results/extra/asm-v8-with-branch.s', changes: [['+0xcc: b.hs #+0x2e0', '+0xcc: b.hs #+0xdc']],
    expected: branchClaim },
  { file: 'results/extra/asm-v8-without-branch.s', changes: [['+0xc4: b.hs #+0x2c8', '+0xc4: b.hs #+0xd4']],
    expected: csetClaim },
  // The first read writes its index, so the second one takes another element
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0xd4: ldr w9, [x9, x8, lsl #2]', '+0xd4: ldr w8, [x9, x8, lsl #2]'],
    ['+0xd8: cmp w9, #0x80 (128)', '+0xd8: cmp w8, #0x80 (128)']], expected: branchClaim },
  // The second read takes the element of another array, or the first read overwrites a part of the start of the array
  { file: 'results/extra/asm-v8-with-branch.s', changes: [['+0xe0: add x9, x4, x5', '+0xe0: add x9, x4, x10']],
    expected: branchClaim },
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0xd4: ldr w9, [x9, x8, lsl #2]', '+0xd4: ldr w5, [x9, x8, lsl #2]'],
    ['+0xd8: cmp w9, #0x80 (128)', '+0xd8: cmp w5, #0x80 (128)']], expected: branchClaim },
  // Code outside the loop with if jumps into it between the two reads of an element
  { file: 'results/extra/asm-v8-with-branch.s', changes: [['+0x298: b #+0xbc', '+0x298: b #+0xe0']],
    expected: branchClaim },
  // On one way to the second read its base register keeps the element of the first read
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0xe0: add x9, x4, x5', '+0xde: b.eq #+0xe4\n+0xe0: add x9, x4, x5']], expected: branchClaim },
  // On one way to the second read its base register holds the counter, and on the other way the start of the array
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0xe0: add x9, x4, x5', '+0xe0: add x9, x4, x5\n+0xe1: b.eq #+0xe4\n+0xe2: mov x9, x7']],
    expected: branchClaim },
  // A jump on a bit of the element leaves the loop with if before the comparison and comes back to the increment of
  // the counter
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0xd8: cmp w9, #0x80 (128)', '+0xd6: tbz w9, #7, #+0x29a\n+0xd8: cmp w9, #0x80 (128)'],
      ['+0x298: b #+0xbc', '+0x298: b #+0xbc\n+0x29a: b #+0xf4']],
    expected: branchClaim },
  // A load between the two reads of the element moves the start of the array by write-back, after the access or
  // before it
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0xdc: b.lt #+0xf4', '+0xdc: b.lt #+0xf4\n+0xde: ldr w11, [x4], #4']], expected: branchClaim },
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0xdc: b.lt #+0xf4', '+0xdc: b.lt #+0xf4\n+0xde: ldr w11, [x4, #4]!']], expected: branchClaim },
  // Both reads take the start of the array from x9, and the first read overwrites x9 with the element
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0xd0: add x9, x4, x5', '+0xd0: mov x9, x4'], ['+0xe0: add x9, x4, x5', '+0xe0: nop ']],
    expected: branchClaim },
  // A jump on a bit of the element leaves the loop with the mask before the comparison and comes back to the increment
  // of the counter
  { file: 'results/extra/asm-v8-without-branch.s',
    changes: [['+0xd0: cmp w8, #0x80 (128)', '+0xce: tbz w8, #7, #+0x282\n+0xd0: cmp w8, #0x80 (128)'],
      ['+0x280: b #+0xb4', '+0x280: b #+0xb4\n+0x282: b #+0xe8']],
    expected: csetClaim },
  // Code outside the loop with the mask jumps into it: to the comparison past the read of the element, to cset past
  // the comparison, between cset and the addition or to the addition itself
  { file: 'results/extra/asm-v8-without-branch.s', changes: [['+0x280: b #+0xb4', '+0x280: b #+0xd0']],
    expected: csetClaim },
  { file: 'results/extra/asm-v8-without-branch.s', changes: [['+0x280: b #+0xb4', '+0x280: b #+0xd4']],
    expected: csetClaim },
  { file: 'results/extra/asm-v8-without-branch.s', changes: [['+0x280: b #+0xb4', '+0x280: b #+0xdc']],
    expected: csetClaim },
  { file: 'results/extra/asm-v8-without-branch.s', changes: [['+0x280: b #+0xb4', '+0x280: b #+0xe0']],
    expected: csetClaim },
  // In fromParam the first and writes the mask, so the next and takes another mask
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x114: and w13, w12, w10', '+0x114: and w10, w12, w10'],
      ['+0x120: eor w6, w6, w13', '+0x120: eor w6, w6, w10']],
    expected: maskClaim },
  // An instruction between the steps of mix writes the register of the sum
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x10c: mul w12, w12, w8', '+0x10c: mul w12, w12, w8\n+0x10e: mov w6, w12']], expected: maskClaim },
  // On the way through the call of the runtime when the loop is interrupted the mask comes back from the slot of the
  // sum, the sum from the slot of the mask, from the slot where the loop stored it before its last eor or after stp,
  // from bytes that only overlap the bytes where the way stored it, or another instruction writes the mask, after a
  // str or an stp of it
  ...[[['+0x2f4: ldr x10, [sp]', '+0x2f4: ldr x10, [sp, #8]']], [['+0x2d0: ldr x6, [sp, #8]', '+0x2d0: ldr x6, [sp]']],
    [['+0x2a8: str x10, [sp]', '+0x2a8: stur x10, [sp, #-4]']],
    [['+0x294: str x6, [sp, #8]', '+0x294: nop '],
      ['+0x1d4: eor w6, w6, w12', '+0x1d2: str x6, [sp, #8]\n+0x1d4: eor w6, w6, w12']],
    [['+0x294: str x6, [sp, #8]', '+0x294: stp x6, x7, [sp, #8]']],
    [['+0x2d8: movn x8, #0x51ca', '+0x2d8: movn x8, #0x51ca\n+0x2d9: movz x10, #0x0']],
    [['+0x2f4: ldr x10, [sp]', '+0x2f2: stp x10, x11, [sp, #48]\n+0x2f4: movz x10, #0x0']]]
    .map(changes => ({ file: 'results/extra/asm-v8-from-param.s', changes, expected: maskClaim })),
  // The result of and goes to w14, and adds writes the counter into w14 before eor reads it
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x114: and w13, w12, w10', '+0x114: and w14, w12, w10'],
      ['+0x120: eor w6, w6, w13', '+0x120: eor w6, w6, w14']],
    expected: maskClaim },
  // and takes the element before the last step of mix, or a step of mix shifts by another number of bits
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x110: eor w12, w12, w12, lsr #16', '+0x110: and w13, w12, w10'],
      ['+0x114: and w13, w12, w10', '+0x114: eor w12, w12, w12, lsr #16']],
    expected: maskClaim },
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x108: eor w12, w12, w12, lsr #13', '+0x108: eor w12, w12, w12, lsr #12']], expected: maskClaim },
  // A multiplication of mix takes another register instead of the element
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x104: mul w12, w12, w7', '+0x104: mul w12, w13, w7']], expected: maskClaim },
  // In doubles 1.12 * 1.25 is 1.4000000000000001, so the check 1.40 < 1.12 * 1.25 wrongly passes
  { file: 'results/extra/v8-branch-log.txt', changes: [steady(after(/(случайный, без if +)[\d.]+/, '1.12')),
    steady(after(/(отсортированный, без if +)[\d.]+/, '1.40'))],
    expected: 'времена цикла без перехода на двух порядках данных различаются меньше чем на 25 %' },
  { file: 'results/extra/asm-v8-without-branch.s', changes: [[/cset/g, 'csinc']], expected: csetClaim },
  // The flag takes the register of the element, so and puts the mask on the mask itself
  { file: 'results/extra/asm-v8-without-branch.s',
    changes: [['+0xd4: cset x9, ge', '+0xd4: cset x8, ge'], ['+0xd8: neg w9, w9', '+0xd8: neg w8, w8'],
      ['+0xdc: and w8, w8, w9', '+0xdc: and w8, w8, w8']],
    expected: csetClaim },
  // A jump after the addition depends on the mask: right, through the flags of a test or through a copy.
  // A jump on the sum does not count.
  ...['+0xe2: cbz w9, #+0xe8', '+0xe2: tst w9, #0x1\n+0xe3: b.ne #+0xe8', '+0xe2: mov w10, w9\n+0xe3: cbz w10, #+0xe8']
    .map(rows => ({ file: 'results/extra/asm-v8-without-branch.s',
      changes: [['+0xe4: b.vs', `${rows}\n+0xe4: b.vs`]], expected: csetClaim })),
  { file: 'results/extra/asm-v8-without-branch.s', changes: [['+0xe4: b.vs', '+0xe2: cbz w8, #+0xe8\n+0xe4: b.vs']],
    expected: null },
  // Before the loop a jump on the comparison of the first element takes the place of the mask
  { file: 'results/extra/asm-v8-without-branch.s',
    changes: [['+0x9c: cset x7, ge', '+0x9c: b.ge #+0xa8'], ['+0xa0: neg w7, w7', '+0xa0: movz x6, #0x0'],
      ['+0xa4: and w6, w6, w7', '+0xa4: nop ']],
    expected: csetClaim },
  // Before the loop ccmp passes on the flags of the comparison of the first element to a jump
  { file: 'results/extra/asm-v8-without-branch.s',
    changes: [['+0xa4: and w6, w6, w7', '+0xa4: and w6, w6, w7\n+0xa5: ccmp w3, #0x0, #0x0, ge\n+0xa6: b.eq #+0xa8']],
    expected: csetClaim },
  // A jump reads a flag that cset made from a test of the mask. A flag that cset made from a comparison of the index
  // does not count.
  { file: 'results/extra/asm-v8-without-branch.s',
    changes: [['+0xe4: b.vs #+0x2cc',
      '+0xe4: b.vs #+0x2cc\n+0xe5: tst w9, #0x1\n+0xe6: cset w10, ne\n+0xe7: cbz w10, #+0xe8']],
    expected: csetClaim },
  { file: 'results/extra/asm-v8-without-branch.s',
    changes: [['+0xe4: b.vs #+0x2cc',
      '+0xe4: b.vs #+0x2cc\n+0xe5: cmp w7, w3\n+0xe6: cset w10, ge\n+0xe7: cbz w10, #+0xe8']],
    expected: null },
  // Before the loop the first element is compared with 127, and a jump on that comparison takes the place of the mask.
  // A jump on a field of the object does not count.
  { file: 'results/extra/asm-v8-without-branch.s',
    changes: [['+0x98: cmp w6, #0x80 (128)', '+0x98: cmp w6, #0x7f (127)'],
      ['+0x9c: cset x7, ge', '+0x9c: b.gt #+0xa8'],
      ['+0xa0: neg w7, w7', '+0xa0: movz x6, #0x0'], ['+0xa4: and w6, w6, w7', '+0xa4: nop ']],
    expected: csetClaim },
  { file: 'results/extra/asm-v8-without-branch.s',
    changes: [['+0xe4: b.vs #+0x2cc', '+0xe4: b.vs #+0x2cc\n+0xe5: ldur w10, [x2, #79]\n+0xe6: cbz w10, #+0xe8']],
    expected: null },
  // Before the loop the first element is read from the base that an add of the two registers of its address wrote,
  // with or without a shift, an extension of a 32-bit index, an offset and a change of the base, through a copy by mov
  // or by an add of a number, or by a load of 64 bits, or from such a base on one of two ways, or by an address with
  // an extension without a shift, and a jump on its comparison takes the place of the mask
  ...[[['+0x94: ldr w6, [x4, x5]', '+0x92: add x9, x4, x5\n+0x94: ldr w6, [x9]']],
    [['+0x94: ldr w6, [x4, x5]', '+0x92: add x9, x4, x5, lsl #2\n+0x94: ldur w6, [x9, #-4]']],
    [['+0x94: ldr w6, [x4, x5]', '+0x92: add x9, x4, w5, uxtw #2\n+0x94: ldr w6, [x9]']],
    [['+0x94: ldr w6, [x4, x5]', '+0x92: add x9, x4, x5\n+0x94: ldr w6, [x9], #4']],
    [['+0x94: ldr w6, [x4, x5]', '+0x94: ldr w6, [x4, w5, uxtw]']],
    [['+0x94: ldr w6, [x4, x5]', '+0x91: add x9, x4, x5\n+0x92: mov x10, x9\n+0x94: ldr w6, [x10]']],
    [['+0x94: ldr w6, [x4, x5]', '+0x91: add x9, x4, x5\n+0x92: add x10, x9, #0x4 (4)\n+0x94: ldur w6, [x10, #-4]']],
    [['+0x94: ldr w6, [x4, x5]', '+0x94: ldr x6, [x4, x5, lsl #3]']],
    [['+0x90: cbz x3, #+0x2c4', '+0x90: cbz x3, #+0x2c4\n+0x91: mov x9, x4\n+0x92: cbz x5, #+0x94\n'
      + '+0x93: add x9, x4, x5'], ['+0x94: ldr w6, [x4, x5]', '+0x94: ldr w6, [x9]']]]
    .map(read => ({ file: 'results/extra/asm-v8-without-branch.s',
      changes: [...read, ['+0x9c: cset x7, ge', '+0x9c: b.ge #+0xa8'], ['+0xa0: neg w7, w7', '+0xa0: movz x6, #0x0'],
        ['+0xa4: and w6, w6, w7', '+0xa4: nop ']],
      expected: csetClaim })),
  // Before the loop a jump tests an element of a second read: its base comes from the base of the first read moved by
  // a load or by a store, or the second read loads a pair of elements
  ...['+0x92: add x9, x4, x5\n+0x94: ldr w6, [x9], #4\n+0x95: ldr w10, [x9]\n+0x96: cbnz w10, #+0x98',
    '+0x92: add x9, x4, x5\n+0x93: str wzr, [x9, #4]!\n+0x94: ldr w6, [x4, x5]\n+0x95: ldr w10, [x9]\n'
      + '+0x96: cbnz w10, #+0x98',
    '+0x94: ldr w6, [x4, x5]\n+0x95: add x10, x4, x5\n+0x96: ldpsw x8, x9, [x10]\n+0x97: cbnz w9, #+0x98',
    '+0x94: ldr w6, [x4, x5]\n+0x95: add x10, x4, x5\n+0x96: ldnp w8, w9, [x10]\n+0x97: cbnz w9, #+0x98']
    .map(reads => ({ file: 'results/extra/asm-v8-without-branch.s', changes: [['+0x94: ldr w6, [x4, x5]', reads]],
      expected: csetClaim })),
  // Before the loop a jump tests an element of a second read, whose base comes from adds of two registers, or from an
  // add and a copy by adds or subs of a number
  ...['+0x94: ldr w6, [x4, x5]\n+0x95: adds x10, x4, x5\n+0x96: ldr w9, [x10]\n+0x97: cbnz w9, #+0x98',
    ...['adds', 'subs'].map(op => '+0x91: ldr w6, [x4, x5]\n+0x92: add x10, x4, x5\n'
      + `+0x93: ${op} x10, x10, #4\n+0x94: ldr w9, [x10]\n+0x95: cbnz w9, #+0x98`)]
    .map(reads => ({ file: 'results/extra/asm-v8-without-branch.s', changes: [['+0x94: ldr w6, [x4, x5]', reads]],
      expected: csetClaim })),
  // A load of a pair reads the element and the next one, and only the first is compared
  { file: 'results/extra/asm-v8-without-branch.s',
    changes: [['+0xcc: ldr w8, [x9, x8, lsl #2]', '+0xca: add x9, x9, x8, lsl #2\n+0xcc: ldp w8, w10, [x9]']],
    expected: csetClaim },
  // adds takes the element after the mask without the sum, and the jump after it tests that element
  { file: 'results/extra/asm-v8-without-branch.s',
    changes: [['+0xe0: adds w8, w6, w8', '+0xe0: adds w8, wzr, w8'], ['+0xe4: b.vs #+0x2cc', '+0xe4: b.eq #+0x2cc']],
    expected: csetClaim },
  // On one way into the first addition of the loop the register of the sum gets the counter
  { file: 'results/extra/asm-v8-without-branch.s',
    changes: [['+0xc4: b.hs #+0x2c8', '+0xc4: b.hs #+0x2c8\n+0xc5: cbnz w3, #+0xc8\n+0xc6: mov w6, w7']],
    expected: csetClaim },
  // After the call of the runtime that interrupts the loop the register of the sum gets zero, or comes back from the
  // slot of the counter, and the jump after the first adds tests the element after the mask
  ...['+0x270: movz x6, #0x0', '+0x270: ldr x6, [sp, #40]'].map(load => ({
    file: 'results/extra/asm-v8-without-branch.s',
    changes: [['+0x270: ldr x6, [sp, #8]', load], ['+0xe4: b.vs #+0x2cc', '+0xe4: b.eq #+0x2cc']],
    expected: csetClaim })),
  // Before the loop a jump instead of the mask follows a comparison of the first element made through a register of
  // the vector unit, or through the stack: by a register of the other unit, by an instruction that only sets the
  // flags, by a store of a pair or of an x register, by a load of a byte of the element, by the base fp, by a load or
  // a store with a register offset, past stores of the bytes next to the bytes of the load, past a store by the other
  // base, past a store with a register offset or past a load of the same bytes, or from a store of a part of the bytes
  // of a load. When sp changes between the store and the load, the load takes other bytes.
  ...[[['scvtf d0, w6', 'fcmp d0, d1']], [['scvtf d0, w6', 'fcvtzs w9, d0', 'cmp w9, #0x80 (128)']],
    [['scvtf d0, w6', 'fcmpe d0, d1']], [['scvtf d0, w6', 'fccmp d0, d1, #0x0, ne', 'fcmp d0, d1']],
    [['scvtf d0, w6', 'fccmpe d0, d1, #0x0, ne', 'fcmp d0, d1']],
    [['str w6, [sp, #8]', 'ldr w9, [sp, #8]', 'cmp w9, #0x80 (128)']],
    [['stp x7, x6, [sp, #8]', 'ldr x9, [sp, #16]', 'cmp w9, #0x80 (128)']],
    [['str x6, [sp, #8]', 'ldrb w9, [sp, #9]', 'cmp w9, #0x80 (128)']],
    [['stur w6, [fp, #-40]', 'ldur w9, [fp, #-40]', 'cmp w9, #0x80 (128)']],
    [['str w6, [sp, #8]', 'ldr w9, [sp, x10]', 'cmp w9, #0x80 (128)']],
    [['str w6, [sp, x10]', 'ldr w9, [sp, #8]', 'cmp w9, #0x80 (128)']],
    [['str w6, [sp, #8]', 'str wzr, [sp, x10]', 'ldr w9, [sp, #8]', 'cmp w9, #0x80 (128)']],
    [['str w6, [sp, #8]', 'ldr w10, [sp, #8]', 'ldr w9, [sp, #8]', 'cmp w9, #0x80 (128)']],
    [['str w6, [sp, #8]', 'str wzr, [sp, #12]', 'str wzr, [sp, #4]', 'ldr w9, [sp, #8]', 'cmp w9, #0x80 (128)']],
    [['str w6, [sp, #8]', 'strb wzr, [sp, #12]', 'ldrb w9, [sp, #11]', 'cmp w9, #0x80 (128)']],
    [['str w6, [sp, #8]', 'stur wzr, [fp, #8]', 'ldr w9, [sp, #8]', 'cmp w9, #0x80 (128)']],
    [['str w6, [sp, #8]', 'str wzr, [sp, #12]', 'ldp w9, w10, [sp, #8]', 'cmp w9, #0x80 (128)']],
    [['stnp x7, x6, [sp, #8]', 'ldr x9, [sp, #16]', 'cmp w9, #0x80 (128)']],
    [['stp x6, x7, [sp, #8]', 'ldr x9, [sp, #16]', 'cmp w9, #0x80 (128)'], null],
    [['stp w6, w3, [sp, #8]', 'ldp w9, w10, [sp, #8]', 'cmp w10, #0x80 (128)'], null],
    [['stp x6, x6, [sp, #8]', 'ldr x9, [sp, #16]', 'cmp w9, #0x80 (128)']],
    [['str w6, [sp, #8]', 'str w3, [sp, #8]', 'ldp w9, w10, [sp, #8]', 'cmp w9, #0x80 (128)'], null],
    [['str w6, [sp, #8]', 'mov x10, x6', 'ldr x10, [sp], #16', 'ldr w9, [sp, #8]', 'cmp w9, #0x80 (128)'], null]]
    .map(([steps, expected = csetClaim]) => ({ file: 'results/extra/asm-v8-without-branch.s',
      changes: [['+0x94: ldr w6, [x4, x5]\n+0x98: cmp w6, #0x80 (128)', ['+0x91: ldr w6, [x4, x5]',
        ...steps.map((step, i) => `+0x${(0x92 + i).toString(16)}: ${step}`)].join('\n')],
      ['+0x9c: cset x7, ge', '+0x9c: b.ge #+0xa8'], ['+0xa0: neg w7, w7', '+0xa0: movz x6, #0x0'],
      ['+0xa4: and w6, w6, w7', '+0xa4: nop ']],
      expected })),
  // The read of an element loads a signed byte by a byte offset instead of an element of Int32Array
  { file: 'results/extra/asm-v8-without-branch.s',
    changes: [['+0xcc: ldr w8, [x9, x8, lsl #2]', '+0xcc: ldrsb w8, [x9, x8]']], expected: csetClaim },
  // A store of a pair between the read of an element in the loop and its comparison writes no register
  ...['stp x8, x5, [sp, #16]', 'stnp x8, x5, [sp, #16]'].map(store => ({ file: 'results/extra/asm-v8-without-branch.s',
    changes: [['+0xcc: ldr w8, [x9, x8, lsl #2]', `+0xcc: ldr w8, [x9, x8, lsl #2]\n+0xce: ${store}`]],
    expected: null })),
  // The jump over the addition leads to code after the method, which jumps back to the read before the addition
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0x190: b.lt #+0x1a8', '+0x190: b.lt #+0x29a'],
      ['+0x298: b #+0xbc', '+0x298: b #+0xbc\n+0x29a: b #+0x194']],
    expected: branchClaim },
  // An instruction changes the element between its read and the comparison
  { file: 'results/extra/asm-v8-with-branch.s',
    changes: [['+0xd8: cmp w9, #0x80 (128)', '+0xd6: eor w9, w9, #0x80\n+0xd8: cmp w9, #0x80 (128)']],
    expected: branchClaim },
  // The flag of the last comparison, inside the main loop, picks a jump over the zeroing of the element
  // instead of the mask
  { file: 'results/extra/asm-v8-without-branch.s',
    changes: [[/([^]*cset x(\d+), ge\n\+0x[0-9a-f]+: )neg w\2, w\2(\n\+0x([0-9a-f]+): )and (w\d+), \5, w\2/,
      (_, before, flag, after, at, element) => `${before}cbnz w${flag}, #+0x${(parseInt(at, 16) + 4).toString(16)}`
        + `${after}mov ${element}, wzr`]],
    expected: csetClaim },
  { file: 'results/extra/v8-branch-log.txt', changes: [after(/(отсортированный, с if +)[\d.]+/, '2.90')],
    expected: 'сортировка ускорила цикл с переходом больше чем вдвое' },
  otherNode('results/extra/v8-branch-log.txt', 'make record-node-branch-asm'),
  { file: 'results/extra/gc-layout.txt', changes: [['3-bit shift', '4-bit shift']],
    expected: 'сдвиг сжатых ссылок' },
  otherNode('results/extra/v8-node-version.txt', 'make record-node-asm'),
  { file: slides, changes: [['"charts/05-live-toggle.svg"', '"charts/none.svg"']], expected: undrawn },
  { file: slides, changes: [['src="charts/09-list-sum-times.2.svg"', 'src="charts/09-list-sum-times.7.svg"']],
    expected: undrawn },
  // An image may take its path from a definition of a reference, which the generator does not read
  { file: slides, changes: [[/\n## Цикл с if до и после сортировки\n/, '$&\n[plot]: charts/20-node-branch.svg\n']],
    expected: '«Цикл с if до и после сортировки» определена ссылка «[plot]: charts/20-node-branch.svg»' },
  { file: slides, changes: [[/\n## Цикл с if до и после сортировки\n/, '$&\n   [plot]: charts/20-node-branch.svg\n']],
    expected: '«Цикл с if до и после сортировки» определена ссылка «[plot]: charts/20-node-branch.svg»' },
  // A selector of a style starts like a definition
  { file: slides, changes: [[/\n## Цикл с if до и после сортировки\n/,
    '\n<style scoped>\n[data-marpit-fragment]:last-child { margin: 0; }\n</style>\n$&']], expected: null },
  { file: slides, changes: [['src="charts/09-list-sum-times.2.svg"', 'src=\'charts/09-list-sum-times.7.svg\'']],
    expected: `${undrawn}: slides/charts/09-list-sum-times.7.svg` },
  { file: slides, changes: [['src="charts/09-list-sum-times.2.svg"', 'src = "charts/09-list-sum-times.7.svg"']],
    expected: `${undrawn}: slides/charts/09-list-sum-times.7.svg` },
  { file: slides, changes: [['src="charts/09-list-sum-times.2.svg"', 'src=charts/09-list-sum-times.7.svg']],
    expected: `${undrawn}: slides/charts/09-list-sum-times.7.svg` },
  // An attribute before src holds > in its quotes
  { file: slides,
    changes: [['src="charts/09-list-sum-times.2.svg"', 'alt="v >= 1" src="charts/09-list-sum-times.7.svg"']],
    expected: `${undrawn}: slides/charts/09-list-sum-times.7.svg` },
  { file: slides,
    changes: [['src="charts/09-list-sum-times.2.svg"', "alt='a > b' src='charts/09-list-sum-times.7.svg'"]],
    expected: `${undrawn}: slides/charts/09-list-sum-times.7.svg` },
  // On a volume that ignores the case of names the path opens the chart, but another volume has no such file
  { file: slides, changes: [['src="charts/09-list-sum-times.2.svg"', 'src="Charts/09-list-sum-times.2.svg"']],
    expected: `${undrawn}: slides/Charts/09-list-sum-times.2.svg` },
  { file: slides, changes: [['<img data-marpit-fragment src="charts/09-list-sum-times.2.svg">',
    '<img data-marpit-fragment\n  src="charts/09-list-sum-times.7.svg">']],
    expected: `${undrawn}: slides/charts/09-list-sum-times.7.svg` },
  // A Markdown image whose text holds brackets in pairs or an escaped bracket, and a tag in capitals
  { file: slides, changes: [['![](charts/14-stride-100m.svg)', '![шаг [1] и \\] шаг 8](charts/none.svg)']],
    expected: `${undrawn}: slides/charts/none.svg` },
  { file: slides, changes: [['<img data-marpit-fragment src="charts/09-list-sum-times.2.svg">',
    '<IMG data-marpit-fragment SRC="charts/09-list-sum-times.7.svg">']],
    expected: `${undrawn}: slides/charts/09-list-sum-times.7.svg` },
  { file: slides, changes: [['src="qr.svg"', 'src="none.svg"']],
    expected: 'ссылается на несуществующий файл: slides/none.svg' },
  // An empty path or the path of a directory shows no picture
  { file: slides, changes: [['src="qr.svg"', 'src=""']], expected: 'ссылается на картинку без пути' },
  { file: slides, changes: [['src="qr.svg"', 'src="charts"']],
    expected: 'ссылается на каталог slides/charts, а не на файл' },
  // The page of make slides-fit takes a path from the root from the root of the file system
  { file: slides, changes: [['src="qr.svg"', 'src="/qr.svg"']], expected: 'ссылается на путь от корня /qr.svg' },
  // A Markdown image with an empty path and a tag without src show no picture too
  { file: slides, changes: [['![](charts/14-stride-100m.svg)', '![]()']], expected: 'ссылается на картинку без пути' },
  { file: slides, changes: [['src="qr.svg"', 'data-src="qr.svg"']], expected: 'ссылается на картинку без пути' },
  // A path from the directory of the slides names a chart all the same
  { file: slides, changes: [['"charts/05-live-toggle.svg"', '"./charts/none.svg"']],
    expected: `${undrawn}: slides/charts/none.svg` },
  // A picture on two slides: the generator names every slide that embeds it
  { file: slides, changes: sharedPictureLost, expected: `«Шаг 1 и шаг 8 на 100 млн чисел» ${undrawn}` },
  { file: slides, changes: sharedPictureLost, expected: `«Осталась одна загадка» ${undrawn}` },
  // The chart gets another name, and the slides still show the picture that an earlier run drew under the old one
  { file: 'charts/build.mjs', changes: [["charts['14-stride-100m'] =", "charts['14-stride-100m-renamed'] ="]],
    expected: `${undrawn}: slides/charts/14-stride-100m.svg` },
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
  { file: slides, changes: [otherNumber(/(независимы\. Шаг 8 быстрее в )(\d+)/)],
    expected: 'на слайде «Почему шаг 8 быстрее в 9 раз, а не в 8» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(\*\*×)(\d+(?:,\d)?)(?= медленнее\*\*)/)],
    expected: 'на слайде «Три акта в числах» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(\*\*×)(\d+(?:,\d)?)(?= быстрее\*\*)/)],
    expected: 'на слайде «Три акта в числах» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(s = \(s \+ a\[i\]\) \^ m<\/code><\/td>\s*<td>[^\n]*<td>)(\d+,\d+)/)],
    expected: 'на слайде «Что изменится, если переставить сложение и XOR?» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(<td>3<\/td><td>\d+(?:,\d+)? мс<\/td><td>)(\d+(?:,\d+)?)/)],
    expected: 'на слайде «Контроль: тот же код с весом 3» не хватает чисел' },
  { file: 'results/jmh/TogglesBench.json',
    changes: [retimed('staticFinal', { weight: '3', size: '10000000' }, fiftyNanoseconds)],
    expected: 'с весом 3 вызов со static final на 10 млн элементов дольше 1 мс». Значения: 0,00005' },
  ...['1000', '100000', '10000000'].map(size => ({ file: 'results/jmh/TogglesBench.json',
    changes: [staticTimeAtFieldMultiple({ weight: '3', size }, 1.095)],
    expected: `${size} элементов: изменение времени относительно поля объекта 9,5 %` })),
  { file: 'results/jmh/TogglesBench.json',
    changes: [staticTimeAtFieldMultiple({ weight: '3', size: '1000' }, 0.85)], expected: slowerInMainRun },
  { file: 'results/jmh/TogglesBench.json',
    changes: [staticTimeAtFieldMultiple({ weight: '3', size: '1000' }, 1.105)], expected: null },
  { file: 'results/jmh/TogglesBench.json',
    changes: [staticTimeAtFieldMultiple({ weight: '3', size: '10000000' }, nextPercentMultiplier)],
    expected: noted, line: notedWith(weight3Percent + 1) },
  { file: 'results/jmh/TogglesBench.json',
    changes: [retimed('beanField', { weight: '3', size: '10000000' }, fasterField)],
    expected: noted, line: notedWith(weight3Percent + 1) },
  // Changing the time for 100 thousand elements must leave the percentage for 10 million elements unchanged
  { file: 'results/jmh/TogglesBench.json',
    changes: [staticTimeAtFieldMultiple({ weight: '3', size: '100000' }, nextPercentMultiplier)], expected: null },
  // Each weight in SHIFT_WEIGHTS can set either endpoint of the range.
  // Adding 1.46 points to the rounded maximum should raise it by one point. Rounding to tenths first would add two.
  // Adding 0.6 points to the maximum should raise it by one point. Math.floor would leave the maximum unchanged.
  // The generator should round halfOfLeast + 0.46 down to halfOfLeast. Math.ceil would add one point.
  ...[...SHIFT_WEIGHTS.map(weight => [weight, 1.46]), [SHIFT_WEIGHTS[0], 0.6]].map(([weight, above]) => ({
    file: weights, changes: [controlTimeAtPercent(weight, greatestIncrease + above)],
    expected: lacks(weightSlide), line: lackingOnWeightSlide(`${greatestIncrease + 1} %`) })),
  ...SHIFT_WEIGHTS.map(weight => ({ file: weights, changes: [controlTimeAtPercent(weight, halfOfLeast + 0.46)],
    expected: lacks(weightSlide), line: lackingOnWeightSlide(halfOfLeast) })),
  // The increase in the main run must not extend either end of the range for SHIFT_WEIGHTS
  { file: weights, changes: SHIFT_WEIGHTS.map(weight => controlTimeAtPercent(weight, aboveBoth() + 0.2)),
    expected: lacks(weightSlide), line: lackingOnWeightSlide(aboveBoth()) },
  { file: weights, changes: SHIFT_WEIGHTS.map(weight => controlTimeAtPercent(weight, belowBoth() + 0.46)),
    expected: lacks(weightSlide), line: lackingOnWeightSlide(`${belowBoth()} %`) },
  // The slide says staticFinal takes longer than beanField for each weight in SHIFT_WEIGHTS.
  // A 0.4% increase meets that condition but rounds to 0% in the range.
  ...[...SHIFT_WEIGHTS.map(weight => [weight, -15]), [SHIFT_WEIGHTS[0], 0]].map(([weight, percent]) => ({
    file: weights, changes: [controlTimeAtPercent(weight, percent)],
    expected: unconfirmedTimes, line: longerWith(weight, percent) })),
  { file: weights, changes: [controlTimeAtPercent(SHIFT_WEIGHTS[0], 0.4)],
    expected: lacks(weightSlide), line: lackingOnWeightSlide(0) },
  // The control measured the weight 11 on another array, or a row of the weight 13 has a parameter that the lookup
  // does not name
  { file: weights, changes: [named('weight 11 on a million longs',
    text => text.replace(/"size" : "10000000",(\s+"weight" : "11")/g, '"size" : "1000000",$1'))],
    expected: '{"weight":11,"size":10000000}: найдено результатов: 0, нужен один' },
  // A parameter of the record with the name of a property of every object
  { file: weights, changes: [named('a parameter constructor of the weight 13', text => {
    const rows = JSON.parse(text);
    const at = rows.findIndex(row => row.params?.weight === '13');
    rows[at] = { ...rows[at], params: { ...rows[at].params, constructor: 'plain' } };
    return JSON.stringify(rows, null, 4);
  })],
    expected: 'поиск не задаёт параметры записи: constructor' },
  { file: weights, changes: [named('a parameter of the weight 13 with two values', text => {
    const rows = JSON.parse(text);
    const at = rows.findIndex(row => row.params?.weight === '13');
    rows.splice(at + 1, 0, { ...rows[at], params: { ...rows[at].params, fill: 'sorted' } });
    rows[at] = { ...rows[at], params: { ...rows[at].params, fill: 'random' } };
    return JSON.stringify(rows, null, 4);
  })],
    expected: 'поиск не задаёт параметры записи: fill' },
  // The main record of StrideBench takes the flag that only StrideVectorized must have
  { file: 'results/jmh/StrideBench.json', changes: [named('the flag of vectorization in the main record',
    text => text.replace('"jvmArgs" : [',
      '"jvmArgs" : [\n            "-XX:AutoVectorizationOverrideProfitability=2",'))],
    expected: 'основной замер StrideBench идёт без AutoVectorizationOverrideProfitability' },
  // The record of mapLookup gives the time of a batch of two calls, or it samples the calls instead of averaging them
  ...[['measurementBatchSize', 2], ['mode', 'sample']].map(([key, value]) => ({ file: 'results/jmh/FlagsBench.json',
    changes: [named(`mapLookup on a million with ${key} ${value}`, text => {
      const rows = JSON.parse(text);
      const at = rows.findIndex(row => row.benchmark.endsWith('.mapLookup') && row.params?.size === '1000000');
      rows[at] = { ...rows[at], [key]: value };
      return JSON.stringify(rows, null, 4);
    })],
    expected: 'FlagsBench.mapLookup {"size":1000000}: время одного вызова даёт режим avgt с пакетом из одного вызова',
  })),
  { file: weights, changes: [named('a third parameter of the weight 13',
    text => text.replace(/("weight" : "13")/, '$1,\n            "fill" : "random"'))],
    expected: 'поиск не задаёт параметры записи: fill' },
  // Both weights get an increase above 2% and an increase below 2%.
  // A 1.99% increase would reach the limit if the generator rounded to tenths before comparing.
  ...[...MADD_WEIGHTS.map(weight => [weight, 2.5]), [MADD_WEIGHTS[0], -2.5]].map(([weight, percent]) => ({
    file: weights, changes: [controlTimeAtPercent(weight, percent)],
    expected: unconfirmedTimes, line: closeTimes(weight, percent) })),
  ...[...MADD_WEIGHTS.map(weight => [weight, 1.5]), [MADD_WEIGHTS[0], -1.5], [MADD_WEIGHTS[0], 1.99]]
    .map(([weight, percent]) => ({ file: weights, changes: [controlTimeAtPercent(weight, percent)], expected: null })),
  ...[[oneMadd, 1], [threeMadds, 3]].map(([change, found]) => ({ file: 'results/extra/asm-score.s', changes: [change],
    expected: `в основном цикле score две инструкции madd». Значения: ${found}` })),
  { file: 'results/extra/asm-score.s', changes: [earlierLoop], expected: null },
  // The main loop and the outer loop of score end with a jump on the sign of a difference
  { file: 'results/extra/asm-score.s',
    changes: [['+0x108: cmp w12, w14', '+0x108: sub w9, w12, w14'],
      ['+0x10c: b.lt #+0xb0', '+0x10c: tbnz w9, #31, #+0xb0'], ['+0x118: cmp w12, w10', '+0x118: sub w9, w12, w10'],
      ['+0x11c: b.lt #+0x94', '+0x11c: tbnz w9, #31, #+0x94']],
    expected: null },
  // For each way to multiply, the test tries all changes on one weight and one change on each remaining weight
  ...[[MADD_WEIGHTS[0], oneMadd, 1], [MADD_WEIGHTS[0], threeMadds, 3],
    ...MADD_WEIGHTS.slice(1).map(weight => [weight, oneMadd, 1])].map(([weight, change, found]) => ({
    file: `results/extra/asm-score-static-weight${weight}.s`, changes: [change],
    expected: unconfirmedListing, line: loopCounts(weight, mnemonic('madd'), found) })),
  ...ADD_WEIGHTS.flatMap((weight, at) => shiftedAddChanges(addShift(weight)).slice(0, at === 0 ? undefined : 1)
    .map(([change, madds, adds]) => ({
      file: `results/extra/asm-score-static-weight${weight}.s`, changes: [change],
      expected: unconfirmedListing,
      line: loopCounts(weight, `${mnemonic('add')}.*${shiftBy(addShift(weight))}`, `madd: ${madds}, add[^:]*: ${adds}`),
    }))),
  ...acceptedShiftedAddChanges(addShift(ADD_WEIGHTS[0])).map(change => ({
    file: `results/extra/asm-score-static-weight${ADD_WEIGHTS[0]}.s`, changes: [change], expected: null })),
  ...shiftedSubChanges.map(([change, madds, pairs]) => ({
    file: 'results/extra/asm-score-static-weight7.s', changes: [change],
    expected: unconfirmedListing,
    line: loopCounts(7, `${shiftBy(3)}.*${mnemonic('sub')}`, `madd: ${madds}, пар[^:]*: ${pairs}`) })),
  ...acceptedSubResults
    .map(change => ({ file: 'results/extra/asm-score-static-weight7.s', changes: [change], expected: null })),
  { file: slides, changes: [otherNumber(/(В этом замере вызов со static final на )(\d+)/, { notes: true })],
    expected: noted },
  ...[/(С весами )(\d+)(?= и \d+ в обоих циклах)/, /(С весами \d+ и )(\d+)(?= в обоих циклах)/,
    /(времена двух вызовов различаются меньше чем на )(\d+)/]
    .map(pattern => ({ file: slides, changes: [otherNumber(pattern, { notes: true })], expected: noted })),
  { file: slides, changes: [otherNumber(/(<p class="riddle"[^>]*>Добавили )(\d+)/)],
    expected: 'на слайде «Чего мы пока не знаем» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(Проход стал короче на )(\d+)/)],
    expected: 'на слайде «Чего мы пока не знаем» не хватает чисел' },
  // The generator passes when only the way to write a number or the words around it change
  { file: slides,
    changes: [onSlide('Куда сборка мусора перенесла объекты', /(объектов лежат )в порядке списка/,
      '$1в том же порядке, что и список')],
    expected: null },
  // A digit inside the name L1 is not a number: the slide passes without both mentions of L1
  { file: slides,
    changes: [onSlide('Сколько ждать одно чтение: кэш и память', /кэша L1/g, 'самого быстрого кэша', { times: 2 })],
    expected: null },
  { file: slides, changes: [[/(\d) %(\.<br>Почему\?)/, '$1%$2']], expected: null },
  { file: slides, changes: [beforeUnit('no space', '')], expected: null },
  // The generator must ignore the pass time inside inline code
  { file: slides, changes: [onSlide(mixSlide, /(→ )([\d,]+ мс)/, '$1`$2`')], expected: lacks(mixSlide) },
  { file: slides, changes: [noBreakSpacesInNumbers], expected: null },
  { file: slides, changes: [noSpacesInNumbers], expected: null },
  { file: slides, changes: [[/<mark>(\d+,\d+) нс<\/mark>/, '<mark>**$1** нс</mark>']], expected: null },
  { file: slides, changes: [[/<mark>(\d+,\d+) нс<\/mark>/, '<mark class="time">$1</mark> нс']], expected: null },
  { file: slides, changes: [beforeUnit('thin space', '\u2009')], expected: null },
  { file: slides, changes: [beforeUnit('tab', '\t')], expected: null },
  { file: slides, changes: [[/\*\*×(\d)/, '**× $1']], expected: null },
  { file: slides, changes: [hyphensInRanges], expected: null },
  { file: slides, changes: [[/меньше (\d+,\d+<\/td>)/, '< $1']], expected: null },
  // The generator refuses a unit on the next line and a number on another slide, in a title, in a style,
  // without its unit or without its sign
  { file: slides, changes: [beforeUnit('line break', '\n')], expected: `не хватает чисел: «${staticZero} нс»` },
  { file: slides, changes: [conclusionOnPreviousSlide],
    expected: 'на слайде «Сколько ждать одно чтение: кэш и память» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(\| независимые проходы \| [^|]+\| [^|]+\| в )(\d+)/)],
    expected: 'на слайде «Почему шаг 8 быстрее в 9 раз, а не в 8» не хватает чисел' },
  { file: slides, changes: [[/(<mark>\d+,\d+) нс(<\/mark>)/, '$1 мс$2']],
    expected: `не хватает чисел: «${staticZero} нс»` },
  { file: slides, changes: [[/\*\*×(\d)/, '**$1']], expected: 'на слайде «Три акта в числах» не хватает чисел: «×' },
  { file: slides, changes: [[/(\d) %(\.<br>Почему\?)/, '$1$2']],
    expected: 'на слайде «Чего мы пока не знаем» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(элемент стоит ему )(\d+,\d+)/)],
    expected: 'на слайде «Цикл с переходом и цикл с cmov в тактах» не хватает чисел' },
  // The table and the conclusion under it name this number, so the slide must show it twice
  { file: slides,
    changes: [otherNumber(/(<code>if<\/code>: переход<\/td><td>отсортированные<\/td><td>[^<]+<\/td><td>)(\d+,\d+)/)],
    expected: '(нужно 2, есть 1)' },
  { file: slides, changes: [[/(## Обход списка до и после сортировки\n)\n(<div class="answer">)/, '$1\nЗамер:\n\n$2']],
    expected: 'стоит не сразу после заголовка и пустой строки' },
  { file: slides, changes: [[/\*\*×(\d)/, '**$1'], [/\*\*×(\d+(?:,\d)? быстрее)/, '**$1']],
    expected: 'на слайде «Три акта в числах» не хватает чисел', once: true },
  ...['strong', 'b', 'em', 'i'].map(tag => ({
    file: slides, changes: [[/<mark>(\d+,\d+) нс<\/mark>/, `<mark><${tag}>$1</${tag}> нс</mark>`]], expected: null,
  })),
  { file: slides, changes: [['## Три акта в числах\n', '## Три акта\n']],
    expected: 'слайдов с заголовком «Три акта в числах»: 0, нужен один', once: true },
  // When a slide is renamed, the generator reports extra numbers under its new title
  { file: slides, changes: [['## Три акта в числах\n', '## Три акта\n']], expected: '«Три акта» лишние числа: ' },
  { file: slides, changes: [['## Что унести с собой\n', '## Три акта в числах\n']],
    expected: 'слайдов с заголовком «Три акта в числах»: 2, нужен один' },
  // The condition of the riddle: the period, the distance and the two times of the pass
  { file: slides, changes: [onSlide('Чего мы пока не знаем', /(\d\d \d\d)(\d)( итераци)/, nextDigit)],
    expected: 'на слайде «Чего мы пока не знаем» не хватает чисел' },
  { file: slides, changes: [onSlide('Чего мы пока не знаем', /(на )(\d+)( байта дальше)/, nextNumber)],
    expected: 'на слайде «Чего мы пока не знаем» не хватает чисел' },
  { file: slides, changes: [onSlide('Чего мы пока не знаем', /(дальше: \d+,)(\d)( → )/, nextDigit)],
    expected: 'на слайде «Чего мы пока не знаем» не хватает чисел' },
  { file: slides, changes: [onSlide('Чего мы пока не знаем', /( → \d+,)(\d)( мс\.)/, nextDigit)],
    expected: 'на слайде «Чего мы пока не знаем» не хватает чисел' },
  // Each case changes one G1 measurement in the speaker notes or in the record
  ...[/(перенесла только )(\d+)(?= % объектов списка)/, /(После сборки у \d+,)(\d)(?= млн пар)/,
    /(До сборки в )(\d+)(?= парах соседи)/, /(вплотную: в )(\d+)(?= второй объект шёл перед первым)/,
    /(перед первым, в )(\d+)(?= — за ним)/]
    .map(pattern => ({ file: slides, changes: [otherNumber(pattern, { notes: true })], expected: noted })),
  // Both shares round to one percentage point below the value in the notes.
  // Rounding the second share to tenths first would give the value in the notes.
  ...[1.4, 0.54].map(below => ({
    file: gcLayout,
    changes: [g1Count(`share ${below} points below rounded percentage`, 'GC', 'moved', movedCount(below))],
    expected: noted, line: notedWith(movedPercent - 1),
  })),
  { file: gcLayout,
    changes: [g1Count(`share ${tiedShare} %`, 'GC', 'moved', () => Math.ceil(g1Objects * tiedShare / 100))],
    expected: noted, line: notedWith(Math.round(tiedShare)) },
  ...pairCounts.map(count => ({ file: gcLayout, changes: [g1Count(`= ${count}`, 'GC', 'next before', () => count)],
    expected: noted, line: notedWith(inMillions(count)) })),
  // The notes count pairs in reverse order after GC, so changing `next after` must not affect that count
  { file: gcLayout,
    changes: [g1Count('= objects - 1 - next before', 'GC', 'next after',
      () => g1Objects - 1 - g1Recorded('GC', 'next before'))],
    expected: null },
  { file: gcLayout, changes: [g1Count('+ 1', 'sort', 'next after', recorded => recorded + 1)], expected: noted,
    line: notedWith(pairsAfter + pairsAhead + 1, pairsAhead, pairsAfter + 1) },
  { file: gcLayout, changes: [g1Count('+ 1', 'sort', 'next before', recorded => recorded + 1)], expected: noted,
    line: notedWith(pairsAfter + pairsAhead + 1, pairsAhead + 1, pairsAfter) },
  ...[[g1EqualPasses, recordedPass(' -Xmn2g'), recordedPass(' -Xmn2g')],
    ...[0, 1].map(more => [g1LargeAtDefault(more), recordedPass(), recordedPass() + more]),
  ].map(([change, plain, large]) => ({
    file: gcLayout, changes: [change], expected: unconfirmed, line: passOrderWith(plain, large),
  })),
  // The record of one run of G1 holds a list of another size than the one that chart 27 names
  ...['after it 1', 'after it 0'].map(collections => ({
    file: gcLayout,
    changes: [[`objects 10000000, collections before the fill of the list 0, ${collections}`,
      `objects 11000000, collections before the fill of the list 0, ${collections}`]],
    expected: 'в обоих запусках пробы G1 список на 10 млн объектов', args: ['27'],
  })),
  // A time per read of the cache ladder disagrees with the time of its pass, or the time of a pass with its time per
  // read: the probe divided the time by another number of reads
  { file: 'results/extra/cache-probe.txt', changes: [after(/( {2}64 MB +[\d.,]+ ms +)[\d.,]+/, '55.00')],
    expected: 'extra/cache-probe.txt, 64 MB: время чтения', args: ['29'] },
  { file: 'results/extra/cache-probe.txt', changes: [after(/( {2}16 KB +)[\d.,]+/, '27.584')],
    expected: 'extra/cache-probe.txt, 16 KB: время чтения', args: ['29'] },
  // The check of all rows finds a row that disagrees with its total time: a dependent chain, a chase, a step of 8
  // longs, a long and a short step of StrideProbe, a smaller array, a chase over 4 MB and a loop over the content
  { file: 'results/extra/cache-probe.txt', changes: [after(/( {2}extra read at \+64 B every hop +)[\d.,]+/, '26.958')],
    expected: 'extra/cache-probe.txt, extra read at +64 B every hop: время блока' },
  { file: 'results/extra/stride-probe.txt', changes: [after(/( {2}step 120 B +[\d.,]+ ms +)[\d.,]+/, '1.06')],
    expected: 'extra/stride-probe.txt, step 120 B: время чтения' },
  { file: 'results/extra/cache-probe.txt',
    changes: [after(/( {2}100M longs, 1 sum, every eighth long +[\d.,]+ ms +)[\d.,]+/, '0.473')], expected: probeRows },
  { file: 'results/extra/stride-probe.txt', changes: [after(/( {2}192 B +[\d.,]+ ms +)[\d.,]+/, '2.16')],
    expected: probeRows },
  { file: 'results/extra/stride-probe.txt', changes: [after(/( {2}72 B +[\d.,]+ ms +)[\d.,]+/, '1.07')],
    expected: probeRows },
  { file: 'results/extra/stride-probe.txt', changes: [after(/(array of 8 MB\n {2}64 B +[\d.,]+ ms +)[\d.,]+/, '0.01')],
    expected: probeRows },
  { file: 'results/extra/cache-probe.txt', changes: [after(/( {2}then a read at \+32 B +[\d.,]+ ms +)[\d.,]+/, '2.03')],
    expected: probeRows },
  { file: 'results/extra/cache-probe.txt', changes: [after(/( {2}random, 64 B +[\d.,]+ ms +)[\d.,]+/, '0.95')],
    expected: probeRows },
  // The same check finds rows of the cache ladder, of the parallel chains and of the sums, in the record of the probe
  // and in the run with the listings
  { file: 'results/extra/cache-probe.txt', changes: [after(/( {2}64 MB +[\d.,]+ ms +)[\d.,]+/, '55.00')],
    expected: probeRows },
  { file: 'results/extra/cache-probe.txt', changes: [after(/( {2}4 chains +[\d.,]+ ms +)[\d.,]+/, '12.93')],
    expected: probeRows },
  { file: 'results/extra/cache-probe.txt', changes: [after(/( {2}64 KB, 1 sum +[\d.,]+ ms +)[\d.,]+/, '0.133')],
    expected: probeRows },
  { file: 'results/extra/cache-probe.txt', changes: [after(/( {2}100M longs, 2 sums +[\d.,]+ ms +)[\d.,]+/, '0.070')],
    expected: probeRows },
  { file: 'results/extra/asm-sums-log.txt',
    changes: [after(/( {2}100M longs, 1 sum, every eighth long +[\d.,]+ ms +)[\d.,]+/, '0.473')], expected: probeRows },
  // A row of StrideProbe without a step in its name
  { file: 'results/extra/stride-probe.txt', changes: [[/^ {2}512 B( +)/m, '  512 bytes$1']],
    expected: 'extra/stride-probe.txt, 512 bytes: число чтений или блоков строки неизвестно' },
  // A row per read of CacheProbe that the rules do not name: another loop of the sums on the small array and on the
  // large one, another read after the first one over 4 MB and a row of a new group
  { file: 'results/extra/cache-probe.txt',
    changes: [[/( {2}64 KB, 8 sums .*\n)/, '$1  64 KB, 1 sum, step 8      2.220 ms    0.265 ns per read\n']],
    expected: 'extra/cache-probe.txt, 64 KB, 1 sum, step 8: число чтений или блоков строки неизвестно' },
  { file: 'results/extra/asm-sums-log.txt',
    changes: [[/( {2}100M longs, 8 sums .*\n)/, '$1  100M longs, 1 sum, step 8    11.818 ms    0.118 ns per read\n']],
    expected: 'extra/asm-sums-log.txt, 100M longs, 1 sum, step 8: число чтений или блоков строки неизвестно' },
  { file: 'results/extra/cache-probe.txt',
    changes: [[/( {2}then a read at \+32 B .*\n)/, '$1  then two reads at +32 B    121.836 ms    4.07 ns per read\n']],
    expected: 'extra/cache-probe.txt, then two reads at +32 B: число чтений или блоков строки неизвестно' },
  { file: 'results/extra/cache-probe.txt',
    changes: [[/\n$/, '\nnew group\n  one read                                  10.000 ms     1.00 ns per read\n']],
    expected: 'extra/cache-probe.txt, one read: число чтений или блоков строки неизвестно' },
  { file: 'results/extra/cache-probe.txt', changes: [longChain('the same time per read', ns => ns)], expected: null },
  // A read from memory takes 55.02 times as long as one from L1 by the total times and 54.96 times by the times rounded
  // to 0.01 ns: 60 and 50 to the nearest ten. When the slide shows 60 already, the times give 45.01 and 44.96.
  { file: 'results/extra/cache-probe.txt',
    changes: [['16 KB', '57.584', '1.92'], ['32 KB', '56.600', '1.89'], ['64 KB', '55.808', '1.86'],
      ['128 KB', '58.248', '1.94'], ['512 MB', ...memoryRatio === 60 ? ['3074.005', '104.70'] : ['2514.695', '85.65']]]
      .map(([size, ms, ns]) => [new RegExp(`\\n {2}${size} .*`), `\n  ${size}  ${ms} ms  ${ns} ns per read`]),
    expected: `на слайде «Сколько ждать одно чтение: кэш и память» не хватает чисел: «${memoryRatio}»` },
  { file: 'results/extra/cache-probe.txt', changes: [longChain('1 ns more per read', ns => ns + 1)],
    expected: 'extra/cache-probe.txt, 6400 MB: время чтения' },
  // An array without blocks: the chart does not draw it, and a group of it fails too
  { file: 'results/extra/cache-probe.txt',
    changes: [[/(\n {2}16 KB .*)/, '$1\n  0 KB  50.000 ms  2.00 ns per read']], args: ['29'],
    expected: 'extra/cache-probe.txt, 0 KB: в строке нет ни одного чтения или блока',
    intact: 'slides/charts/29-cache-ladder.svg' },
  { file: 'results/extra/stride-probe.txt',
    changes: [[/\n$/, '\narray of 0 MB\n  64 B  4.000 ms  1.90 ns per block\n']],
    expected: 'extra/stride-probe.txt, 64 B: в строке нет ни одного чтения или блока' },
  { file: 'results/extra/stride-probe.txt', changes: [['Array of 100 million longs', 'Array of 10 million longs']],
    expected: 'проба шагов в записи идёт по массиву на 100 млн чисел' },
  // A row without its last column and a row without its indent
  { file: 'results/extra/cache-probe.txt', changes: [[/\n {2}64 MB .*/, '\n  64 MB  1000.000 ms']],
    expected: 'extra/cache-probe.txt: строка «64 MB  1000.000 ms» не разобрана' },
  { file: 'results/extra/stride-probe.txt',
    changes: [[/(array of 256 MB\n[^]*?\n) {2}(256 B .*)/, '$1$2']],
    expected: 'extra/stride-probe.txt: строка «256 B' },
  // The step 16 stands in the description of the pass and in the name of the section that the slide links to
  { file: slides, changes: [onSlide('Чего мы пока не знаем', /(шаг(?:ом)? )16(?!\d)/g, '$117', { times: 2 })],
    expected: 'на слайде «Чего мы пока не знаем» не хватает чисел' },
  { file: 'results/extra/cache-probe.txt', changes: [halfwayGain], expected: `«${shorterBy} %» (нужно` },
  { file: slides,
    changes: [onSlide('Куда сборка мусора перенесла объекты', /(После сборки все )(\d+)( млн)/, nextNumber)],
    expected: lacks('Куда сборка мусора перенесла объекты') },
  { file: slides, changes: [otherNumber(/(а с большим молодым поколением их там )(\d+)/, { notes: true })],
    expected: noted },
  { file: slides,
    changes: [onSlide('Node.js: поле нужно не всем объектам', /(обход в [\d,]*)(\d)( раз)/, nextDigit)],
    expected: 'на слайде «Node.js: поле нужно не всем объектам» не хватает чисел' },
  { file: 'results/node/shapes-real.txt', changes: [steady(halfwaySlowdown)], expected: `«${roundedUp} раз» (нужно` },
  ...[[/^(Суммируем a у )(\d+)( объектов)/, '$12000$3'], [/^(Суммируем )a( у )/, '$1x$2']]
    .map(change => ({ file: 'results/node/shapes-real.txt', changes: [change],
      expected: 'в замере складывают значения поля a у ' })),
  { file: slides,
    changes: [onSlide('Почему шаг 8 быстрее в 9 раз, а не в 8', /(чисел \| шаг )(1)( \|)/, nextNumber)],
    expected: lacks('Почему шаг 8 быстрее в 9 раз, а не в 8') },
  // The hint with the commands of this slide names the stride 8 too, and it must not hide the change
  { file: slides, changes: [strideBesideHint], expected: lacks('Шаг 1 и шаг 8 на маленьком массиве') },
  { file: slides,
    changes: [onSlide('Большой массив: куда делся выигрыш шага 8?', /(Шаги )(4)( и 8 читают)/, nextNumber)],
    expected: lacks('Большой массив: куда делся выигрыш шага 8?') },
  { file: 'results/machine.txt', changes: [shortLine], expected: 'шаги 4 и 8 читают одни и те же линии кэша' },
  { file: slides, changes: [onSlide('Контроль: тот же код с весом 3', /(<tr><td>)(0)(<\/td>)/, nextNumber)],
    expected: lacks('Контроль: тот же код с весом 3') },
  { file: slides,
    changes: [onSlide('Контроль: тот же код с весом 3', /(<tr data-marpit-fragment><td>)(3)(<\/td>)/, nextNumber)],
    expected: lacks('Контроль: тот же код с весом 3') },
  ...[/(С весами )(3)(, 5, 7 и 9)/, /(С весами 3, )(5)(, 7 и 9)/, /(С весами 3, 5, )(7)( и 9)/,
    /(С весами 3, 5, 7 и )(9)( C2)/, /(final` на )(\d+)(–\d+ % дольше)/, /(final` на \d+–)(\d+)( % дольше)/,
    /(С весами )(11)( и 13 умножение)/, /(С весами 11 и )(13)( умножение)/]
    .map(pattern => ({ file: slides, changes: [onSlide(weightSlide, pattern, nextNumber)],
      expected: lacks(weightSlide) })),
  { file: slides, changes: [onSlide('Контроль: тот же код с весом 3', /(меньше чем на )(\d+)( %\.)/, nextNumber)],
    expected: lacks('Контроль: тот же код с весом 3') },
  { file: slides, changes: [onSlide('Проверим по машинному коду', /(Вес )(0)( в `static final`)/, nextNumber)],
    expected: lacks('Проверим по машинному коду') },
  { file: slides, changes: [onSlide('Три акта в числах', /(C2 убрал цикл с весом )(0)()/, nextNumber)],
    expected: lacks('Три акта в числах') },
  { file: slides,
    changes: [onSlide('Вес 0.0 в static final double', /(С весом )(0)( в `static final long`)/, nextNumber)],
    expected: lacks('Вес 0.0 в static final double') },
  { file: slides,
    changes: [onSlide('В Node.js на 100 млн чисел шаг 32 медленнее шага 16', /(это шаг )(32)()/, nextNumber)],
    expected: lacks('В Node.js на 100 млн чисел шаг 32 медленнее шага 16') },
  ...[/(шаг в )(128)( байт идёт)/, /(шага в )(64)( байта\.)/, /(число занимает )(4)( байта)/, /(байта — шаг )(16)(\.)/]
    .map(pattern => ({
      file: slides,
      changes: [onSlide('В Node.js на 100 млн чисел шаг 32 медленнее шага 16', pattern, nextNumber)],
      expected: lacks('В Node.js на 100 млн чисел шаг 32 медленнее шага 16'),
    })),
  { file: 'results/node/stride.txt', changes: [nodeFarStride(1.1)],
    expected: 'время шага 32 превышает время шага 16 более чем в 1,15 раза' },
  // The records hold two decimals. In doubles 6 * 1.15 is 6.8999999999999995, so 6.90 > 6.00 * 1.15 wrongly passes.
  { file: 'results/node/stride.txt', changes: [strideTimes('6.00', '6.90')],
    expected: 'время шага 32 превышает время шага 16 более чем в 1,15 раза', args: ['22'] },
  // In doubles 1.4 * 1.3 is 1.8199999999999998
  { file: 'results/node/constant.txt', changes: [steady(after(/(литерал 0 в коде +)[\d.]+/, '1.82')),
    steady(after(/(пустой цикл +)[\d.]+/, '1.40')), steady(after(/(значение из параметра +)[\d.]+/, '2.50'))],
    expected: 'с нулём в коде время прохода превышает время пустого цикла более чем в 1,3 раза', args: ['18'] },
  // In doubles 2.05 * 0.6 is 1.2299999999999998
  { file: 'results/node/constant.txt', changes: [steady(after(/(литерал 0 в коде +)[\d.]+/, '1.23')),
    steady(after(/(значение из параметра +)[\d.]+/, '2.05'))],
    expected: 'с нулём в коде проход быстрее, чем с параметром, но занимает больше 60 % его времени', args: ['18'] },
  // Chart 18 alone checks the conditions of its record: the feature is off, and the array holds a million elements
  { file: 'results/node/constant.txt', changes: [[/^MASK=0,/, 'MASK=1,']],
    expected: 'в замере фича выключена: MASK=0', args: ['18'] },
  { file: 'results/node/constant.txt', changes: [['массив на 1000000 элементов', 'массив на 100000 элементов']],
    expected: 'время прохода в записи снято на массиве из миллиона элементов', args: ['18'] },
  // In doubles 1.40 < 1.12 * 1.25 holds
  { file: 'results/node/branch.txt', changes: [steady(after(/(случайный, без if +)[\d.]+/, '1.12')),
    steady(after(/(отсортированный, без if +)[\d.]+/, '1.40'))],
    expected: 'в Node без if времена на двух порядках данных различаются меньше чем на 25 %', args: ['20'] },
  // In doubles 12 / 10 - 1 is 0.19999999999999996
  { file: 'results/node/locality.txt', changes: [
    steady(after(/(Молодое поколение увеличено[^]*?объекты в порядке создания +)[\d.]+/, '10.0')),
    steady(after(/(Молодое поколение увеличено[^]*?после сборки мусора +)[\d.]+/, '12.0'))],
    expected: 'с большим молодым поколением после сборки и в порядке создания времена различаются меньше чем на 20 %',
    args: ['21'] },
  { file: slides,
    changes: [onSlide('В Java на 100 млн чисел шаг 16 медленнее шага 8', /(из каждых )(\d+)( байт один)/, nextNumber)],
    expected: lacks('В Java на 100 млн чисел шаг 16 медленнее шага 8') },
  { file: slides,
    changes: [onSlide('На 100 млн чисел шаг 16 медленнее шага 8: что мы знаем',
      /(при чтении раз в )(\d+)( итераци)/, nextNumber)],
    expected: lacks('На 100 млн чисел шаг 16 медленнее шага 8: что мы знаем') },
  { file: slides,
    changes: [onSlide('На 100 млн чисел шаг 16 медленнее шага 8: что мы знаем', /(и вторую )(\d+)(-байтную)/,
      nextNumber)],
    expected: lacks('На 100 млн чисел шаг 16 медленнее шага 8: что мы знаем') },
  { file: slides,
    changes: [onSlide('На 100 млн чисел шаг 16 медленнее шага 8: что мы знаем', /(половину тех же )(\d+)( байт:)/,
      nextNumber)],
    expected: lacks('На 100 млн чисел шаг 16 медленнее шага 8: что мы знаем') },
  // Each case changes one parameter of an experiment in the text of a slide
  { file: slides,
    changes: [onSlide('Куда сборка мусора перенесла объекты', /(молодое поколение )(\d+)( ГБ, пауза)/, nextNumber)],
    expected: lacks('Куда сборка мусора перенесла объекты') },
  { file: slides,
    changes: [onSlide('Тот же вес в static final: насколько быстрее?', /(Массив на )(\d+)( млн)/, nextNumber)],
    expected: lacks('Тот же вес в static final: насколько быстрее?') },
  { file: slides, changes: [onSlide('Node.js: а что сделает V8?', /(прогрев без )(\d+)()/, nextNumber)],
    expected: lacks('Node.js: а что сделает V8?') },
  { file: slides, changes: [onSlide('Как увидеть: размер линии кэша', /(на этом M3 — )(\d+)( байт)/, nextNumber)],
    expected: lacks('Как увидеть: размер линии кэша') },
  { file: slides,
    changes: [onSlide('Время на 128 байт массива при разных шагах', /(- )(\d+)( чисел: шаг вдвое больше)/, nextNumber)],
    expected: lacks('Время на 128 байт массива при разных шагах') },
  { file: slides,
    changes: [onSlide('Что HotSpot записал во время медленного окна', /(Через )(\d+)( мс)/, nextNumber)],
    expected: lacks('Что HotSpot записал во время медленного окна') },
  // The last event of the interpreter moves to each bound of the allowed window
  { file: trace, changes: [lastEventAfter(1)],
    expected: 'события интерпретатора для scoreDynamic идут после привязки дольше 0,8 с и меньше 1 с' },
  { file: trace, changes: [lastEventAfter(0.8)],
    expected: 'события интерпретатора для scoreDynamic идут после привязки дольше 0,8 с и меньше 1 с' },
  // The log lines at the end of the summary: a case changes the number or the time in one line,
  // drops a line or repeats the first one
  { file: trace, changes: [later(/^(<make_not_entrant .* compile_id='\d+' compiler='c2'.* stamp=')([\d.]+)('\/>)$/m)],
    expected: sameLogLines },
  { file: trace, changes: [[/^(<nmethod compile_id=')(\d+)/m, (match, before, id) => before + (Number(id) + 1)]],
    expected: sameLogLines },
  { file: trace, changes: [[/^<make_not_entrant .* compile_kind='osr' .*\n/m, '']], expected: sameLogLines },
  { file: trace, changes: [[/^<make_not_entrant .* compile_id='\d+' compiler='c2'.*\n/m, '']], expected: sameLogLines },
  // The log line of the last event stands a whole millisecond after the time of the timeline, then before it
  { file: trace, changes: [loggedLastAfter(0.001)], expected: sameLogLines },
  { file: trace, changes: [loggedLastAfter(-0.001)], expected: sameLogLines },
  { file: trace, changes: [[/^(<make_not_entrant .* compile_id=')(\d+)(' compile_kind='osr')/m, nextNumber]],
    expected: sameLogLines },
  { file: trace, changes: [later(/^(<make_not_entrant .* compile_kind='osr' .* stamp=')([\d.]+)('\/>)$/m)],
    expected: sameLogLines },
  { file: trace, changes: [[/^(<make_not_entrant .*\n)/m, '$1$1']], expected: sameLogLines },
  { file: trace, changes: [[/^\[[\d.]+s\] DC@0x[0-9a-f]+: set to interpreter: .*\n/m, '']], expected: sameLogLines },
  { file: trace, changes: [[/^<nmethod .*\n/m, '']], expected: sameLogLines },
  { file: trace, changes: [[/^[\d.]+: \[loop level=0 \[meetup\.jit\.Scoring\.scoreDynamic\(.*\n/m, '']],
    expected: sameLogLines },
  { file: trace,
    changes: [[/^(<make_not_entrant .* compile_id=')(\d+)/m, (match, before, id) => before + (Number(id) + 1)]],
    expected: sameLogLines },
  { file: trace, changes: [later(/^(\[)([\d.]+)(s\] DC@0x[0-9a-f]+: set to interpreter: )/m)], expected: sameLogLines },
  { file: trace, changes: [later(/^(<nmethod .* stamp=')([\d.]+)('\/>)$/m)], expected: sameLogLines },
  { file: trace, changes: [later(/^()(\d+\.\d+)(: \[loop level=0 \[meetup\.jit\.Scoring\.scoreDynamic\()/m)],
    expected: sameLogLines },
  // A line of the slide with «…» against a line of the file
  ...[laterPartChanged, textAfterEnd, textBeforeStart]
    .map(change => ({ file: trace, changes: [change], expected: 'не повторяет results/extra/demo-trace.txt' })),
  { file: slides, changes: [otherNumber(/(V8 запоминает здесь до )(\d+)/)],
    expected: 'на слайде «Node.js: один цикл, разные формы объектов» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(в линии )(\d+)( байт — это)/)],
    expected: 'на слайде «Большой массив: куда делся выигрыш шага 8?» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(байт — это )(\d+)( чисел)/)],
    expected: 'на слайде «Большой массив: куда делся выигрыш шага 8?» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(как прочитать `x`\. Обход в )(\d+(?:,\d)?)/)],
    expected: 'на слайде «Node.js: один цикл, разные формы объектов» не хватает чисел' },
  { file: 'results/node/constant.txt', changes: [storeTimeLowered],
    expected: 'на слайде «Node.js: зачем V8 считает mix» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(Время прохода: )(\d+,\d+)/)],
    expected: 'на слайде «Node.js: зачем V8 считает mix» не хватает чисел' },
  { file: slides, changes: [onSlide(mixSlide, /(как )(32)(-битное целое)/, nextNumber)], expected: lacks(mixSlide) },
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
  // A JMH result with an error over 15 % is noise, but under a nanosecond an error up to 0.15 ns passes
  { file: 'results/jmh/FlagsBench.json', changes: [noisy('mapLookup', { size: '1000000' },
    named('error 15.2 %', metric => { metric.scoreError = metric.score * 0.152; }))],
  expected: 'шумный замер, погрешность 15,2 %, а допустимы 15 % или 0,15 нс. Перемерьте: make measure-jmh'
    + ' BENCHES=FlagsBench' },
  ...[[0.14, null], [0.16, 'шумный замер, погрешность 32 %, а допустимы 15 % или 0,15 нс. Перемерьте']]
    .map(([error, expected]) => ({ file: 'results/jmh/FlagsBench.json', changes: [noisy('plainField',
      { size: '1000000' }, named(`0.5 ns, error ${error} ns`, metric => Object.assign(metric, { score: 0.5,
        scoreError: error, scoreUnit: 'ns/op' })))],
    expected })),
  // Four chains read 4.205 or 3.6 times as fast as one. The time per read of the first differs from a quarter of one
  // chain by less than 5 %, but the claim is about the speed. Each case runs one of the two charts that check it.
  ...[[4.205, '17'], [3.6, '28']].map(([speedup, chart]) => ({ file: 'results/extra/cache-probe.txt',
    changes: [fasterFourChains(speedup, chart)], args: [chart],
    expected: 'четыре цепочки читают вчетверо быстрее одной, в пределах 5 %' })),
  // At 3.805 times the speed is within 5 % of four times one chain, but the time per read is 5.1 % longer than a
  // quarter of one chain
  { file: 'results/extra/cache-probe.txt', changes: [fasterFourChains(3.805, '28')], args: ['28'], expected: null },
  { file: 'results/extra/cache-probe.txt', changes: [slowerMemory],
    expected: 'на слайде «Сколько ждать одно чтение: кэш и память» не хватает чисел' },
  { file: 'results/extra/gc-layout.txt', changes: [collectedPassOff],
    expected: 'время обхода после сборки отличается от суммы времён до и после сортировки, взвешенной по доле' },
  { file: slides, changes: [otherNumber(/(Почему он в )(\d+(?:,\d+)?)/)],
    expected: 'на слайде «Осталась одна загадка» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(а идёт лишь в )(\d+(?:,\d+)?)/)],
    expected: 'на слайде «Большой массив: куда делся выигрыш шага 8?» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(32 цепочки читают в )(\d+)/)],
    expected: 'на слайде «Сколько цепочек чтений идёт одновременно» не хватает чисел' },
  { file: slides,
    changes: [onSlide('Время на 128 байт массива при разных шагах', /(шаги 1 и )(2)( идут почти как в кэше)/,
      nextNumber)],
    expected: lacks('Время на 128 байт массива при разных шагах') },
  { file: slides, changes: [otherNumber(/(время держится около )(\d+)/)],
    expected: 'на слайде «Время на 128 байт массива при разных шагах» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(\*\*одна сумма: )(\d+)/)],
    expected: 'на слайде «Четыре суммы в машинном коде» не хватает чисел' },
  { file: slides, changes: [otherNumber(/(\*\*четыре суммы: )(\d+)/)],
    expected: 'на слайде «Четыре суммы в машинном коде» не хватает чисел' },
  // A record of JMH breaks off in the middle
  { file: 'results/jmh/FlagsBench.json', changes: [[/\]\s*$/, '']],
    expected: 'results/jmh/FlagsBench.json не разбирается как JSON' },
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
  // The block at the target of the jump leaves for the return before the call that follows it, or calls another
  // function before the call of the trap
  ...[['+0x6c: str w10, [sp]', '+0x6c: b #+0x50'], ['+0x74: mov w1, #-0x92', '+0x74: bl #<outside>']].map(change => ({
    file: 'results/extra/asm-flags-plain.s', changes: [change],
    expected: 'в plainField переход для включённого флага ведёт за ret, в вызов UncommonTrapBlob' })),

  ...['mul x0, x0, x0', 'msub x0, x0, x0, x0'].map(product => ({ file: 'results/extra/asm-flags-plain.s',
    changes: [[/(cbnz w\d+, #\+0x[0-9a-f]+\n\+0x[0-9a-f]+: )[^\n]+/, `$1${product}`]],
    expected: 'в plainField с выключенным флагом нет умножений и нет циклов' })),
  // C2 puts a loop after ret, and a check of the array jumps there
  { file: 'results/extra/asm-flags-plain.s',
    changes: [['+0x40: b.hs #+0x68', '+0x40: b.hs #+0xc0'],
      [/(\+0xbc: udf #1[^\n]*\n)/, '$1+0xc0: sub w12, w12, #1\n+0xc4: cbnz w12, #+0xc0\n+0xc8: b #+0x4c\n']],
    expected: 'в plainField с выключенным флагом нет умножений и нет циклов' },
  { file: 'results/extra/asm-score-static.s',
    changes: [['+0x38: b.hs #+0x58', '+0x38: b.hs #+0xb0'],
      [/(\+0xac: udf #0[^\n]*\n)/, '$1+0xb0: sub w10, w10, #1\n+0xb4: cbnz w10, #+0xb0\n+0xb8: b #+0x3c\n']],
    expected: 'в scoreStatic с весом 0 нет переходов назад до ret и нет циклов' },
  // C2 puts the block of the entry barrier before ret, the main way jumps over it, and its jump back makes no loop
  { file: 'results/extra/asm-score-static.s',
    changes: [['+0x20: b.ne #+0x94', '+0x20: b.ne #+0x3a'],
      ['+0x3c: mov x0, xzr', '+0x39: b #+0x3c\n+0x3a: b #+0x24\n+0x3c: mov x0, xzr']],
    expected: 'в scoreStatic с весом 0 нет переходов назад до ret и нет циклов' },
  { file: 'results/extra/asm-score-static.s', changes: [['+0x44: add sp, sp, #0x30', '+0x42: msub x0, x0, x0, x0\n'
    + '+0x44: add sp, sp, #0x30']], expected: 'в scoreStatic с весом 0 нет умножений' },
  { file: 'results/extra/asm-stride1-vectorized.s', fixture: 'tests/fixtures/asm-stride1-vectorized.s',
    changes: [['add w13, w13, #0x20', 'add w13, w13, #0x40']],
    expected: 'с AutoVectorizationOverrideProfitability=2 цикл шага 1 складывает векторы из двух long' },
  // Each case changes the register that one vector addition writes and reads
  { file: 'results/extra/asm-stride1-vectorized.s', fixture: 'tests/fixtures/asm-stride1-vectorized.s',
    changes: [['+0xdc: add v16.2d, v17.2d, v16.2d', '+0xdc: add v19.2d, v17.2d, v19.2d']],
    expected: 'с AutoVectorizationOverrideProfitability=2 цикл шага 1 прибавляет все векторы к одному регистру' },
  { ...sumListing, changes: [['+0xc4: add v16.2d, v18.2d, v16.2d', '+0xc4: add v19.2d, v18.2d, v19.2d']],
    expected: 'цикл с одной векторной суммой прибавляет все векторы к одному регистру' },
  // A load overwrites the sum between two additions under another name of its register
  { ...sumListing, changes: [['+0xc8: ldr q18, [x11, #0x40]', '+0xc8: ldr q16, [x11, #0x40]']],
    expected: 'цикл с одной векторной суммой прибавляет все векторы к одному регистру' },
  // The address of the reads starts at the thread in x28 instead of the array
  { ...sumListing, changes: [['+0xb0: add x11, x10, w13, sxtw #3', '+0xb0: add x11, x28, w13, sxtw #3']],
    expected: vectorReads },
  // A move writes the lower lane of the sum between two additions
  { ...sumListing, changes: [['+0xc8: ldr q18, [x11, #0x40]', '+0xc6: mov v16.d[0], x1\n+0xc8: ldr q18, [x11, #0x40]']],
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
  // Code before the loop with one vector sum jumps into it
  { ...sumListing, changes: [['+0x88: b.le #+0x150', '+0x88: b.le #+0xc0']],
    expected: 'все векторы к одному регистру». Значения: v16.2d, переход в цикл: +0x88: b.le #+0xc0' },
  // Two additions take the vector of one read, a read takes its vector from the stack, from another array
  // or from beyond the other vectors, or takes 8 bytes
  { ...sumListing, changes: [['+0xc8: ldr q18, [x11, #0x40]', '+0xc8: nop ']], expected: vectorReads },
  { ...sumListing, changes: [['+0x128: ldr q18, [x11, #0x100]', '+0x128: ldr q18, [sp, #0x100]']],
    expected: vectorReads },
  { ...sumListing,
    changes: [['+0xc8: ldr q18, [x11, #0x40]', '+0xc6: add x9, x12, w13, sxtw #3\n+0xc8: ldr q18, [x9, #0x40]']],
    expected: vectorReads },
  { ...sumListing, changes: [['+0x128: ldr q18, [x11, #0x100]', '+0x128: ldr q18, [x11, #0x110]']],
    expected: vectorReads },
  { ...sumListing, changes: [['+0xc8: ldr q18, [x11, #0x40]', '+0xc8: ldr d18, [x11, #0x40]']],
    expected: vectorReads },
  // The first addition takes the vector that the loop reads at its end, so in the first iteration it adds a register
  // that nothing wrote
  { ...sumListing,
    changes: [['+0xb4: ldr q17, [x11, #0x10]', '+0xb4: nop '],
      ['+0xbc: add v16.2d, v17.2d, v16.2d', '+0xbc: add v16.2d, v19.2d, v16.2d'],
      ['+0x130: add v16.2d, v18.2d, v16.2d', '+0x130: add v16.2d, v18.2d, v16.2d\n+0x132: ldr q19, [x11, #0x110]']],
    expected: vectorReads },
  // The loop shrinks to its last two additions, which add the vectors that the code before the loop read
  { ...sumListing,
    changes: [['+0x13c: b.lt #+0xb0', '+0x13c: b.lt #+0x12c'], ['add w13, w13, #0x20', 'add w13, w13, #4']],
    expected: vectorReads },
  { file: 'results/extra/asm-stride1.s', fixture: 'tests/fixtures/asm-stride1.s',
    changes: [['movk x8, #1, lsl #32', 'add v16.2d, v16.2d, v17.2d']],
    expected: 'без этого флага в листинге шага 1 векторных сложений нет' },
  // The plain loop with one sum gets a vector addition
  { file: 'results/extra/asm-plain-sum-one.s', changes: [[/^\+0x0: nop $/m, '+0x0: add v16.2d, v16.2d, v17.2d']],
    expected: plainClaim },
  // The first sum of twoSums starts from the other sum, which x6 holds, so the loop keeps one sum
  { file: 'results/extra/asm-plain-sum-two.s', changes: [[/: add (x\d+), \1, (x\d+)\n/, ': add $1, x6, $2\n']],
    expected: plainClaim },
  // C2 turns the two sums of twoSums into one, as in the loop of oneSum
  { file: 'results/extra/asm-plain-sum-two.s', fixture: 'results/extra/asm-plain-sum-one.s', changes: [],
    expected: plainClaim },
  // The main loop and the outer loop end with a jump on the sign of a difference, so only the loop over the rest of
  // the array ends with b.lt
  { file: 'results/extra/asm-plain-sum-one.s',
    changes: [['+0x104: cmp w10, w14', '+0x104: sub w9, w10, w14'],
      ['+0x108: b.lt #+0x80', '+0x108: tbnz w9, #31, #+0x80'], ['+0x114: cmp w10, w12', '+0x114: sub w9, w10, w12'],
      ['+0x118: b.lt #+0x58', '+0x118: tbnz w9, #31, #+0x58']],
    expected: 'Цикл в asm-plain-sum-one.s не разобран: цикл закрывает переход tbnz, разбирается только b.lt' },
  // Code before the loop of pair jumps into it
  { file: 'results/extra/asm-sum-pair.s', changes: [['+0x7c: b.le #+0x10c', '+0x7c: b.le #+0xc0']],
    expected: 'Цикл в asm-sum-pair.s не разобран: в середину цикла ведёт переход' },
  // The code of the outer loop moves the counter of the main loop back by one on the way around the main loop
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture, changes: [['+0x8c: nop ', '+0x8c: sub w11, w11, #1']],
    expected: cmovClaim('случайных') },
  // The code of the outer loop moves the start of the array on the way around the main loop
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture, changes: [['+0x8c: nop ', '+0x8c: add x14, x14, #8']],
    expected: cmovClaim('случайных') },
  // The main loop with csel loses one csel, while the loop over the rest of the array keeps its csel
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xac: csel x16, x0, x1, lt', '+0xac: mov x16, x1']], expected: cmovClaim('случайных') },
  // csel picks the element instead of the new sum
  { file: 'results/extra/asm-sum-cmov-sorted.s', fixture: cmovFixture,
    changes: [['+0xc4: csel x16, x16, x1, lt', '+0xc4: csel x16, x16, x17, lt']],
    expected: cmovClaim('отсортированных') },
  // The next add reads the earlier sum instead of the sum that csel picked
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xb0: add x1, x16, x17', '+0xb0: add x1, x0, x17']], expected: cmovClaim('случайных') },
  // csel picks the element instead of the earlier sum
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xc4: csel x16, x16, x1, lt', '+0xc4: csel x16, x17, x1, lt']], expected: cmovClaim('случайных') },
  // A load overwrites the new sum before csel picks it, or an instruction overwrites the earlier sum before csel
  { file: 'results/extra/asm-sum-cmov-sorted.s', fixture: cmovFixture,
    changes: [['+0xa8: ldr x17, [x2, #0x18]', '+0xa8: ldp x17, x1, [x2, #0x18]']],
    expected: cmovClaim('отсортированных') },
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xb8: movk x8, #8, lsl #16', '+0xb8: mov x16, x8']], expected: cmovClaim('случайных') },
  // On one way to csel an instruction overwrites the earlier sum, and a jump on the counter skips it on the other way
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xbc: cmp x17, x8',
      '+0xba: cmp w11, w15\n+0xbb: b.lt #+0xbd\n+0xbc: mov x16, x17\n+0xbd: cmp x17, x8']],
    expected: cmovClaim('случайных') },
  // On one way to the comparison the compared register holds another value, and a jump on the counter skips it on the
  // other way
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xbc: cmp x17, x8',
      '+0xb9: cmp w11, w15\n+0xba: b.lt #+0xbc\n+0xbb: mov x17, x14\n+0xbc: cmp x17, x8']],
    expected: cmovClaim('случайных') },
  // The comparison takes another number than the threshold of the benchmark: mov or movk changes its part, or movk
  // shifts its part by another number of bits
  ...[[['+0xb8: movk x8, #8, lsl #16', '+0xb8: movk x8, #9, lsl #16'], 590824],
    [['+0xb4: mov x8, #0x3e8', '+0xb4: mov x8, #0x3e9'], 525289],
    [['+0xb8: movk x8, #8, lsl #16', '+0xb8: movk x8, #8, lsl #32'], 34359739368]].map(([change, found]) => ({
    file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture, changes: [change], expected: cmovClaim('случайных'),
    line: new RegExp(`элемент сравнивают не с 525288: \\+0xbc с ${found}`) })),
  // movk replaces the 16 bits that mov set, so the comparison takes the threshold
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xb4: mov x8, #0x3e8', '+0xb4: mov x8, #0xf03e8']], expected: null },
  // On one of two ways to the comparison movk gives another number: on the way that falls through a jump on the
  // counter, or on the way of its target
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xbc: cmp x17, x8',
      '+0xb9: cmp w11, w15\n+0xba: b.lt #+0xbc\n+0xbb: movk x8, #9, lsl #16\n+0xbc: cmp x17, x8']],
    expected: cmovClaim('случайных') },
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xb8: movk x8, #8, lsl #16\n+0xbc: cmp x17, x8', '+0xb8: movk x8, #9, lsl #16\n+0xb9: cmp w11, w15'
      + '\n+0xba: b.lt #+0xbc\n+0xbb: movk x8, #8, lsl #16\n+0xbc: cmp x17, x8']],
    expected: cmovClaim('случайных') },
  // The loop also moves a register that gives no address: the counter moves by 7 elements and the loop adds 8, or a
  // jump of the loop compares that register
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x150: add w11, w11, #8', '+0x150: add w11, w11, #7\n+0x152: add w9, w9, #1']],
    expected: cmovClaim('случайных') },
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x150: add w11, w11, #8', '+0x150: add w11, w11, #8\n+0x152: add w9, w9, #1'],
      ['+0x158: cmp w11, w15', '+0x158: cmp w9, w15']],
    expected: cmovClaim('случайных') },
  // The last csel gives way to a jump back into a block that C2 put before the check and that jumps past it: that
  // jump back makes no loop, so the main loop stays in the check
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x154: csel x0, x16, x0, lt',
      '+0x152: b #+0x156\n+0x154: mov x0, x16\n+0x155: b #+0x158\n+0x156: b.lt #+0x154']],
    expected: cmovClaim('случайных') },
  // Before a comparison of the loop a jump leads to a block after the method that zeroes the sum and jumps back
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xb8: movk x8, #8, lsl #16', '+0xb8: movk x8, #8, lsl #16\n+0xb9: cmp w11, w15\n+0xba: b.ge #+0x1b5'],
      ['+0x1b8: mov x0, xzr', '+0x1b5: mov x16, xzr\n+0x1b6: b #+0xbc\n+0x1b8: mov x0, xzr']],
    expected: cmovClaim('случайных') },
  // An addition takes an element or one by csinc. A multiplication takes an element or zero by csel, and its product
  // goes to the sum or nowhere.
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x98: add x1, x0, x16', '+0x96: csinc x9, x16, xzr, eq\n+0x98: add x1, x0, x9']],
    expected: cmovClaim('случайных') },
  { ...mixedListing,
    changes: [['+0xc0: b.lt #+0xdc', '+0xc0: b.lt #+0xdc\n+0xc1: cmp x14, x8\n+0xc2: csel x15, x15, xzr, ge']],
    expected: mixedClaim },
  { ...mixedListing,
    changes: [['+0xc0: b.lt #+0xdc', '+0xc0: b.lt #+0xdc\n+0xc1: csel x9, x15, xzr, ge\n+0xc2: mul x9, x9, x2']],
    expected: mixedClaim },
  // A jump back to the return from an empty array makes no loop, even when its block loads a value
  { file: 'results/extra/asm-trust-double.s', changes: [['+0x1b8: fmov d0, d16', '+0x1b8: ldr d0, [x8, #0x10]']],
    expected: null },
  // An add makes an address from the other register, but no load takes it, or a load takes the register of that
  // address after a mov wrote it
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x150: add w11, w11, #8',
      '+0x150: add w11, w11, #7\n+0x152: add w9, w9, #1\n+0x153: add x3, x14, w9, sxtw #3']],
    expected: cmovClaim('случайных') },
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x150: add w11, w11, #8',
      '+0x150: add w11, w11, #8\n+0x152: add w9, w9, #1\n+0x153: add x3, x14, w9, sxtw #3'],
      ['+0x158: cmp w11, w15', '+0x158: cmp w9, w15']],
    expected: cmovClaim('случайных') },
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x150: add w11, w11, #8', '+0x150: add w11, w11, #7\n+0x152: add w9, w9, #1'],
      ['+0x154: csel x0, x16, x0, lt',
        '+0x154: csel x0, x16, x0, lt\n+0x155: add x3, x14, w9, sxtw #3\n+0x156: mov x3, x2\n'
          + '+0x157: ldr x4, [x3, #0x10]']],
    expected: cmovClaim('случайных') },
  // A load takes its address from a second counter: the counters move by eight elements in all, but the adds take
  // the elements of the first counter, which moves by seven, so the next iteration reads one of them again
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x150: add w11, w11, #8', '+0x150: add w11, w11, #7\n+0x151: add w9, w9, #1\n'
      + '+0x152: add x3, x14, w9, sxtw #3\n+0x153: ldr x4, [x3, #0x10]']],
    expected: cmovClaim('случайных') },
  // add takes the threshold instead of the element
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xb0: add x1, x16, x17', '+0xb0: add x1, x16, x8']], expected: cmovClaim('случайных') },
  // Without the second read into x17 two adds take one read of the array
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xd8: ldr x17, [x2, #0x28]', '+0xd8: nop ']], expected: cmovClaim('случайных') },
  // Two reads take the same element
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xd8: ldr x17, [x2, #0x28]', '+0xd8: ldr x17, [x2, #0x18]']], expected: cmovClaim('случайных') },
  // The reads take eight elements of their own, but the last one is the first element of the next iteration
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x138: ldr x17, [x2, #0x48]', '+0x138: ldr x17, [x2, #0x50]']], expected: cmovClaim('случайных') },
  // A read takes the element at another index, at an offset that no other read of the iteration uses
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xd8: ldr x17, [x2, #0x28]', '+0xd6: add x3, x14, w15, sxtw #3\n+0xd8: ldr x17, [x3, #0x28]']],
    expected: cmovClaim('случайных') },
  // A jump on the counter skips the comparison of the element, so on that way csel reads the flags of the counter
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xb4: mov x8, #0x3e8', '+0xb4: cmp w11, w15'], ['+0xb8: movk x8, #8, lsl #16', '+0xb8: b.lt #+0xc0']],
    expected: cmovClaim('случайных') },
  // Code before the loop jumps to the jump that closes the loop after a comparison of another value
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x84: nop ', '+0x84: cmp x12, x8'], ['+0x88: nop ', '+0x88: b.lt #+0x15c']],
    expected: cmovClaim('случайных') },
  // The first add and its comparison take an element that the code reads before the loop
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x84: nop ', '+0x84: add x9, x14, w11, sxtw #3'], ['+0x88: nop ', '+0x88: ldr x9, [x9, #0x10]'],
      ['+0x98: add x1, x0, x16', '+0x98: add x1, x0, x9'], ['+0xa4: cmp x16, x8', '+0xa4: cmp x9, x8']],
    expected: cmovClaim('случайных') },
  // The second add and its comparison take the long at the index that the element holds, not the element
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xb0: add x1, x16, x17', '+0xae: ldr x17, [x14, x17, lsl #3]\n+0xb0: add x1, x16, x17']],
    expected: cmovClaim('случайных') },
  // An instruction that sets the flags stands between the comparison of the element and csel: an addition or a
  // subtraction with the carry or a conditional comparison of floating-point numbers
  ...['adcs x9, x17, xzr', 'sbcs x9, x17, xzr', 'ngcs x9, x17', 'fccmp d0, d1, #0x0, ne', 'fccmpe d0, d1, #0x0, ne']
    .map(flags => ({ file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
      changes: [['+0xc0: ldr x0, [x2, #0x20]', `+0xc0: ldr x0, [x2, #0x20]\n+0xc2: ${flags}`]],
      expected: cmovClaim('случайных') })),
  // csel reads the flags of a comparison of the sum instead of the added element
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xbc: cmp x17, x8', '+0xbc: cmp x16, x8']], expected: cmovClaim('случайных') },
  // csel reads the flags of a comparison of the element with the sum instead of the threshold
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xbc: cmp x17, x8', '+0xbc: cmp x17, x16']], expected: cmovClaim('случайных') },
  // The jump that closes the loop compares the counter with an element
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x158: cmp w11, w15', '+0x158: cmp w11, w17']], expected: cmovClaim('случайных') },
  // The main loop takes the index of its reads from a register that it never moves, moves its counter by a register
  // too, or moves the start of the array
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x90: add x2, x14, w11, sxtw #3', '+0x90: add x2, x14, w12, sxtw #3']],
    expected: cmovClaim('случайных') },
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x150: add w11, w11, #8', '+0x150: add w11, w11, #8\n+0x152: add w11, w11, w9']],
    expected: cmovClaim('случайных') },
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x150: add w11, w11, #8', '+0x150: add w11, w11, #8\n+0x152: add x14, x14, #0x40']],
    expected: cmovClaim('случайных') },
  // The main loop moves its counter with adds, which sets flags
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x150: add w11, w11, #8', '+0x150: adds w11, w11, #8']], expected: cmovClaim('случайных') },
  // The main loop loses a csel. Its reads go to vector registers and its counter moves with adds,
  // or its reads give the offset in decimals.
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [[/ldr x(\d+), \[x2, /g, 'ldr q$1, [x2, '], ['+0x150: add w11, w11, #8', '+0x150: adds w11, w11, #8'],
      ['+0xac: csel x16, x0, x1, lt', '+0xac: mov x16, x1']],
    expected: cmovClaim('случайных') },
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [[/ldr (x\d+), \[x2, #0x([0-9a-f]+)\]/g, named('ldur at decimal offsets',
      (_, register, offset) => `ldur ${register}, [x2, #${parseInt(offset, 16)}]`)],
    ['+0xac: csel x16, x0, x1, lt', '+0xac: mov x16, x1']],
    expected: cmovClaim('случайных') },
  // The same with a counter that moves with adds: the checks know neither the reads nor the step of the main loop
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [[/ldr (x\d+), \[x2, #0x([0-9a-f]+)\]/g, named('ldur at decimal offsets',
      (_, register, offset) => `ldur ${register}, [x2, #${parseInt(offset, 16)}]`)],
    ['+0x150: add w11, w11, #8', '+0x150: adds w11, w11, #8'], ['+0xac: csel x16, x0, x1, lt', '+0xac: mov x16, x1']],
    expected: cmovClaim('случайных') },
  // The main loop reads at an offset in a register, a form that the reads of the array do not have
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [[/ldr (x\d+), \[x2, #0x[0-9a-f]+\]/g, 'ldr $1, [x2, x11, lsl #3]'],
      ['+0x150: add w11, w11, #8', '+0x150: adds w11, w11, #8'], ['+0xac: csel x16, x0, x1, lt', '+0xac: mov x16, x1']],
    expected: cmovClaim('случайных') },
  // C2 makes the main loop vector: it reads into vector registers, moves its counter with adds and keeps
  // no add and no csel of the sum
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [[/ldr x(\d+), \[x2, /g, 'ldr q$1, [x2, '], ['+0x150: add w11, w11, #8', '+0x150: adds w11, w11, #8'],
      [/^(\+0x(?:[9a-f][0-9a-f]|1[0-5][0-9a-f])): (?:csel|add) x\d+, x\d+, x\d+(?:, lt)?$/gm, '$1: nop']],
    expected: cmovClaim('случайных') },
  // csel reads the flags of a comparison of a value made from the element instead of the element
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0xbc: cmp x17, x8', '+0xba: lsr x9, x17, #1\n+0xbc: cmp x9, x8']], expected: cmovClaim('случайных') },
  // Code before the loop jumps to the first read of the array with the array itself in the base register
  { file: 'results/extra/asm-sum-cmov.s', fixture: cmovFixture,
    changes: [['+0x84: nop ', '+0x84: mov x2, x14'], ['+0x88: nop ', '+0x88: b #+0x94']],
    expected: cmovClaim('случайных') },
  // The main loop with csel also jumps on the comparison of an element
  { file: 'results/extra/asm-sum-cmov-sorted.s', fixture: cmovFixture,
    changes: [['+0xb4: mov x8, #0x3e8', '+0xb4: cmp x17, x8'], ['+0xb8: movk x8, #8, lsl #16', '+0xb8: b.lt #+0xc0']],
    expected: cmovClaim('отсортированных') },
  // Under the ban of cmov the main loop turns vector: its counter moves with adds, and it keeps no addition of
  // an element. The loop over the rest of the array still adds one element per step.
  { ...ifListing, changes: [['+0x94: add w13, w13, #8', '+0x94: adds w13, w13, #8'],
    [/(\+0x(?:70|90|cc|e0|f4|108|11c|130): )add x0, x0, x\d+/g, '$1nop']], expected: ifClaim },
  { ...mixedListing, changes: [['+0xa0: add w11, w11, #2', '+0xa0: adds w11, w11, #2'],
    [/(\+0x(?:9c|d8): )add x0, x\d+, x0/g, '$1nop']], expected: mixedClaim },
  // In the main loop without cmov one addition runs whatever the element is
  { ...ifListing, changes: [['+0xc8: b.lt #+0xd0', '+0xc8: nop']], expected: ifClaim },
  // The counter moves by seven and by one more only on the way that adds the element before the last, so a turn that
  // skips that addition moves it by seven and the next turn reads its last element again
  { ...ifListing, changes: [['+0x94: add w13, w13, #8', '+0x94: add w13, w13, #7'],
    ['+0x74: nop ', '+0x74: add w13, w13, #1']], expected: ifClaim },
  // The jump over an addition follows a comparison of the low 32 bits of the element and of the threshold
  { ...ifListing, changes: [['+0x88: cmp x1, x8', '+0x88: cmp w1, w8']], expected: ifClaim },
  // The jump over an addition follows a comparison of the threshold with itself
  { ...ifListing, changes: [['+0x88: cmp x1, x8', '+0x88: cmp x8, x8']], expected: ifClaim },
  // The jump over an addition follows a comparison of a register that a later loop reads from the array,
  // but that holds the bound of the loop here
  { ...ifListing, changes: [['+0xc4: cmp x17, x8', '+0xc4: cmp x11, x8']], expected: ifClaim },
  // On one of the two ways to the comparison at +0x88 the compared register gets zero instead of the element
  { ...ifListing, changes: [['+0x74: nop', '+0x74: mov x1, xzr']], expected: ifClaim },
  // The bound gets the element before movk changes 16 of its bits
  { ...ifListing, changes: [['+0xbc: mov x8, #0x3e8', '+0xbc: mov x8, x17']], expected: ifClaim },
  // The jump over an addition follows a comparison with another number than the threshold
  { ...ifListing, changes: [['+0xc0: movk x8, #8, lsl #16', '+0xc0: movk x8, #9, lsl #16']], expected: ifClaim },
  { ...mixedListing, changes: [['+0xb8: movk x8, #8, lsl #16', '+0xb8: movk x8, #9, lsl #16']], expected: mixedClaim },
  // The jump over an addition leads to code after the method, which jumps back to the jump, in front of the addition
  { ...ifListing,
    changes: [['+0xc8: b.lt #+0xd0', '+0xc8: b.lt #+0x218'], ['+0x214: udf #1', '+0x214: udf #1\n+0x218: b #+0xc8']],
    expected: ifClaim },
  // The jump over the addition of x17 follows the comparison of another element
  { ...ifListing, changes: [['+0xc4: cmp x17, x8', '+0xc4: cmp x2, x8']], expected: ifClaim },
  // The reads of the main loop give their offsets in decimals, and the listing passes
  { ...ifListing, changes: [[/ldr (x\d+), \[x16, #0x([0-9a-f]+)\]/g, named('ldr at decimal offsets',
    (_, register, offset) => `ldr ${register}, [x16, #${parseInt(offset, 16)}]`)]], expected: null },
  // The loop over the rest of the array loses its addition
  { ...ifListing, changes: [['+0x19c: add x0, x0, x11', '+0x19c: nop']], expected: ifClaim },
  // An addition behind the jump takes the threshold instead of the element
  { ...ifListing, changes: [['+0xcc: add x0, x0, x17', '+0xcc: add x0, x0, x8']], expected: ifClaim },
  // The heavy body adds the multiplier instead of the mixed element
  { ...mixedListing, changes: [['+0xd8: add x0, x15, x0', '+0xd8: add x0, x2, x0']], expected: mixedClaim },
  // madd multiplies two numbers of mix and only adds the value made from the element
  { ...mixedListing, changes: [['+0xcc: mul x15, x15, x2', '+0xcc: madd x15, x2, x2, x15']], expected: mixedClaim },
  // An addition behind the jump adds the element to the threshold instead of the sum
  { ...ifListing, changes: [['+0xcc: add x0, x0, x17', '+0xcc: add x0, x8, x17']], expected: ifClaim },
  // An addition behind the jump adds a value made from two elements
  { ...ifListing, changes: [['+0xcc: add x0, x0, x17', '+0xca: eor x17, x2, x17\n+0xcc: add x0, x0, x17']],
    expected: ifClaim },
  // An addition behind the jump adds a value that cinc made from the element by the flags of a comparison of another
  // element
  { ...ifListing,
    changes: [['+0xcc: add x0, x0, x17', '+0xca: cmp x2, x8\n+0xcb: cinc x17, x17, ge\n+0xcc: add x0, x0, x17']],
    expected: ifClaim },
  // An addition behind the jump adds a value made from the element and the argument of the method, which the code keeps
  // in x14
  { ...ifListing, changes: [['+0xcc: add x0, x0, x17', '+0xca: eor x17, x14, x17\n+0xcc: add x0, x0, x17']],
    expected: ifClaim },
  // Another instruction changes the sum after an addition
  { ...ifListing, changes: [['+0x74: nop', '+0x74: eor x0, x0, x3']], expected: ifClaim },
  // After an addition a jump leads to code after the method, which changes the sum and jumps back into the loop
  { ...ifListing, changes: [['+0x74: nop', '+0x74: b #+0x218'],
    ['+0x214: udf #1', '+0x214: udf #1\n+0x218: eor x0, x0, x3\n+0x21c: b #+0x80']], expected: ifClaim },
  // A jump after the comparison of another element also leads to the jump over an addition
  { ...ifListing, changes: [['+0xc8: b.lt #+0xd0', '+0xc8: b.lt #+0xdc']], expected: ifClaim },
  // Two additions, each behind a comparison of its element, add the same element, and another element stays unused
  { ...ifListing,
    changes: [['+0xd8: cmp x2, x8', '+0xd8: cmp x17, x8'], ['+0xe0: add x0, x0, x2', '+0xe0: add x0, x0, x17']],
    expected: ifClaim },
  // The heavy body adds the mixed element to the threshold instead of the sum
  { ...mixedListing, changes: [['+0xd8: add x0, x15, x0', '+0xd8: add x0, x15, x8']], expected: mixedClaim },
  { ...ifListing, changes: [['+0x74: nop', '+0x74: csel x0, x0, x1, lt']],
    expected: 'при запрете cmov csel для суммы нет' },
  // In the main loop of the heavy body the multiplication runs whatever the element is
  { ...mixedListing, changes: [['+0xc0: b.lt #+0xdc', '+0xc0: nop']], expected: mixedClaim },
  // The code with a multiplication that only b.ge reaches can now be reached from the code before it
  { ...mixedListing, changes: [['+0x84: b #+0x100', '+0x84: nop']], expected: mixedClaim },
  // The jump over a multiplication follows a comparison of the element with itself
  { ...mixedListing, changes: [['+0xbc: cmp x15, x8', '+0xbc: cmp x15, x15']], expected: mixedClaim },
  // The jump over the multiplication of the first element of ldp follows the comparison of the second one
  { ...mixedListing, changes: [['+0xbc: cmp x15, x8', '+0xbc: cmp x14, x8']], expected: mixedClaim },
  // No jump goes around the multiplication of the first element, which madd makes
  { ...mixedListing,
    changes: [['+0xc0: b.lt #+0xdc', '+0xc0: nop '], ['+0xcc: mul x15, x15, x2', '+0xcc: madd x15, x15, x2, x8']],
    expected: mixedClaim },
  // The main loop takes the first two elements of the array on every turn, and another load keeps the address of the
  // counter
  { ...mixedListing,
    changes: [['+0xb0: ldp x15, x14, [x14, #0x10]', '+0xb0: ldr x16, [x14, #0x10]\n+0xb2: ldp x15, x14, [x1, #0x10]']],
    expected: mixedClaim },
  // The heavy body multiplies the element by the length of the array instead of the constant
  { ...mixedListing, changes: [['+0xcc: mul x15, x15, x2', '+0xcc: mul x15, x15, x16']], expected: mixedClaim },
  // The main loop reads the two elements as ints of 32 bits
  { ...mixedListing, changes: [['+0xb0: ldp x15, x14, [x14, #0x10]', '+0xb0: ldp w15, w14, [x14, #0x10]']],
    expected: mixedClaim },
  // Some bits of the multiplier come from a load from the stack: movk and the moves of bit fields change only a part
  // of the register
  { ...mixedListing, changes: [['+0x44: mov x2, #0x8ccd', '+0x44: ldr x2, [sp, #0x10]']], expected: mixedClaim },
  // The lower bits of the multiplier come from a load from the stack through a lane of a vector register
  { ...mixedListing, changes: [['+0x44: mov x2, #0x8ccd', '+0x42: ldr q17, [sp, #0x10]\n+0x44: mov x2, v17.d[0]']],
    expected: mixedClaim },
  ...['bfi x2, xzr, #48, #16', 'bfxil x2, xzr, #48, #16', 'bfm x2, xzr, #16, #15', 'bfc x2, #48, #16'].map(field => ({
    ...mixedListing,
    changes: [['+0x44: mov x2, #0x8ccd', '+0x44: ldr x2, [sp, #0x10]'],
      ['+0x50: movk x2, #0xff51, lsl #48', `+0x50: ${field}`]],
    expected: mixedClaim,
  })),
  // movk changes the upper 16 bits of the hash of the element before the multiplication, and the rest of the element
  // stays in the register
  { ...mixedListing,
    changes: [['+0xc8: eor x15, x17, x15', '+0xc8: eor x15, x17, x15\n+0xca: movk x15, #0x1, lsl #48']],
    expected: null },
  // The address of a read in the main loop of fromParam comes from fields of two objects, from one field twice, or
  // with a length from another object or with asr in place of lsr
  { file: 'results/extra/asm-v8-from-param.s', changes: [['+0x8c: ldur x5, [x2, #71]', '+0x8c: ldur x5, [x3, #71]']],
    expected: originClaim },
  { file: 'results/extra/asm-v8-from-param.s', changes: [['+0x8c: ldur x5, [x2, #71]', '+0x8c: ldur x5, [x2, #79]']],
    expected: originClaim },
  { file: 'results/extra/asm-v8-from-param.s', changes: [['+0x40: ldur x3, [x2, #55]', '+0x40: ldur x3, [x4, #55]']],
    expected: originClaim },
  { file: 'results/extra/asm-v8-from-param.s', changes: [['+0x44: lsr x3, x3, #2', '+0x44: asr x3, x3, #2']],
    expected: originClaim },
  // The index is compared with the length shifted by one bit
  { file: 'results/extra/asm-v8-from-param.s', changes: [['+0x12c: cmp x14, x3', '+0x12c: cmp x14, x3, lsl #1']],
    expected: originClaim },
  // The compiler moves the add of the address to a block before the head of the loop, and the block reads once more
  { file: 'results/extra/asm-v8-from-param.s', changes: [['+0xf8: add x13, x4, x5', '+0xf8: b #+0xdd'],
    ['+0xdc: b #+0xe4', '+0xdc: b #+0xe4\n+0xdd: add x13, x4, x5\n+0xde: ldr w15, [x4, x5]\n+0xdf: b #+0xfc']],
  expected: originClaim },
  // The loop moves a field or the length, the jump after the comparison is not b.hs, or a mov changes the address or
  // the index between the comparison and the read
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x13c: eor w11, w11, w11, lsr #16', '+0x13a: add x5, x5, #0x4\n+0x13c: eor w11, w11, w11, lsr #16']],
    expected: originClaim },
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x13c: eor w11, w11, w11, lsr #16', '+0x13a: add x3, x3, #0x1\n+0x13c: eor w11, w11, w11, lsr #16']],
    expected: originClaim },
  { file: 'results/extra/asm-v8-from-param.s', changes: [['+0x130: b.hs #+0x34c', '+0x130: b.hi #+0x34c']],
    expected: originClaim },
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x134: add x11, x4, x5', '+0x134: add x11, x4, x5\n+0x136: mov x11, x4']], expected: originClaim },
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x130: b.hs #+0x34c', '+0x130: b.hs #+0x34c\n+0x132: mov x14, x3']], expected: originClaim },
  // Before the first read of the main loop of fromParam a jump leads to a block after the loop that changes the index
  // or the address and jumps back to the read
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0xf8: add x13, x4, x5', '+0xf8: add x13, x4, x5\n+0xfa: b #+0x1e2'],
      ['+0x1e0: b #+0x294', '+0x1e0: b #+0x294\n+0x1e2: mov x12, x3\n+0x1e3: b #+0xfc']], expected: originClaim },
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0xf8: add x13, x4, x5', '+0xf8: add x13, x4, x5\n+0xfa: b #+0x1e2'],
      ['+0x1e0: b #+0x294', '+0x1e0: b #+0x294\n+0x1e2: mov x13, x4\n+0x1e3: b #+0xfc']], expected: originClaim },
  // Before the main loop of fromParam a field register or the length gets another value after its load, or the
  // register of the object gets another object between the loads of the fields
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x8c: ldur x5, [x2, #71]', '+0x8c: ldur x5, [x2, #71]\n+0x8e: movz x5, #0x0']],
    expected: originClaim },
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x8c: ldur x5, [x2, #71]', '+0x8c: ldur x5, [x2, #71]\n+0x8e: add x3, x3, #0x1']],
    expected: originClaim },
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x88: ldur x4, [x2, #79]', '+0x88: ldur x4, [x2, #79]\n+0x8a: ldr x2, [sp, #96]']],
    expected: originClaim },
  // Around a call of the runtime literalZero keeps the fields in slots of the stack: another store takes the slot of
  // a field, sp changes between the store and the load, or the store keeps only the lower 32 bits of a field
  { file: 'results/extra/asm-v8-literal-zero.s',
    changes: [['+0x1ec: str x4, [sp, #8]',
      '+0x1ea: stp x6, x7, [sp, #16]\n+0x1ec: str x4, [sp, #8]']],
    expected: literalOrigin },
  { file: 'results/extra/asm-v8-literal-zero.s',
    changes: [['+0x20c: blr x16', '+0x20c: blr x16\n+0x20e: sub sp, sp, #0x10']], expected: literalOrigin },
  { file: 'results/extra/asm-v8-literal-zero.s',
    changes: [['+0x1e8: str x5, [sp, #16]', '+0x1e8: str w5, [sp, #16]']], expected: literalOrigin },
  // On the way through the call of the runtime the base register of the byte of the interrupt gets the object
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x2d8: movn x8, #0x51ca', '+0x2d8: movn x8, #0x51ca\n+0x2d9: mov x26, x2']], expected: originClaim },
  // The loop loads another value, or the byte of the interrupt comes by another instruction, from a register that the
  // loop moves, from the object of the fields or by a register offset
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x1dc: cbz w11, #+0xe0', '+0x1da: ldr x9, [x4, #8]\n+0x1dc: cbz w11, #+0xe0']],
    expected: originClaim },
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x1d8: ldurb w11, [x26, #-207]', '+0x1d8: ldrb w11, [x26, #-207]']], expected: originClaim },
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x1d4: eor w6, w6, w12', '+0x1d4: eor w6, w6, w12\n+0x1d6: add x26, x26, #0x8']],
    expected: originClaim },
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x1d8: ldurb w11, [x26, #-207]', '+0x1d8: ldurb w11, [x2, #-207]']], expected: originClaim },
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [['+0x1d8: ldurb w11, [x26, #-207]', '+0x1d8: ldurb w11, [x26, x9]']], expected: originClaim },
  // fromParam loses its first accumulation of xor in the main loop, and literalZero gets a mask in its main loop
  { file: 'results/extra/asm-v8-from-param.s', changes: [[/: eor (w\d+), \1, (w\d+)$/m, ': mov $1, $2']],
    expected: maskClaim },
  // The first element of fromParam gets an eor instead of the mask, or the sum gets an and instead of eor
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [[/(eor (w\d+), \2, \2, lsr #16\n\+0x[0-9a-f]+: )and (w\d+), \2, (w\d+)/, '$1eor $3, $2, $4']],
    expected: maskClaim },
  { file: 'results/extra/asm-v8-from-param.s', changes: [[/: eor (w\d+), \1, (w\d+)$/m, ': and $1, $1, $2']],
    expected: maskClaim },
  // The first accumulation of fromParam takes the element without the mask
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [[/(: and (w\d+), (w\d+), w\d+\n[^]*?: eor (w\d+), \4, )\2\n/, '$1$3\n']], expected: maskClaim },
  // The last accumulation of the main loop of fromParam goes to another register
  { file: 'results/extra/asm-v8-from-param.s',
    changes: [[/([^]*: eor )(w\d+), \2, (w\d+)\n(\+0x[0-9a-f]+: ldurb)/, '$1w9, w9, $3\n$4']], expected: maskClaim },
  { file: 'results/extra/asm-v8-literal-zero.s',
    changes: [[/(: )eor (w\d+), \2, \2, lsr #16(\n\+0x[0-9a-f]+: adds )/, '$1and $2, $2, $2$3']],
    expected: maskClaim },
  // On the small array the strides 2 and 4 stay within 30 % of the time of the stride 1 divided by the stride,
  // but the doubling from 2 to 4 gains 1.42 times and from 4 to 8 2.87 times
  { file: 'results/jmh/StrideBench.json',
    changes: [retimed('stride2', { size: '4000' }, named('0.47 µs', () => 0.47)),
      retimed('stride4', { size: '4000' }, named('0.33 µs', () => 0.33))],
    expected: 'на 4000 числах каждое удвоение шага до 8 сокращает время в 1,7–2,3 раза' },
  // A pause of the demo moves the end of a window
  { file: 'results/live/toggle.txt', changes: [[/^t=\s+1[.,]0 с/m, 't=  1.2 с']],
    expected: 'live/toggle.txt: окна демо должны кончаться через каждые 0,5 с, а кончаются на 1,2 с' },
  { file: 'results/extra/howto-node-deopt.txt',
    changes: [[/(reason: )[^)]+(\): begin\. deoptimizing <JSFunction score>)/, '$1wrong map$2']],
    expected: 'V8 один раз выбросил код TurboFan функции score' },
  { file: 'results/extra/howto-node-deopt.txt', changes: [[/(.*deoptimizing <JSFunction getX>.*\n)/, '$1$1']],
    expected: 'V8 один раз выбросил код TurboFan функции getX' },
];

const written = change => (typeof change === 'function' ? change.name : `${change[0]} → ${change[1]}`);
// The report line of a case. The description of its changes tells apart the cases that expect the same message.
const described = ({ file, changes, expected }) => `${file}: ${expected ?? 'the generator passes'}`
  + ` [${changes?.map(written).join(', ').replace(/\s+/g, ' ') ?? 'removed'}]`;

const texts = process.argv.slice(2);
const holds = (each, text) => described(each).includes(text);
const unused = texts.filter(text => !cases.some(each => holds(each, text)));
if (unused.length > 0) {
  console.error(`Нет случаев с текстом: ${unused.map(text => `«${text}»`).join(', ')}`);
  process.exit(1);
}
const selected = cases.filter(each => texts.length === 0 || texts.some(text => holds(each, text)));

const copy = mkdtempSync(join(tmpdir(), 'generator-test.'));

const run = args => {
  // A normal run takes seconds, and the limit stops one that takes far longer
  const result = spawnSync('node', ['charts/build.mjs', ...args], { cwd: copy, encoding: 'utf8', timeout: 120_000 });
  const errors = result.error ? `The generator: ${result.error.message}` : result.stderr;
  return { status: result.status, errors };
};

let failed = 0;
try {
  const skipped = new Set(['.git', '.gradle', 'build', 'bin']);
  cpSync(root, copy, { recursive: true, filter: path => !skipped.has(basename(path)) });
  const clean = run([]);
  if (clean.status !== 0) throw new Error(`The copy fails before any change: ${clean.errors.slice(0, 500)}`);

  for (const { file, fixture, changes, expected, line, once, args = [], intact } of selected) {
    const path = join(copy, file);
    // A case may create a file, which its cleanup removes
    const original = existsSync(path) ? readFileSync(path, 'utf8') : null;
    let changed = fixture ? readFileSync(join(copy, fixture), 'utf8') : original ?? '';
    // A case whose text is gone checks nothing, so it fails
    let stale = null;
    // A case that waits for a message about a slide checks nothing when no slide has this title any more
    const about = expected?.match(/на слайде «([^»]+)»/)?.[1];
    if (about && !slideText.includes(`\n## ${about}\n`)) {
      failed++;
      console.log(`STALE ${file}: no slide «${about}»`);
      continue;
    }
    for (const change of changes ?? []) {
      const next = typeof change === 'function' ? change(changed) : changed.replace(...change);
      if (next === changed && !change.holds?.(changed)) stale = change;
      changed = next;
    }
    if (stale) {
      failed++;
      console.log(`STALE ${file}: ${written(stale)}`);
      continue;
    }
    if (changes === null && original === null) {
      failed++;
      console.log(`STALE ${file}: no file to remove`);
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
      ...line === undefined || output.errors.split('\n').some(row => line.test(row)) ? [] : [`No line matches ${line}`],
    ];
    const reported = problems.length === 0;
    failed += reported ? 0 : 1;
    console.log(`${reported ? 'OK   ' : 'FAIL '} ${described({ file, changes, expected })}`);
    if (!reported) console.log(`  ${problems.join('. ')}\n${output.errors.slice(0, 600)}`);
  }
} finally {
  rmSync(copy, { recursive: true, force: true });
}
console.log(`Случаев ${selected.length} из ${cases.length}, не прошло ${failed}`);
process.exitCode = failed || selected.length === 0 ? 1 : 0;
