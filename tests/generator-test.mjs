// Checks that the generator of the charts refuses records, listings and texts that do not confirm a conclusion of
// the talk.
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
const slideLine = 'в slides/slides.md нет строки';
const branches = 'results/extra/branch-misses.txt';
const slides = 'slides/slides.md';
const vectorized = 'results/extra/StrideVectorized.json';
const sums = 'results/extra/VectorSums.json';
const sumListing = { file: 'results/extra/asm-vector-sum.s', fixture: 'tests/fixtures/asm-vector-sum.s' };

// Gives the change that keeps the first group of the match and replaces the rest of the match with the value
const after = (pattern, value) => text => text.replace(
  pattern,
  (match, before, ...groups) => before + (typeof value === 'function' ? value(...groups) : value));

// The text where the number after the first group of the pattern has another last digit
const otherNumber = pattern => text => text.replace(pattern, (match, before, number) => {
  const digit = (Number(number.at(-1)) + 1) % 10;
  return before + number.slice(0, -1) + digit + match.slice(before.length + number.length);
});

// Moves the score of a metric of JMH to the given one and its error with it, so the relative error stays
const scale = (metric, score) => {
  metric.scoreError *= score / metric.score;
  metric.score = score;
};

// The record where the sorted data without vectorization is a tenth faster than the random data
const fasterSortedWithoutVectors = text => {
  const rows = JSON.parse(text);
  const [random, sorted] = ['false', 'true'].map(order => rows.find(row => row.benchmark.endsWith('.sumIfLarge')
    && row.params.sorted === order && row.params.size === '1000000').primaryMetric);
  scale(sorted, random.score * 0.9);
  return JSON.stringify(rows, null, 4);
};

// The record where a row of a probe has the times of another row with as many reads, so its two times agree
const rowTimes = (target, source) => text => {
  const times = text.match(new RegExp(`${source} +([\\d.,]+ ms +[\\d.,]+)`))?.[1];
  return times ? text.replace(new RegExp(`(${target} +)[\\d.,]+ ms +[\\d.,]+`), `$1${times}`) : text;
};

// Multiplies by 1.2 the time of «128 B literal» of the group «which longs of the block are read»
// and puts the result into the line «128 B, second half only»
const slowerSecondHalf = text => {
  const first = Number(text.match(/which longs of the block are read\n +128 B literal +([\d.,]+)/)?.[1]
    .replace(',', '.'));
  return text.replace(/(128 B, second half only +)[\d.,]+/, (match, before) => before + (first * 1.2).toFixed(3));
};

// The record where the sorted array makes the plain loop ten times faster, so another option of its vote is right
const fasterSorted = text => {
  const rows = JSON.parse(text);
  const [random, sorted] = ['false', 'true'].map(order => rows.find(row => row.benchmark.endsWith('.sumIfLarge')
    && row.params.sorted === order && row.params.size === '1000000').primaryMetric);
  scale(sorted, random.score / 10);
  return JSON.stringify(rows, null, 4);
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
  const name = [benchmark, ...Object.values(params), change.name].filter(Boolean).join(' ');
  return Object.defineProperty(retime, 'name', { value: name });
};

const slower = time => time * 1.4;
const faster = time => time / 1.4;
const slightlySlower = time => time * 1.03;
const slightlyFaster = time => time / 1.03;

// A time that a probe printed with a decimal point or with a decimal comma
const decimal = time => Number(time.replace(',', '.'));

// The record of the probe where a read of the 512 MB array takes twice as long
const slowerMemory = text => text.replace(
  /(512 MB +)([\d.,]+)( ms +)([\d.,]+)/,
  (match, size, ms, unit, ns) => `${size}${(decimal(ms) * 2).toFixed(3)}${unit}${(decimal(ns) * 2).toFixed(2)}`);

// A line of the first run of a variant of BranchProbe and the line of the second one up to the given column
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

