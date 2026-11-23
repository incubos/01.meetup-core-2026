# All meetup commands. Run make help for the list of targets with descriptions.

SHELL := /bin/bash

JAR := build/libs/benchmarks.jar
# The JDK comes from JAVA_HOME and falls back to PATH
JAVA := $(if $(JAVA_HOME),$(JAVA_HOME)/bin/java,java)

# Benchmark name filter and extra JMH arguments for the bench target
BENCH ?=
JMH ?=

# Passes a value to the shell as one word: single quotes around it, and each quote inside becomes '\''
quote = '$(subst ','\'',$(1))'

# Contents of the full measurement. For example, BENCHES=StrideBench narrows it down.
BENCHES ?= TogglesBench TrustBench FlagsBench BranchBench LocalityBench StrideBench
NODE_SCRIPTS ?= act1-constant act1-shapes act1-shapes-real act2-branch act2-locality act3-stride

# JMH settings for live demos: one fork, three warmup and three measurement iterations of one second each
LIVE ?= -f 1 -wi 3 -i 3 -w 1 -r 1
# JMH launch for live demos. The filter drops service lines and a failing benchmark fails the target.
SHOW := set -o pipefail; "$(JAVA)" -jar $(JAR) -foe true
BRIEF := $(LIVE) 2>&1 | awk -f tools/brief.awk

# Port of the slides server
PORT ?= 8080

# Minimum share of idle CPU in percent that a measurement needs. 0 turns the check off
QUIET_IDLE ?= 75

# The Homebrew graalvm formula does not put native-image on PATH
NATIVE_IMAGE ?= $(shell brew --prefix graalvm)/bin/native-image

# The probe of the strides runs in a JVM with a heap like the one of StrideBench
PROBE := "$(JAVA)" -Xms2g -Xmx2g -XX:+AlwaysPreTouch -cp $(JAR) meetup.cpu.StrideProbe
# The probe of the caches needs the same heap: two arrays of 512 MB are alive at the same time.
# The JIT must not inline the loops of the sums into their callers.
# Then the machine code that make asm prints for such a loop is the code that a pass runs.
SUM_LOOPS := meetup.cpu.CacheProbe::sum*
PROBE_CACHE_JVM := -Xms2g -Xmx2g -XX:+AlwaysPreTouch -XX:CompileCommand=quiet \
	"-XX:CompileCommand=dontinline,$(SUM_LOOPS)"
PROBE_CACHE := "$(JAVA)" $(PROBE_CACHE_JVM) -cp $(JAR) meetup.cpu.CacheProbe

# HotSpot prints the machine code of a method with the library hsdis: the output goes to build/asm and
# tools/hsdis-listing.sh cuts the listing out of it
ASM := "$(JAVA)" -XX:+UnlockDiagnosticVMOptions -XX:CompileCommand=quiet

SUM := meetup.memory.BranchBench::sumIfLarge

# Runs a class with the machine code of one method printed and cuts out the last C2 version of the method.
# Arguments: JVM options, the method for PrintAssembly, the class and its arguments, the method as the log names it, the
# name of the files, and optionally a setting of the environment for the script, for example FIRST=1.
define listing
	$(ASM) $(1) "-XX:CompileCommand=PrintAssembly,$(2)" -cp $(JAR) $(3) > build/asm/$(5).txt
	$(6) tools/hsdis-listing.sh '$(4)' < build/asm/$(5).txt > build/asm/asm-$(5).s
endef

# JIT output goes to jit.log so it does not mix with the demo output
DEMO := "$(JAVA)" -XX:+UnlockDiagnosticVMOptions -XX:-DisplayVMOutput -XX:+LogVMOutput -XX:LogFile=jit.log \
	-XX:+PrintCompilation -cp $(JAR) meetup.jit.ToggleLiveDemo

# Logs of the traced demo. The output of the VM goes to stderr so that it does not mix with the output of the demo.
TRACE := build/trace

# Measurements must not compete for the CPU. Even with make -j the targets run one after another.
.NOTPARALLEL:

.DEFAULT_GOAL := help
.PHONY: help slides pdf build bench measure check-full check-quiet measure-jmh measure-node measure-live measure-extra \
	results/machine.txt charts q1 trust flags demo demo-jit q2 q3 q4 gc gc-default q5 q6 probe steady native native-baked \
	demo-trace asm howto slides-fit probe-cache probe-gc probe-misses node-constant node-asm node-shapes node-shapes-real \
	node-branch node-locality node-stride clean

help: ## Показать этот список
	@awk -F ':.*## ' '/^[a-z0-9-]+:.*## / { printf "  make %-18s %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

# --- Slides ---

slides: ## Сервер слайдов, адрес в выводе. Страница обновляется при каждом сохранении slides.md или theme.css
	@echo "Слайды: http://localhost:$(PORT)/slides.md"
	PORT=$(PORT) marp --server slides

slides-fit: ## Проверка, что все слайды помещаются в рамку, нужен Chrome
	tools/slides-fit.sh

pdf: ## Слайды в файл slides/slides.pdf
	marp --pdf --allow-local-files --theme-set slides/theme.css -o slides/slides.pdf -- slides/slides.md

# --- Build ---

# Gradle decides whether the jar is up to date. A list of source files in make would miss a deleted file.
$(JAR): FORCE
	@./gradlew -q jar

FORCE:

build: $(JAR) ## Собрать build/libs/benchmarks.jar

# --- Measurements ---

bench: $(JAR) ## Запустить JMH как есть: make bench BENCH=StrideBench JMH="-f 1 -wi 2 -i 2"
	"$(JAVA)" -jar $(JAR) -foe true $(if $(BENCH),$(call quote,$(BENCH))) $(JMH)

# A sleep in the middle of a benchmark ruins its numbers, so the machine is kept awake
CAFFEINATE := $(shell command -v caffeinate >/dev/null 2>&1 && echo caffeinate -i)

measure: check-full check-quiet ## Полный замер на этой машине, результаты ложатся в results/
	$(CAFFEINATE) $(MAKE) FULL=1 measure-jmh measure-node measure-live measure-extra

# The full measurement replaces the recorded CPU and Node version, so it must run every benchmark and every script
check-full:
	@if [ -n "$(filter-out file,$(origin BENCHES) $(origin NODE_SCRIPTS))" ]; then \
		echo "Полный замер идёт без BENCHES и NODE_SCRIPTS: для части замеров есть measure-jmh и measure-node"; \
		exit 1; \
	fi

# Background load spoils the numbers. The check samples the CPU for two seconds and names the busiest processes.
check-quiet: ## Проверить, что машина достаточно свободна для замера (macOS)
	@case "$(QUIET_IDLE)" in ''|*[!0-9]*) echo "QUIET_IDLE должен быть целым числом: $(QUIET_IDLE)"; exit 1;; esac; \
	if [ "$(QUIET_IDLE)" -eq 0 ]; then echo "Проверка отключена: QUIET_IDLE=0"; exit 0; fi; \
	if [ "$$(uname)" != Darwin ]; then echo "Проверка пропущена: нужен top из macOS"; exit 0; fi; \
	idle=$$(top -l 2 -s 2 -n 0 | grep "CPU usage" | tail -1 | sed -E "s/.* ([0-9]+)[.,][0-9]+% idle.*/\1/"); \
	case "$$idle" in ''|*[!0-9]*) echo "Не удалось разобрать вывод top: $$idle"; exit 1;; esac; \
	echo "Свободный процессор: $$idle%, нужно не меньше $(QUIET_IDLE)%"; \
	if [ "$$idle" -lt "$(QUIET_IDLE)" ]; then \
		echo "Машина занята. Больше всего процессора берут:"; \
		ps -A -o %cpu,comm -r | head -6 | cut -c1-90; \
		echo "Закройте их и повторите. Проверку отключает QUIET_IDLE=0"; \
		exit 1; \
	fi