// The time per call of the benchmark of the record with the parameters
const score = (file, benchmark, params) => JSON.parse(readFileSync(join(root, `results/jmh/${file}.json`), 'utf8'))
  .find(row => row.benchmark.endsWith(`.${benchmark}`)
    && Object.entries(params).every(([name, value]) => row.params[name] === value)).primaryMetric.score;

// Sets the time of stride1 for the size to its time without the flag multiplied by the factor
const strideAgainstMain = (size, factor) =>
  retimed('stride1', { size }, () => score('StrideBench', 'stride1', { size }) * factor);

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
    expected: 'есть медленное окно после второго переключения' },
  { file: 'results/extra/cache-probe.txt',
    changes: [rowTimes('64 KB, 1 sum, xor inside the sum', '64 KB, 8 sums')],
    expected: 'в записи пробы с xor внутри суммы', args: ['16'] },
  { file: 'results/extra/cache-probe.txt',
    changes: [rowTimes('then a read at \\+64 B', 'then a read at \\+32 B')],
    expected: 'медленнее цепочки со вторым чтением через 32 байта в 1,2 раза' },
  { file: 'results/extra/stride-probe.txt', changes: [slowerSecondHalf],
    expected: 'времена чтения a[i + 8] и чтения a[i] различаются меньше чем в 1,1 раза' },
  { file: 'results/extra/BranchNoSuperWord.json', changes: [fasterSortedWithoutVectors],
    expected: 'без векторизации сортировка не ускоряет' },
  { file: 'results/extra/l1d-misses.txt', changes: null,
    expected: 'Нет результатов в results/extra/l1d-misses.txt' },
  { file: branches, changes: null, expected: 'Нет результатов в results/extra/branch-misses.txt', args: ['08'],
    intact: 'slides/charts/08-branch-predictor.svg' },
  { file: branches, changes: [after(twoRuns('branch-random', '\\d+ iterations +\\d+ cycles +'), '1')],
    expected: 'от 0,40 до 0,55 на элемент' },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/(delete +в режиме словаря )500/, '$10']],
    expected: 'в режиме словаря только объекты после delete', args: ['24'] },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/(delete [^\n]*из них без y )500/, '$10']],
    expected: 'в режиме словаря только объекты после delete', args: ['24'] },
  { file: 'results/extra/howto-jol.txt', changes: [after(/(Instance size: )\d+/, '32')],
    expected: 'Объект `Long`: 32 байта' },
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
    expected: slideLine },
  { file: slides, changes: [['- **B** Примерно в 4 раза\n- **C** Примерно в 2 раза',
    '- **B** Примерно в 2 раза\n- **C** Примерно в 4 раза']], expected: 'Ответ: B</div>' },
  { file: 'results/jmh/BranchBench.json', changes: [fasterSorted], expected: 'Ответ: Java — A, Node.js — A</div>' },
  { file: slides, changes: [['- **C** Станет медленнее', '- **C** Не станет медленнее']],
    expected: 'проверке незнаком вариант «Не станет медленнее»' },
  { file: slides, changes: [['- **C** В 1000 раз', `- **C** В ${millions} миллионов раз`]],
    expected: 'подтверждает сразу варианты C и D' },
  { file: slides, changes: [['- **A** Тоже примерно в 9 раз\n- **B** Примерно в 4 раза\n- **C** Примерно в 2 раза',
    `- **A** Тоже примерно в 9 раз\n- **B** Примерно в ${10 * stride} раз\n`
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
  // Each case makes one pass of VectorSumBench 1.4 times slower or faster, which takes a ratio out of the range of
  // its claim.
  // Either of the passes with one sum is the slower one.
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
    expected: `${slideLine} с числами из замера: - На 100 млн чисел: одна сумма` },
  { file: 'results/extra/native-baked.txt', changes: [[/(size=\s*100\D?000\s+static final:\s+)\S+/, '$1NaN']],
    expected: 'не время «NaN»' },
  { file: 'results/live/toggle.txt', changes: [[/(t= +3[.,]5 с +weight=0 +)\S+/, '$1NaN']],
    expected: 'не время «NaN»' },
  { file: 'results/extra/native-baked.txt',
    changes: [after(/(size= +100\D?000 +static final: +)[\d,.\u00a0\u202f]+/, '500.0')],
    expected: 'на всех трёх размерах', args: ['06'] },
  { file: 'results/incomplete', changes: [() => 'unfinished'], expected: 'Полный замер не закончен', args: ['08'],
    intact: 'slides/charts/08-branch-predictor.svg' },
  { file: 'results/extra/howto-node-dictionary.txt', changes: [[/^Node v[\d.]+$/m, 'Node v0.0.1']],
    expected: 'режим словаря проверен той же версией Node.js', args: ['24'] },
  { file: 'results/extra/howto-node-young.txt',
    changes: [[/(умолчанию +в молодом поколении после сортировки )0/, '$110000']],
    expected: 'по умолчанию к сборке объекты уже в старом поколении', args: ['21'] },
  { file: 'results/extra/howto-node-young.txt', changes: [[/^Node v[\d.]+$/m, 'Node v0.0.1']],
    expected: 'молодое поколение проверено той же версией Node.js', args: ['21'] },
  { file: 'results/extra/howto-node-ic.txt', changes: [['  arr[i].x: P -> N', '  arr[i].x: P -> P']],
    expected: 'на пятой форме становится мегаморфным', args: ['19'] },
  { file: 'results/extra/howto-node-ic.txt', changes: [[/^Node v[\d.]+$/m, 'Node v0.0.1']],
    expected: 'состояния места чтения записаны той же версией Node.js', args: ['19'] },
  { file: 'results/jmh/LocalityBench.json',
    changes: [retimed('sumIfLargeBranchy', { order: 'SORTED_THEN_YOUNG_GC', size: '10000000' }, time => time * 5)],
    expected: 'в порядке добавления обход больше чем втрое дольше', args: ['11'] },
  { file: 'results/jmh/StrideBench.json', changes: [retimed('stride4', { size: '100000000' }, time => time * 1.1)],
    expected: 'на 100 млн чисел времена шагов 4 и 8 различаются меньше чем на 5 %' },
  // A listing of a slide, the shift of compressed references, the version of V8 and a chart that is missing
  { file: slides,
    changes: [['mov   x0, xzr                  ; s = 0;  // s: x0',
      'mov   x0, x1                   ; s = 0;  // s: x0']],
    expected: 'не повторяет results/extra/asm-score-static.s' },
  { file: 'results/extra/asm-trust-double.s', changes: [[/(fmul\s+d\d+, d\d+, )d\d+/g, '$1d31']],
    expected: 'в staticFinalDouble умножение на константу 0.0 осталось в цикле' },
  { file: 'results/extra/v8-branch-log.txt', changes: null, expected: 'сначала нужен замер, make node-branch-asm' },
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
  { file: 'results/extra/cache-sizes.txt', changes: [[/(perflevel1\.l1dcachesize: )\d+/, '$116384']],
    expected: 'массив из 4000 чисел помещается в L1' },
  { file: 'results/extra/cache-sizes.txt', changes: [[/(perflevel1\.l2cachesize: )\d+/, '$1131072']],
    expected: 'список на 10 тыс. объектов меньше кэша L2' },
  { file: 'results/extra/native.txt', changes: [['static final=0,', 'static final=3,']],
    expected: 'вес обоих образов Native Image равен 0' },
  { file: 'results/jmh/StrideBench.json', changes: [fasterInCache],
    expected: 'превышает время в L1 меньше чем на 10 %' },
  { file: 'results/extra/cache-sizes.txt', changes: [[/(perflevel0\.l2cachesize: )\d+/, '$11099511627776']],
    expected: 'в пробе есть массивы не больше L1, не больше L2 и больше L2' },
  { file: 'results/extra/cache-probe.txt', changes: [rowTimes('128 KB', '512 KB')],
    expected: 'в массивах не больше L1 чтение быстрее, чем в любом массиве больше L1' },
  { file: 'results/extra/cache-probe.txt', changes: [rowTimes('16 MB', '32 MB')],
    expected: 'в массивах не больше L2 чтение быстрее, чем в любом массиве больше L2' },
  { file: 'results/extra/cache-probe.txt', changes: [slowerMemory],
    expected: `${slideLine} с числами из замера: **Вывод.** Одно чтение из памяти` },
  { file: 'results/extra/gc-layout.txt',
    changes: [after(/(after the forced young collection +collections +\d+ +moved +\d+ [^\n]*pass +)([\d.,]+)/,
      ms => (decimal(ms) - 5).toFixed(2))],
    expected: `${slideLine} с числами из замера: <div class="aside">С G1 по умолчанию сборка мусора перенесла` },
  { file: slides, changes: [otherNumber(/(\*\*Загадка\.\*\* Линии те же, а шаг 1 в )(\d+(?:,\d+)?)/)],
    expected: `${slideLine} с числами из замера: **Загадка.**` },
  { file: slides, changes: [otherNumber(/(а идёт лишь в )(\d+(?:,\d+)?)/)],
    expected: `${slideLine} с числами из замера: <span class="ask">Почему шаг 8 читает` },
  { file: slides, changes: [otherNumber(/(время на линию одинаковое, около )(\d+)/)],
    expected: `${slideLine} с числами из замера: - 100 млн чисел: у шагов 4 и 8` },
  { file: slides, changes: [otherNumber(/(\*\*одна сумма: )(\d+)/)],
    expected: `${slideLine} с числами из замера: **одна сумма:` },
  { file: slides, changes: [otherNumber(/(\*\*четыре суммы: )(\d+)/)],
    expected: `${slideLine} с числами из замера: **четыре суммы:` },
  // The generator must reject a 50 ns record when the chart says that the method still passes over the array
  { file: 'results/jmh/FlagsBench.json', changes: [retimed('numericField', { size: '1000000' }, () => 50)],
    expected: 'long-поле с весом 0: проход по массиву идёт' },
  { file: 'results/jmh/TrustBench.json', changes: [retimed('staticFinalDouble', { size: '1000000' }, () => 50)],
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

let failed = 0;
try {
  const skipped = new Set(['.git', '.gradle', 'build', 'bin']);
  cpSync(root, copy, { recursive: true, filter: path => !skipped.has(basename(path)) });
  const clean = run([]);
  if (clean.status !== 0) throw new Error(`The copy fails before any change: ${clean.errors.slice(0, 500)}`);

  for (const { file, fixture, changes, expected, args = [], intact } of cases) {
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
      console.log(`STALE ${file}: ${stale}`);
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
    const problems = [
      ...untouched ? [] : [`the file ${intact} is written`],
      ...output.status === code ? [] : [`the exit code ${output.status}, expected ${code}`],
      ...expected === null || output.errors.includes(expected) ? [] : [`no «${expected}»`],
    ];
    const reported = problems.length === 0;
    failed += reported ? 0 : 1;
    // The text that a case writes tells apart the cases with one expected message
    const written = changes
      ?.map(change => (typeof change === 'function' ? change.name : `${change[0]} → ${change[1]}`))
      .join(', ')
      .replace(/\s+/g, ' ');
    console.log(`${reported ? 'OK   ' : 'FAIL '} ${file}: ${expected ?? 'the generator passes'}`
      + ` [${written ?? 'removed'}]`);
    if (!reported) console.log(`  ${problems.join('. ')}\n${output.errors.slice(0, 600)}`);
  }
} finally {
  rmSync(copy, { recursive: true, force: true });
}
console.log(`Случаев ${cases.length}, не прошло ${failed}`);
process.exitCode = failed ? 1 : 0;