# Set by the full measurement only
FULL ?=

# Records where the results come from: the output of a command goes to a file that the charts read.
# Only the full measurement may change a recorded value. A partial run would relabel the results of the other runs.
define record
	@mkdir -p $(dir $(1))
	@set -e; new=$$($(2)); \
	if [ -f $(1) ] && [ "$$(cat $(1))" != "$$new" ] && [ -z "$(FULL)" ]; then \
		echo "$(3): нужен полный замер, make measure"; \
		exit 1; \
	fi; \
	printf '%s\n' "$$new" > $(1)
endef

MACHINE := sysctl -n machdep.cpu.brand_string 2>/dev/null || uname -m; \
	sysctl -n hw.cachelinesize 2>/dev/null || getconf LEVEL1_DCACHE_LINESIZE

# CPU model and cache line size for chart captions
results/machine.txt:
	$(call record,$@,$(MACHINE),Процессор отличается от процессора остальных результатов)

measure-jmh: $(JAR) results/machine.txt ## Все бенчмарки JMH с настройками из аннотаций, результаты в results/jmh/
	@mkdir -p results/jmh
	@set -e; for bench in $(BENCHES); do \
		"$(JAVA)" -jar $(JAR) -foe true $$bench -rf json -rff results/jmh/$$bench.json; \
		sed -E 's#("jvm" : )"[^"]*"#\1"java"#' results/jmh/$$bench.json > results/jmh/$$bench.json.tmp; \
		mv results/jmh/$$bench.json.tmp results/jmh/$$bench.json; \
	done

measure-node: results/machine.txt ## Все эксперименты на Node.js, вывод в results/node/
	$(call record,results/node/version.txt,node --version,Версия Node отличается от версии остальных результатов)
	@set -e -o pipefail; for script in $(NODE_SCRIPTS); do \
		node node/$$script.js | tee results/node/$$script.txt; \
	done

measure-live: $(JAR) results/machine.txt ## Живое демо на 12 секунд, вывод и события JIT в results/live/
	@mkdir -p results/live
	@rm -f jit.log
	@set -e -o pipefail; $(DEMO) 100000 12 | tee results/live/toggle.txt
	@grep scoreDynamic jit.log > results/live/jit.txt

# Each run changes one thing against the main set: the JVM flags of a single benchmark or the compiler of the demo.
# The command line replaces the flags that the annotations set, so the heap flags are repeated here.
measure-extra: $(JAR) results/machine.txt demo-trace probe-gc ## Дополнительные замеры, журналы и пробы в results/extra/
	@mkdir -p results/extra
	@set -e -o pipefail; \
	"$(JAVA)" -jar $(JAR) -foe true 'LocalityBench.sum$$' -p size=10000000 \
		-p order=ALLOCATION,SORTED,SORTED_THEN_YOUNG_GC -jvmArgsAppend "-Xms3g -Xmx3g" \
		-rf json -rff results/extra/GcDefault.json; \
	"$(JAVA)" -jar $(JAR) -foe true 'BranchBench.sumIfLarge$$' \
		-jvmArgsAppend "-Xms1g -Xmx1g -XX:-UseSuperWord" -rf json -rff results/extra/BranchNoSuperWord.json; \
	$(PROBE) | tee results/extra/stride-probe.txt; \
	$(PROBE_CACHE) | tee results/extra/cache-probe.txt; \
	if command -v jq > /dev/null && xcrun --find xctrace > /dev/null 2>&1; then \
		JAVA="$(JAVA)" tools/l1d-misses.sh $(JAR) | tee results/extra/l1d-misses.txt; \
	else \
		rm -f results/extra/l1d-misses.txt; \
		echo "xctrace или jq не найден: прежние промахи L1D удалены, проверки по ним пропущены"; \
	fi; \
	for variant in no-osr:-XX:-UseOnStackReplacement single-compiler:-XX:-TieredCompilation \
			notify10:-XX:Tier3BackedgeNotifyFreqLog=10 interp-notify11:-XX:Tier0BackedgeNotifyFreqLog=11 \
			interp-notify12:-XX:Tier0BackedgeNotifyFreqLog=12; do \
		name=$${variant%%:*}; flag=$${variant#*:}; \
		"$(JAVA)" $$flag -cp $(JAR) meetup.jit.ToggleLiveDemo 100000 12 | tee results/extra/demo-$$name.txt; \
	done; \
	cp $(TRACE)/summary.txt results/extra/demo-trace.txt; \
	cp build/gc-layout.txt results/extra/gc-layout.txt; \
	for name in GcDefault BranchNoSuperWord; do \
		sed -E 's#("jvm" : )"[^"]*"#\1"java"#' results/extra/$$name.json > results/extra/$$name.json.tmp; \
		mv results/extra/$$name.json.tmp results/extra/$$name.json; \
	done
	@if [ -x "$(NATIVE_IMAGE)" ]; then \
		$(MAKE) --no-print-directory build/toggles-native build/toggles-native-baked > /dev/null; \
	fi
	@if [ -x "$(NATIVE_IMAGE)" ]; then \
		set -e -o pipefail; \
		build/toggles-native -Dfeature.weight=0 | tee results/extra/native.txt; \
		build/toggles-native-baked -Dfeature.weight=3 | tee results/extra/native-baked.txt; \
	else \
		rm -f results/extra/native.txt results/extra/native-baked.txt; \
		echo "native-image не найден: прежние результаты Native Image удалены, график 06 их требует"; \
	fi

charts: ## Перерисовать графики в slides/charts/ по результатам из results/
	node charts/build.mjs

# --- Live show ---

q1: $(JAR) ## Вопрос 1: вес 0 в поле и в static final, массив на 10 млн
	@$(SHOW) 'TogglesBench.(beanField|staticFinal)' -p weight=0 -p size=10000000 $(BRIEF)

trust: $(JAR) ## Акт 1: что C2 считает константой
	@$(SHOW) TrustBench $(BRIEF)

flags: $(JAR) ## Акт 1: выключенный флаг в пяти местах
	@$(SHOW) FlagsBench -p size=1000000 $(BRIEF)

demo: $(JAR) ## Акт 1: вес переключается на лету каждые 3 секунды
	@rm -f jit.log
	$(DEMO)

demo-jit: ## Для второго окна терминала: что JIT делает с scoreDynamic во время демо
	tail -F jit.log | grep --line-buffered scoreDynamic

demo-trace: $(JAR) ## Акт 1: демо с журналами HotSpot в build/trace и итог по медленному окну, 15 секунд
	@mkdir -p $(TRACE)
	@"$(JAVA)" -XX:+UnlockDiagnosticVMOptions -XX:+LogCompilation -XX:LogFile=$(TRACE)/compilation.log \
		-XX:+PrintTieredEvents -XX:+DisplayVMOutputToStderr \
		-Xlog:inlinecache=trace:file=$(TRACE)/inlinecache.log:uptime \
		-Xlog:nmethod+barrier=trace:file=$(TRACE)/osr.log:uptime \
		-cp $(JAR) meetup.jit.ToggleLiveDemo 100000 12 > $(TRACE)/demo.txt 2> $(TRACE)/tiered.log
	@test -s $(TRACE)/inlinecache.log
	@test -s $(TRACE)/tiered.log
	@set -e -o pipefail; { grep -E 't= +9[.,]5 ' $(TRACE)/demo.txt; grep -E 't= +10[.,]0 ' $(TRACE)/demo.txt; \
		tools/demo-trace-summary.sh $(TRACE); } | tee $(TRACE)/summary.txt

q2: $(JAR) ## Вопрос 2: long[] на 1 млн, случайный и отсортированный, с cmov и с if
	@$(SHOW) BranchBench -tu ms $(BRIEF)

q3: $(JAR) ## Вопрос 3: обход ArrayList<Long> на 10 млн до сортировки и после
	@$(SHOW) 'LocalityBench.sum$$' -p size=10000000 -p order=ALLOCATION,SORTED -tu ms $(BRIEF)

q4: $(JAR) ## Вопрос 4: тот же список с условием и запретом cmov
	@$(SHOW) LocalityBench.sumIfLargeBranchy -p size=10000000 -p order=ALLOCATION,SORTED -tu ms $(BRIEF)

gc: $(JAR) ## Акт 2, поворот: отсортированный список до молодой сборки и после неё
	@$(SHOW) 'LocalityBench.sum$$' -p size=10000000 -p order=SORTED,SORTED_THEN_YOUNG_GC -tu ms $(BRIEF)

# The command line replaces the Serial GC and the 2 GB young generation that LocalityBench sets with annotations
gc-default: $(JAR) ## То же, что gc, но с G1 и молодым поколением по умолчанию, куча 3 ГБ
	@$(SHOW) 'LocalityBench.sum$$' -p size=10000000 -p order=SORTED,SORTED_THEN_YOUNG_GC \
		-jvmArgsAppend "-Xms3g -Xmx3g" -tu ms $(BRIEF)

q5: $(JAR) ## Вопрос 5: шаг 1 и шаг 8 на массиве в 32 КБ
	@$(SHOW) 'StrideBench.stride(1|8)$$' -p size=4096 $(BRIEF)

q6: $(JAR) ## Вопрос 6: шаги 1, 8 и 16 на массиве в 512 МБ
	@$(SHOW) 'StrideBench.stride(1|8|16)$$' -p size=67108864 -tu ms $(BRIEF)

probe: $(JAR) ## Акт 3: почему шаг 16 медленнее шага 8, проба на массиве в 512 МБ, около 6 секунд
	@$(PROBE)

probe-cache: $(JAR) ## Акт 3: время чтения по размеру массива, быстрый режим шага 128 байт, суммы и цепочки чтений
	@$(PROBE_CACHE)

probe-gc: $(JAR) ## Акт 2: какие объекты списка переносит молодая сборка у G1 и Serial, около минуты
	@set -e -o pipefail; \
	for flags in "-XX:+UseG1GC -Xms3g -Xmx3g" "-XX:+UseG1GC -Xms3g -Xmx3g -Xmn2g" \
			"-XX:+UseSerialGC -Xms3g -Xmx3g -Xmn2g -XX:SurvivorRatio=2 -XX:+AlwaysPreTouch" \
			"-XX:+UseSerialGC -Xms3g -Xmx3g -Xmn256m"; do \
		"$(JAVA)" $$flags -Xlog:gc+heap+coops=debug -cp $(JAR) meetup.memory.GcLayout | grep -v "^# WARNING"; \
	done | tee build/gc-layout.txt

probe-misses: $(JAR) ## Акт 3: промахи L1D в быстром и медленном режиме шага 128 байт, нужны Xcode и jq, около 3 минут
	@JAVA="$(JAVA)" tools/l1d-misses.sh $(JAR)

asm: $(JAR) ## Акты 1–3: машинный код циклов и ловушка JIT в results/extra/asm-*, нужна hsdis
	@test "$$(uname -m)" = arm64 || \
		{ echo "Листинги записаны для ARM64, на $$(uname -m) они были бы другими" >&2; exit 1; }
	@mkdir -p build/asm results/extra
	$(call listing,-Dfeature.weight=0,meetup.jit.Scoring::score*,meetup.jit.AsmScoring,Scoring::scoreStatic,score-static)
	$(call listing,-Dfeature.weight=0,meetup.jit.Scoring::score*,meetup.jit.AsmScoring,Scoring::score,score)
	$(call listing,-Xbatch,meetup.jit.AsmGuard::score,meetup.jit.AsmGuard,AsmGuard::score,guard,FIRST=1)
	@set -e -o pipefail; \
	"$(JAVA)" -Xbatch -XX:+PrintCompilation -cp $(JAR) meetup.jit.AsmGuard > build/asm/guard-run.txt; \
	grep -E 'AsmGuard::score|^warm|^call with' build/asm/guard-run.txt > build/asm/asm-guard-log.txt; \
	grep -q 'made not entrant: uncommon trap' build/asm/asm-guard-log.txt
	$(call listing,,$(SUM),meetup.memory.AsmBranch,BranchBench::sumIfLarge,sum-cmov)
	$(call listing,,$(SUM),meetup.memory.AsmBranch sumIfLarge sorted,BranchBench::sumIfLarge,sum-cmov-sorted)
	$(call listing,-XX:ConditionalMoveLimit=0,$(SUM),meetup.memory.AsmBranch,BranchBench::sumIfLarge,sum-if)
	$(call listing,,$(SUM)Mixed,meetup.memory.AsmBranch sumIfLargeMixed,BranchBench::sumIfLargeMixed,sum-mixed)
	$(call listing,,meetup.cpu.StrideBench::stride1,meetup.cpu.AsmStride,StrideBench::stride1,stride1)
	$(ASM) $(PROBE_CACHE_JVM) "-XX:CompileCommand=PrintAssembly,$(SUM_LOOPS)" -cp $(JAR) meetup.cpu.CacheProbe sums \
		> build/asm/sums.txt
	@set -e -o pipefail; \
	for loop in sumPair:pair sum2:two sumXorOutside:xor-outside sumXorInside:xor-inside; do \
		ONLY=1 tools/hsdis-listing.sh "CacheProbe::$${loop%%:*}" < build/asm/sums.txt > build/asm/asm-sum-$${loop#*:}.s; \
	done; \
	grep -E '^(sums of all longs|  .* ms +[0-9.,]+ ns per read$$)' build/asm/sums.txt > build/asm/asm-sums-log.txt; \
	test "$$(grep -c 'ns per read' build/asm/asm-sums-log.txt)" -eq 14
	cp build/asm/asm-*.s build/asm/asm-guard-log.txt build/asm/asm-sums-log.txt results/extra/

howto: $(JAR) ## Акты 1–3: примеры вывода флагов диагностики JVM и Node в results/extra/howto-*
	@mkdir -p build/howto results/extra
	@set -e -o pipefail; \
	"$(JAVA)" -Xms64m -Xmx64m -XX:+UseSerialGC -Xlog:gc -cp $(JAR) meetup.memory.GcLogDemo > build/howto/java-gc.txt; \
	"$(JAVA)" -cp $(JAR) meetup.memory.JolLong > build/howto/jol.txt 2> /dev/null; \
	node --trace-gc node/howto-gc.js > build/howto/node-gc.txt; \
	node --trace-opt --trace-deopt node/act1-shapes.js 4 > build/howto/node-trace-opt.txt; \
	node --allow-natives-syntax node/howto-same-map.js > results/extra/howto-node-same-map.txt; \
	grep '^\[.*\]\[info\]\[gc\]' build/howto/java-gc.txt | sed -n 1,8p > results/extra/howto-java-gc.txt; \
	grep -v WARNING build/howto/jol.txt > results/extra/howto-jol.txt; \
	grep Scavenge build/howto/node-gc.txt | sed -n 1,3p | sed -E 's/, pooled.*//' > results/extra/howto-node-gc.txt; \
	grep sumX build/howto/node-trace-opt.txt | sed -n 1,3p \
		| sed -E 's/ \(sfi = 0x[0-9a-f]+\)//; s/ 0x[0-9a-f]+//g' > results/extra/howto-node-trace-opt.txt; \
	for file in java-gc jol node-gc node-trace-opt node-same-map; do test -s results/extra/howto-$$file.txt; done

steady: $(JAR) ## Акт 1 без JMH на HotSpot: вес в static final и вес в параметре
	"$(JAVA)" -Dfeature.weight=0 -cp $(JAR) meetup.jit.ToggleSteadyMain

build/toggles-native: $(JAR)
	"$(NATIVE_IMAGE)" -cp build/classes/java/main -o $@ meetup.jit.ToggleSteadyMain

# StaticFlags is initialized while the image is built, so the weight 0 is baked into the image
build/toggles-native-baked: $(JAR)
	"$(NATIVE_IMAGE)" -Dfeature.weight=0 --initialize-at-build-time=meetup.jit.StaticFlags \
		-cp build/classes/java/main -o $@ meetup.jit.ToggleSteadyMain

native: build/toggles-native ## То же в GraalVM Native Image: вес 0 задан при запуске
	build/toggles-native -Dfeature.weight=0

native-baked: build/toggles-native-baked ## Native Image с весом 0, зашитым при сборке: при запуске просим вес 3
	build/toggles-native-baked -Dfeature.weight=3

node-constant: ## Акт 1, Node: цикл остаётся даже с нулём прямо в коде
	node node/act1-constant.js

# V8 prints the machine code of a function with --print-opt-code.
# The listings are made with OSR switched off, and the tool requires exactly one version of TurboFan for a function.
# The log of the optimizations is made by a separate run with OSR.
# The log has no addresses and no times, and the order of its lines depends on the concurrent compilation.
# The listings are for ARM64: the tool counts 4 bytes for an instruction.
# The files are made in build/v8 and copied to results/extra/ only when all of them are made.
node-asm: ## Акт 1, Node: машинный код циклов V8 и журнал оптимизаций в results/extra/
	@test "$$(node -p process.arch)" = arm64 || \
		{ echo "Листинги записаны для ARM64, Node здесь $$(node -p process.arch)" >&2; exit 1; }
	@mkdir -p build/v8 results/extra
	@set -e -o pipefail; \
	node --version > build/v8/version.txt; \
	for loop in literalZero:literal-zero emptyLoop:empty-loop fromParam:from-param; do \
		MASK=0 node --no-use-osr --print-opt-code --print-opt-code-filter=$${loop%%:*} node/act1-constant.js \
			> build/v8/$${loop#*:}.txt; \
		tools/v8-listing.sh $${loop%%:*} < build/v8/$${loop#*:}.txt > build/v8/asm-v8-$${loop#*:}.s; \
	done; \
	MASK=0 node --trace-opt --trace-deopt node/act1-constant.js \
		| grep -E 'literalZero|emptyLoop|fromParam' | sed -E 's/0x[0-9a-f]+/ADDR/g; s/ - took [^]]*//' \
		> build/v8/trace-opt.txt; \
	cp build/v8/asm-v8-literal-zero.s build/v8/asm-v8-empty-loop.s build/v8/asm-v8-from-param.s results/extra/; \
	cp build/v8/trace-opt.txt results/extra/v8-trace-opt.txt; \
	cp build/v8/version.txt results/extra/v8-node-version.txt

node-shapes: ## Акт 1, Node: чем больше форм объектов, тем медленнее чтение поля
	node node/act1-shapes.js

node-shapes-real: ## Акт 1, Node: необязательное поле и delete меняют форму объекта
	node node/act1-shapes-real.js

node-branch: ## Акт 2, Node: сортировка ускоряет цикл с условием
	node node/act2-branch.js

node-locality: ## Акт 2, Node: сортировка объектов и молодая сборка мусора, нужно около 2 ГБ памяти
	node node/act2-locality.js

node-stride: ## Акт 3, Node: каждый N-й элемент, нужен 1 ГБ памяти
	node node/act3-stride.js

# --- Cleanup ---

clean: ## Удалить всё собранное, results/ остаётся
	./gradlew -q clean
	rm -f jit.log slides/slides.pdf
