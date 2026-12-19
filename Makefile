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

# The benchmarks and the scripts whose records make charts reads from results/jmh/ and results/node/
JMH_RECORDS := TogglesBench TrustBench FlagsBench BranchBench LocalityBench StrideBench
NODE_RECORDS := constant shapes shapes-real branch locality stride
# Contents of the full measurement. For example, BENCHES=StrideBench narrows it down.
BENCHES ?= $(JMH_RECORDS)
NODE_SCRIPTS ?= $(NODE_RECORDS)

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
# The probe of the caches keeps a large array of 100 million longs (800 MB) and allocates more arrays of that size.
# Several groups keep two of them alive at once, so the heap is 3 GB.
# The JIT must not inline the loops of the sums into their callers.
# So make asm prints the machine code of the method that a pass calls.
SUM_LOOPS := meetup.cpu.CacheProbe::sum*
PROBE_CACHE_JVM := -Xms3g -Xmx3g -XX:+AlwaysPreTouch -XX:CompileCommand=quiet \
	"-XX:CompileCommand=dontinline,$(SUM_LOOPS)"
PROBE_CACHE := "$(JAVA)" $(PROBE_CACHE_JVM) -cp $(JAR) meetup.cpu.CacheProbe
# The JIT must not inline the methods sum1, sum2, sum4 and sum8 of OverlapProbe into the passes.
# So both kinds of passes call the same method of the loop. make asm prints the machine code of sum8 from its own run.
PASS_LOOPS := meetup.cpu.OverlapProbe::sum*
PASS_8 := meetup.cpu.OverlapProbe::sum8
PROBE_OVERLAP_JVM := -XX:CompileCommand=quiet "-XX:CompileCommand=dontinline,$(PASS_LOOPS)"
PROBE_OVERLAP := "$(JAVA)" $(PROBE_OVERLAP_JVM) -cp $(JAR) meetup.cpu.OverlapProbe

# HotSpot prints the machine code of a method with the library hsdis: the output goes to build/asm and
# tools/hsdis-listing.sh cuts the listing out of it
ASM := "$(JAVA)" -XX:+UnlockDiagnosticVMOptions -XX:CompileCommand=quiet

SUM := meetup.memory.BranchBench::sumIfLarge
# A variable holds the comma of the option, which $(call) would take as the end of an argument
TRUST := meetup.jit.TrustBench::staticFinalDouble
NOINLINE := "-XX:CompileCommand=dontinline,$(TRUST)"
FLAG := meetup.jit.FlagsBench::plainField
FLAG_NOINLINE := "-XX:CompileCommand=dontinline,$(FLAG)"
# With this diagnostic option C2 also vectorizes the loops that its heuristics consider unprofitable
VECTORIZE := -XX:AutoVectorizationOverrideProfitability=2
STRIDE := meetup.cpu.StrideBench::stride1
# The loops with vector sums use the Vector API, which is an incubator module
VECTOR_API := --add-modules=jdk.incubator.vector

# Runs a class with PrintAssembly for the methods that match a filter and cuts out a C2 version of one of them:
# the last one or, with FIRST=1 as the sixth argument, the first one.
# Arguments: JVM options, the filter for PrintAssembly, the class and its arguments,
# the method name as printed in the log, the stem of the two output files and an optional environment assignment.
define listing
	$(ASM) $(1) "-XX:CompileCommand=PrintAssembly,$(2)" -cp $(JAR) $(3) > build/asm/$(5).txt
	$(6) tools/hsdis-listing.sh '$(4)' < build/asm/$(5).txt > build/asm/asm-$(5).s
endef

# The listing of one loop of VectorSumBench. Arguments: the method with the loop and the name of the files.
define sum_listing
	$(call listing,$(VECTOR_API),meetup.cpu.VectorSumBench::$(1),meetup.cpu.AsmVectorSum $(1),VectorSumBench::$(1),$(2))
endef

SCORING := meetup.jit.Scoring::score*
static_name = score-static$(if $(filter 0,$(1)),,-weight$(1))
define static_listing
	$(call listing,-Dfeature.weight=$(1),$(SCORING),meetup.jit.AsmScoring,Scoring::scoreStatic,$(call static_name,$(1)))
endef

# The run of make steady, which measure-extra records
STEADY := "$(JAVA)" -Dfeature.weight=0 -cp $(JAR) meetup.jit.ToggleSteadyMain

# JIT output goes to jit.log so it does not mix with the demo output
DEMO := "$(JAVA)" -XX:+UnlockDiagnosticVMOptions -XX:-DisplayVMOutput -XX:+LogVMOutput -XX:LogFile=jit.log \
	-XX:+PrintCompilation -cp $(JAR) meetup.jit.ToggleLiveDemo

# Logs of the traced demo. The output of the VM goes to stderr so that it does not mix with the output of the demo.
TRACE := build/trace

# Measurements must not compete for the CPU. Even with make -j the targets run one after another.
.NOTPARALLEL:

.DEFAULT_GOAL := help
.PHONY: help slides pdf build bench measure check-full check-quiet measure-jmh measure-node measure-live measure-extra \
	check-tools results/machine.txt charts test qr toggle trust flags demo demo-jit branch locality locality-branch \
	gc-serial gc-g1 stride-4000 stride-100m probe steady \
	native native-baked demo-trace asm howto slides-fit probe-cache probe-overlap probe-gc probe-misses probe-branches \
	node-constant node-asm node-branch-asm node-shapes node-shapes-real node-toplevel node-branch node-locality \
	node-stride node-deopt measure-vectorized measure-vector-sums measure-weights clean \
	record-asm record-howto record-node-asm record-node-branch-asm record-node-toplevel probe-weights \
	measure-weight-counters

help: ## Показать этот список
	@awk -F ':.*## ' '/^[a-z0-9-]+:.*## / { printf "  make %-18s %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

# --- Slides ---

slides: ## Сервер слайдов, адрес в выводе. Страница обновляется при каждом сохранении slides.md или theme.css
	@echo "Слайды: http://localhost:$(PORT)/slides.md"
	PORT=$(PORT) marp --no-stdin --server slides

# After the prefix «Код и слайды: » the line must hold only the URL, so no neighbouring text gets into the QR code.
# The recipe puts the URL into <desc> of the picture, where make charts reads it.
# The recipe does not escape the URL for XML, so it refuses a URL with <, > or &.
qr: ## Нарисовать QR-код для слайда «Вопросы?», нужен qrencode
	@command -v qrencode > /dev/null || { echo "Нет qrencode: brew install qrencode" >&2; exit 1; }
	@lines=$$(grep '^Код и слайды: ' slides/slides.md); \
	url=$$(printf '%s\n' "$$lines" | sed -n 's/^Код и слайды: \(https:\/\/[^[:space:]<>&]\{1,\}\)$$/\1/p'); \
	[ "$$(printf '%s\n' "$$lines" | grep -c .)" = 1 ] && [ -n "$$url" ] || \
		{ printf '%s\n' "В slides/slides.md нужна одна строка «Код и слайды: https://адрес» без другого текста." \
			"В адресе не должно быть пробелов и знаков < > &. Найдено: $${lines:-ничего}" >&2; exit 1; }; \
	svg=$$(qrencode -t SVG --svg-path -m 2 -o - "$$url") || exit 1; \
	printf '%s\n' "$$svg" | url="$$url" awk '{ print } /^<svg / { print "\t<desc>" ENVIRON["url"] "</desc>" }' \
		> slides/qr.svg

slides-fit: ## Проверка, что все слайды помещаются в рамку, нужны Chrome, marp и timeout
	tools/slides-fit.sh

pdf: ## Слайды в файл slides/slides.pdf
	marp --no-stdin --pdf --allow-local-files --theme-set slides/theme.css -o slides/slides.pdf -- slides/slides.md

# --- Build ---

# Gradle decides whether the jar is up to date. A list of source files in make would miss a deleted file.
$(JAR): FORCE
	@./gradlew -q jar

FORCE:

build: $(JAR) ## Собрать build/libs/benchmarks.jar

# --- Tests ---

test: ## Тесты проб, скриптов и генератора, нужны Node.js, jq, marp, Chrome и timeout
	./gradlew -q test
	tests/xctrace-counts-test.sh
	tests/slides-fit-test.sh
	tests/measure-records-test.sh
	tests/hsdis-listing-test.sh
	tests/demo-trace-summary-test.sh
	tests/qr-test.sh
	node tests/timing-test.mjs
	node tests/generator-test.mjs
	tests/generator-select-test.sh

# --- Measurements ---

bench: $(JAR) ## Запустить JMH как есть: make bench BENCH=StrideBench JMH="-f 1 -wi 2 -i 2"
	"$(JAVA)" -jar $(JAR) -foe true $(if $(BENCH),$(call quote,$(BENCH))) $(JMH)

# A sleep in the middle of a benchmark ruins its numbers, so the machine is kept awake
CAFFEINATE := $(shell command -v caffeinate >/dev/null 2>&1 && echo caffeinate -i)

measure: check-full check-tools check-quiet ## Полный замер на этой машине, результаты ложатся в results/
	@mkdir -p $(dir $(INCOMPLETE)) && touch $(INCOMPLETE)
	$(CAFFEINATE) $(MAKE) FULL=1 measure-jmh measure-node measure-live measure-extra
	@rm $(INCOMPLETE)

# The full measurement replaces the recorded CPU and Node version, so it must run every benchmark and every script
check-full:
	@command -v node > /dev/null || { echo "Нет node: brew install node" >&2; exit 1; }
	@if [ -n "$(filter-out file,$(origin BENCHES) $(origin NODE_SCRIPTS))" ]; then \
		echo "Полный замер идёт без BENCHES и NODE_SCRIPTS: для части замеров есть measure-jmh и measure-node"; \
		exit 1; \
	fi

# A missing tool stops the measurements before they start, not at their end
check-tools: ## Проверить, что есть jq, xctrace и native-image и что sysctl показывает размеры кэшей
	@command -v jq > /dev/null || { echo "Нет jq: brew install jq" >&2; exit 1; }
	@xcrun --find xctrace > /dev/null 2>&1 || { echo "Нет xctrace: установите Xcode из App Store" >&2; exit 1; }
	@image=$$(command -v "$(NATIVE_IMAGE)"); test -f "$$image" -a -x "$$image" || \
		{ echo "Нет native-image по пути $(NATIVE_IMAGE): brew install graalvm" >&2; exit 1; }
	@sysctl -n hw.perflevel0.l1dcachesize hw.perflevel0.l2cachesize hw.perflevel1.l1dcachesize \
		hw.perflevel1.l2cachesize > /dev/null 2>&1 || \
		{ echo "sysctl не показывает кэши P- и E-ядер: полный замер идёт на Apple Silicon" >&2; exit 1; }

# Background load spoils the numbers. The check samples the CPU for two seconds and names the busiest processes.
check-quiet: ## Проверить, что машина достаточно свободна для замера (macOS)
	@case "$(QUIET_IDLE)" in ''|*[!0-9]*) echo "QUIET_IDLE должен быть целым числом: $(QUIET_IDLE)"; exit 1;; esac; \
	if [ "$(QUIET_IDLE)" -eq 0 ]; then echo "Проверка отключена: QUIET_IDLE=0"; exit 0; fi; \
	if [ "$$(uname)" != Darwin ]; then echo "Проверка пропущена: нужен top из macOS"; exit 0; fi; \
	idle=$$(top -l 2 -s 2 -n 0 | grep "CPU usage" | tail -1 | sed -E "s/.* ([0-9]+)[.,][0-9]+% idle.*/\1/"); \
	case "$$idle" in ''|*[!0-9]*) echo "Не удалось разобрать вывод top: $$idle"; exit 1;; esac; \
	echo "Свободно $$idle% процессорного времени. Нужно не меньше $(QUIET_IDLE)%"; \
	if [ "$$idle" -lt "$(QUIET_IDLE)" ]; then \
		echo "Машина занята. Процессы, которые загружают её сильнее всего:"; \
		ps -A -o %cpu,comm -r | head -6 | cut -c1-90; \
		echo "Дождитесь спада нагрузки или закройте ненужные приложения и повторите. Проверку отключает QUIET_IDLE=0"; \
		exit 1; \
	fi

# The full measurement sets it on the command line of make. A value from the environment does not count.
FULL :=

# make measure and its parts write a record here and move it into results/ only after its run succeeds,
# so a failed run keeps the earlier record
NEW := build/records

# The file stays while a full measurement has not ended: results/ may then hold records of two runs,
# some of them under the new CPU or version of Node, so the generator of the charts refuses to draw
INCOMPLETE := results/incomplete

# Records where the results come from: the output of a command goes to a file that the charts read.
# Only the full measurement may change a recorded value. A partial run would relabel the results of the other runs.
define record
	@mkdir -p $(dir $(1)) $(NEW)
	@set -e; new=$$($(2)); \
	if [ -f $(1) ] && [ "$$(cat $(1))" != "$$new" ] && [ -z "$(FULL)" ]; then \
		echo "$(3): в $(1) записано «$$(cat $(1))», сейчас «$${new}». Нужен полный замер: make measure"; \
		exit 1; \
	fi; \
	printf '%s\n' "$$new" > $(NEW)/$(notdir $(1)); \
	mv $(NEW)/$(notdir $(1)) $(1)
endef

MACHINE := sysctl -n machdep.cpu.brand_string 2>/dev/null || uname -m; \
	sysctl -n hw.cachelinesize 2>/dev/null || getconf LEVEL1_DCACHE_LINESIZE

# A partial measurement refuses the names whose records the charts do not read: their old numbers would stay.
# Arguments: the variable with the names, the names with records and the directory of these records.
define only_recorded
	@test -z "$(filter-out $(2),$($(1)))" || { echo "Лишнее в $(1): $(filter-out $(2),$($(1)))." \
		"Графики берут из $(3) только записи: $(2). Цели остальных замеров показывает make help" >&2; exit 1; }
endef

# CPU model and cache line size for chart captions
results/machine.txt:
	$(call record,$@,$(MACHINE),Процессор или размер линии кэша изменились)

measure-jmh: $(JAR) results/machine.txt ## Бенчмарки JMH из BENCHES с настройками из аннотаций, записи в results/jmh/
	@test -n "$(strip $(BENCHES))" || { echo "BENCHES не называет ни одного бенчмарка" >&2; exit 1; }
	$(call only_recorded,BENCHES,$(JMH_RECORDS),results/jmh/)
	@mkdir -p $(NEW) results/jmh
	@set -e; for bench in $(BENCHES); do \
		"$(JAVA)" -jar $(JAR) -foe true $$bench -rf json -rff $(NEW)/$$bench.json; \
		sed -E 's#("jvm" : )"[^"]*"#\1"java"#' $(NEW)/$$bench.json > $(NEW)/$$bench.json.tmp; \
		mv $(NEW)/$$bench.json.tmp results/jmh/$$bench.json; \
	done

measure-node: results/machine.txt ## Эксперименты на Node.js из NODE_SCRIPTS, вывод в results/node/
	@test -n "$(strip $(NODE_SCRIPTS))" || { echo "NODE_SCRIPTS не называет ни одного скрипта" >&2; exit 1; }
	$(call only_recorded,NODE_SCRIPTS,$(NODE_RECORDS),results/node/)
	$(call record,results/node/version.txt,node --version,Версия Node изменилась)
	@mkdir -p $(NEW)
	@set -e -o pipefail; for script in $(NODE_SCRIPTS); do \
		MASK=0 node node/$$script.js | tee $(NEW)/$$script.txt; \
		mv $(NEW)/$$script.txt results/node/$$script.txt; \
	done

measure-live: $(JAR) results/machine.txt ## Живое демо на 12 секунд, вывод и события JIT в results/live/
	@mkdir -p $(NEW) results/live
	@rm -f jit.log
	@set -e -o pipefail; \
	$(DEMO) 100000 12 | tee $(NEW)/toggle.txt; \
	grep scoreDynamic jit.log > $(NEW)/jit.txt; \
	mv $(NEW)/toggle.txt results/live/toggle.txt; \
	mv $(NEW)/jit.txt results/live/jit.txt

# The command line replaces the flags that the annotations set, so the heap flags are repeated here.
# The records of the counters hold the default variants, so the target ignores VARIANTS of the environment.
measure-extra: check-tools $(JAR) results/machine.txt demo-trace probe-gc ## Остальные замеры и пробы в results/extra/
	@mkdir -p $(NEW) results/extra
	@set -e -o pipefail; \
	"$(JAVA)" -jar $(JAR) -foe true 'LocalityBench.sum$$' -p size=10000000 \
		-p order=ALLOCATION,SORTED,SORTED_THEN_YOUNG_GC -jvmArgsAppend "-XX:+UseG1GC -Xms3g -Xmx3g" \
		-rf json -rff $(NEW)/GcDefault.json; \
	"$(JAVA)" -jar $(JAR) -foe true 'BranchBench.sumIfLarge$$' \
		-jvmArgsAppend "-Xms1g -Xmx1g -XX:-UseSuperWord" -rf json -rff $(NEW)/BranchNoSuperWord.json; \
	$(PROBE) | tee $(NEW)/stride-probe.txt; \
	mv $(NEW)/stride-probe.txt results/extra/stride-probe.txt; \
	$(PROBE_CACHE) | tee $(NEW)/cache-probe.txt; \
	mv $(NEW)/cache-probe.txt results/extra/cache-probe.txt; \
	$(PROBE_OVERLAP) | tee $(NEW)/overlap-probe.txt; \
	mv $(NEW)/overlap-probe.txt results/extra/overlap-probe.txt; \
	sysctl hw.perflevel0.l1dcachesize hw.perflevel0.l2cachesize hw.perflevel1.l1dcachesize \
		hw.perflevel1.l2cachesize > $(NEW)/cache-sizes.txt; \
	mv $(NEW)/cache-sizes.txt results/extra/cache-sizes.txt; \
	for variant in no-osr:-XX:-UseOnStackReplacement single-compiler:-XX:-TieredCompilation \
			notify10:-XX:Tier3BackedgeNotifyFreqLog=10 interp-notify11:-XX:Tier0BackedgeNotifyFreqLog=11 \
			interp-notify12:-XX:Tier0BackedgeNotifyFreqLog=12; do \
		name=$${variant%%:*}; flag=$${variant#*:}; \
		"$(JAVA)" $$flag -cp $(JAR) meetup.jit.ToggleLiveDemo 100000 12 | tee $(NEW)/demo-$$name.txt; \
		mv $(NEW)/demo-$$name.txt results/extra/demo-$$name.txt; \
	done; \
	cp $(TRACE)/summary.txt $(NEW)/demo-trace.txt; \
	mv $(NEW)/demo-trace.txt results/extra/demo-trace.txt; \
	cp build/gc-layout.txt $(NEW)/gc-layout.txt; \
	mv $(NEW)/gc-layout.txt results/extra/gc-layout.txt; \
	for name in GcDefault BranchNoSuperWord; do \
		sed -E 's#("jvm" : )"[^"]*"#\1"java"#' $(NEW)/$$name.json > $(NEW)/$$name.json.tmp; \
		mv $(NEW)/$$name.json.tmp results/extra/$$name.json; \
	done
# The images are built anew, as their compiler may have changed since the earlier build
	@$(MAKE) --no-print-directory -B build/toggles-native build/toggles-native-baked > /dev/null
	@set -e -o pipefail; \
	$(STEADY) | tee $(NEW)/steady.txt; \
	mv $(NEW)/steady.txt results/extra/steady.txt; \
	build/toggles-native -Dfeature.weight=0 | tee $(NEW)/native.txt; \
	mv $(NEW)/native.txt results/extra/native.txt; \
	build/toggles-native-baked -Dfeature.weight=3 | tee $(NEW)/native-baked.txt; \
	mv $(NEW)/native-baked.txt results/extra/native-baked.txt
	@set -e -o pipefail; \
	VARIANTS= JAVA="$(JAVA)" tools/xctrace-counts.sh l1d $(JAR) | tee $(NEW)/l1d-misses.txt; \
	mv $(NEW)/l1d-misses.txt results/extra/l1d-misses.txt; \
	VARIANTS= JAVA="$(JAVA)" tools/xctrace-counts.sh branches $(JAR) | tee $(NEW)/branch-misses.txt; \
	mv $(NEW)/branch-misses.txt results/extra/branch-misses.txt

measure-vectorized: $(JAR) results/machine.txt ## Шаг 1 с векторизацией вопреки оценке C2, время в results/extra/
	@mkdir -p $(NEW) results/extra
	@set -e; "$(JAVA)" -jar $(JAR) -foe true 'StrideBench.stride1$$' \
		-jvmArgsPrepend "-XX:+UnlockDiagnosticVMOptions $(VECTORIZE)" -rf json -rff $(NEW)/StrideVectorized.json; \
	sed -E 's#("jvm" : )"[^"]*"#\1"java"#' $(NEW)/StrideVectorized.json > $(NEW)/StrideVectorized.json.tmp; \
	mv $(NEW)/StrideVectorized.json.tmp results/extra/StrideVectorized.json

measure-vector-sums: $(JAR) results/machine.txt ## Обычные и векторные суммы long[], время в results/extra/
	@mkdir -p $(NEW) results/extra
	@set -e; "$(JAVA)" -jar $(JAR) -foe true VectorSumBench -rf json -rff $(NEW)/VectorSums.json; \
	sed -E 's#("jvm" : )"[^"]*"#\1"java"#' $(NEW)/VectorSums.json > $(NEW)/VectorSums.json.tmp; \
	mv $(NEW)/VectorSums.json.tmp results/extra/VectorSums.json

measure-weights: $(JAR) results/machine.txt ## Время обхода с шестью весами: поле объекта или поле static final
	@mkdir -p $(NEW) results/extra
	@set -e; "$(JAVA)" -jar $(JAR) -foe true 'TogglesBench.(beanField|staticFinal)' -p weight=3,5,7,9,11,13 \
		-p size=10000000 -rf json -rff $(NEW)/ToggleWeights.json; \
	sed -E 's#("jvm" : )"[^"]*"#\1"java"#' $(NEW)/ToggleWeights.json > $(NEW)/ToggleWeights.json.tmp; \
	mv $(NEW)/ToggleWeights.json.tmp results/extra/ToggleWeights.json

measure-weight-counters: $(JAR) results/machine.txt ## Счётчики при обходе с весом в results/extra/, нужны Xcode и jq
	@mkdir -p $(NEW) results/extra
	@set -e -o pipefail; \
	VARIANTS= JAVA="$(JAVA)" tools/xctrace-counts.sh weights $(JAR) | tee $(NEW)/weight-counters.txt; \
	mv $(NEW)/weight-counters.txt results/extra/weight-counters.txt

measure-extra: measure-vectorized measure-vector-sums measure-weights measure-weight-counters

charts: ## Перерисовать графики в slides/charts/ по результатам из results/
	node charts/build.mjs

# --- Live show ---

toggle: $(JAR) ## Вес 0 в поле и в static final, массив на 10 млн
	@$(SHOW) 'TogglesBench.(beanField|staticFinal)' -p weight=0 -p size=10000000 $(BRIEF)

trust: $(JAR) ## Компилятор: что C2 считает константой
	@$(SHOW) TrustBench $(BRIEF)

flags: $(JAR) ## Компилятор: выключенный флаг в четырёх местах и числовой вес в поле
	@$(SHOW) FlagsBench -p size=1000000 $(BRIEF)

demo: $(JAR) ## Компилятор: вес переключается на лету каждые 3 секунды
	@rm -f jit.log
	$(DEMO)

# The command starts before the demo, so the lines that an earlier demo left in jit.log are skipped
demo-jit: ## Для второго окна терминала: что JIT делает с scoreDynamic во время демо
	tail -n 0 -F jit.log | grep --line-buffered scoreDynamic

demo-trace: $(JAR) ## Компилятор: демо с журналами HotSpot в build/trace и итог по медленному окну, секунды
	@mkdir -p $(TRACE)
	@"$(JAVA)" -XX:+UnlockDiagnosticVMOptions -XX:+LogCompilation -XX:LogFile=$(TRACE)/compilation.log \
		-XX:+PrintTieredEvents -XX:+DisplayVMOutputToStderr \
		-Xlog:inlinecache=trace:file=$(TRACE)/inlinecache.log:uptime \
		-Xlog:nmethod+barrier=trace:file=$(TRACE)/osr.log:uptime \
		-cp $(JAR) meetup.jit.ToggleLiveDemo 100000 12 > $(TRACE)/demo.txt 2> $(TRACE)/tiered.log \
		|| { tail -n 20 $(TRACE)/tiered.log >&2; echo "Демо завершилось с ошибкой: выше конец $(TRACE)/tiered.log," \
			"вывод демо в $(TRACE)/demo.txt" >&2; exit 1; }
	@for log in inlinecache tiered; do \
		test -s $(TRACE)/$$log.log || { echo "Журнала $(TRACE)/$$log.log нет или он пуст" >&2; exit 1; }; \
	done
# The demo starts with the weight 3 and switches it at 3, 6 and 9 s: to 0, to 3 and to 0. After a pause it makes one
# switch for all the missed ones, so another list of switches means that a switch came late.
	@switches=$$(sed -n 's/^>>> feature.weight -> //p' $(TRACE)/demo.txt | paste -s -d ' ' -); \
	test "$$switches" = '0 3 0' \
		|| { echo "Переключения веса в $(TRACE)/demo.txt: $${switches:-нет}, а нужны 0, 3 и 0." \
		"Если демо приостанавливалось, повторите make demo-trace" >&2; exit 1; }
# The window that ends at 9.5 s starts at the report right before the switch to the weight 0, and that report
# must be the one of 9.0 s. A late report would leave a shorter window.
	@grep -B1 -F '>>> feature.weight -> 0' $(TRACE)/demo.txt | grep -qE 't= +9[.,]0 ' \
		|| { echo "В $(TRACE)/demo.txt перед переключением веса на 0 нет отчёта на отметке 9,0 с:" \
		"окно до 9,5 с началось позже и короче 0,5 с. Повторите make demo-trace" >&2; exit 1; }
# The summary starts with the reports that end the slow window and the next one
	@for mark in 9,5 10,0; do \
		grep -qE "t= +$${mark%,*}[.,]$${mark#*,} " $(TRACE)/demo.txt || { echo "В $(TRACE)/demo.txt нет отчёта" \
			"на отметке $$mark с: отчёт вышел позже. Повторите make demo-trace" >&2; exit 1; }; \
	done
	@set -e -o pipefail; { grep -E 't= +9[.,]5 ' $(TRACE)/demo.txt; grep -E 't= +10[.,]0 ' $(TRACE)/demo.txt; \
		tools/demo-trace-summary.sh $(TRACE); } | tee $(TRACE)/summary.txt

branch: $(JAR) ## long[] на 1 млн, случайный и отсортированный, с cmov и с if
	@$(SHOW) BranchBench -tu ms $(BRIEF)

locality: $(JAR) ## Обход ArrayList<Long> на 10 млн до сортировки и после
	@$(SHOW) 'LocalityBench.sum$$' -p size=10000000 -p order=ALLOCATION,SORTED -tu ms $(BRIEF)

locality-branch: $(JAR) ## Тот же список с условием и запретом cmov
	@$(SHOW) LocalityBench.sumIfLargeBranchy -p size=10000000 -p order=ALLOCATION,SORTED -tu ms $(BRIEF)

gc-serial: $(JAR) ## Память: отсортированный список до молодой сборки и после неё: Serial GC, молодое поколение 2 ГБ
	@$(SHOW) 'LocalityBench.sum$$' -p size=10000000 -p order=SORTED,SORTED_THEN_YOUNG_GC -tu ms $(BRIEF)

# The command line replaces the Serial GC and the 2 GB young generation that LocalityBench sets with annotations
gc-g1: $(JAR) ## Обход списка в порядке добавления, после сортировки и после молодой сборки: G1, куча 3 ГБ
	@$(SHOW) 'LocalityBench.sum$$' -p size=10000000 -p order=ALLOCATION,SORTED,SORTED_THEN_YOUNG_GC \
		-jvmArgsAppend "-XX:+UseG1GC -Xms3g -Xmx3g" -tu ms $(BRIEF)

stride-4000: $(JAR) ## Шаг 1 и шаг 8 на массиве из 4000 чисел
	@$(SHOW) 'StrideBench.stride(1|8)$$' -p size=4000 $(BRIEF)

stride-100m: $(JAR) ## Шаги 1, 8 и 16 на массиве из 100 млн чисел
	@$(SHOW) 'StrideBench.stride(1|8|16)$$' -p size=100000000 -tu ms $(BRIEF)

probe: $(JAR) ## Память: время обхода 100 млн чисел при разных шагах и с дополнительными чтениями, секунды
	@$(PROBE)

probe-cache: $(JAR) ## Память: время чтения по размеру массива, быстрый режим шага 128 байт, суммы и цепочки чтений
	@$(PROBE_CACHE)

probe-overlap: $(JAR) ## Процессор: проходы по 4000 числам с независимыми суммами и с одной общей суммой, секунды
	@$(PROBE_OVERLAP)

probe-gc: $(JAR) ## Память: какие объекты списка переносит молодая сборка у G1 и Serial, около минуты
	@set -e -o pipefail; \
	for flags in "-XX:+UseG1GC -Xms3g -Xmx3g" "-XX:+UseG1GC -Xms3g -Xmx3g -Xmn2g" \
			"-XX:+UseSerialGC -Xms3g -Xmx3g -Xmn2g -XX:SurvivorRatio=2 -XX:+AlwaysPreTouch" \
			"-XX:+UseSerialGC -Xms3g -Xmx3g -Xmn256m"; do \
		"$(JAVA)" $$flags -Xlog:gc+heap+coops=debug -cp $(JAR) meetup.memory.GcLayout | grep -v "^# WARNING"; \
	done | tee build/gc-layout.txt

probe-misses: $(JAR) ## Память: промахи L1D при чтении в двух режимах шага 128 байт, нужны Xcode и jq, минуты
	@JAVA="$(JAVA)" tools/xctrace-counts.sh l1d $(JAR)

probe-branches: $(JAR) ## Процессор: ошибки предсказателя с запретом cmov и по умолчанию, нужны Xcode и jq, минуты
	@JAVA="$(JAVA)" tools/xctrace-counts.sh branches $(JAR)

probe-weights: $(JAR) ## Процессор: такты, инструкции и ещё четыре события при обходе с весом, нужны Xcode и jq, минуты
	@JAVA="$(JAVA)" tools/xctrace-counts.sh weights $(JAR)

# make record-asm moves these files and leaves the raw output in build/asm/
ASM_FILES := asm-*.s asm-guard-log.txt asm-sums-log.txt

asm: $(JAR) ## Все части: машинный код циклов и ловушка JIT в build/asm/asm-*, нужна hsdis
	@test "$$(uname -m)" = arm64 || \
		{ echo "Листинги записаны для ARM64, на $$(uname -m) они были бы другими" >&2; exit 1; }
	@mkdir -p build/asm
	$(call static_listing,0)
	$(call static_listing,1)
	$(call static_listing,2)
	$(call static_listing,3)
	$(call static_listing,5)
	$(call static_listing,7)
	$(call static_listing,9)
	$(call static_listing,11)
	$(call static_listing,13)
	$(call listing,-Dfeature.weight=0,$(SCORING),meetup.jit.AsmScoring,Scoring::score,score)
	$(call listing,-Xbatch,meetup.jit.AsmGuard::score,meetup.jit.AsmGuard,AsmGuard::score,guard,FIRST=1)
	$(call listing,-Dfeature.weight=0 $(NOINLINE),$(TRUST),meetup.jit.AsmTrust,TrustBench::staticFinalDouble,trust-double)
	@set -e -o pipefail; \
	"$(JAVA)" -Xbatch -XX:+PrintCompilation -cp $(JAR) meetup.jit.AsmGuard > build/asm/guard-run.txt; \
	grep -E 'AsmGuard::score|^warm|^call with' build/asm/guard-run.txt > build/asm/asm-guard-log.txt; \
	grep -q 'made not entrant: uncommon trap' build/asm/asm-guard-log.txt \
		|| { echo "В build/asm/asm-guard-log.txt нет строки made not entrant: uncommon trap" >&2; exit 1; }
	$(call listing,,$(SUM),meetup.memory.AsmBranch,BranchBench::sumIfLarge,sum-cmov)
	$(call listing,,$(SUM),meetup.memory.AsmBranch sumIfLarge sorted,BranchBench::sumIfLarge,sum-cmov-sorted)
	$(call listing,-XX:ConditionalMoveLimit=0,$(SUM),meetup.memory.AsmBranch,BranchBench::sumIfLarge,sum-if)
	$(call listing,,$(SUM)Mixed,meetup.memory.AsmBranch sumIfLargeMixed,BranchBench::sumIfLargeMixed,sum-mixed)
	$(call listing,,$(STRIDE),meetup.cpu.AsmStride,StrideBench::stride1,stride1)
	$(call listing,$(VECTORIZE),$(STRIDE),meetup.cpu.AsmStride,StrideBench::stride1,stride1-vectorized)
	$(call listing,,meetup.cpu.StrideBench::stride8,meetup.cpu.AsmStride 8,StrideBench::stride8,stride8)
	$(call listing,$(PROBE_OVERLAP_JVM),$(PASS_8),meetup.cpu.OverlapProbe,OverlapProbe::sum8,overlap-sum8)
	$(call sum_listing,oneVectorSum,vector-sum)
	$(call sum_listing,twoVectorSums,vector-sum-two)
	$(call sum_listing,fourVectorSums,vector-sum-four)
	$(call sum_listing,oneSum,plain-sum-one)
	$(call sum_listing,twoSums,plain-sum-two)
	$(call listing,$(FLAG_NOINLINE),$(FLAG),meetup.jit.AsmFlags,FlagsBench::plainField,flags-plain)
	$(ASM) $(PROBE_CACHE_JVM) "-XX:CompileCommand=PrintAssembly,$(SUM_LOOPS)" -cp $(JAR) meetup.cpu.CacheProbe sums \
		> build/asm/sums.txt
	@set -e -o pipefail; \
	for loop in sum1:one sumPair:pair sum2:two sum4:four sumXorOutside:xor-outside sumXorInside:xor-inside; do \
		ONLY=1 tools/hsdis-listing.sh "CacheProbe::$${loop%%:*}" < build/asm/sums.txt > build/asm/asm-sum-$${loop#*:}.s; \
	done; \
	grep -E '^(sums of all longs|  .* ms +[0-9.,]+ ns per read$$)' build/asm/sums.txt > build/asm/asm-sums-log.txt; \
	rows=$$(grep -c 'ns per read' build/asm/asm-sums-log.txt || true); \
	test "$$rows" -eq 15 || { echo "В build/asm/asm-sums-log.txt строк с замерами: $$rows. Нужно 15" >&2; exit 1; }
	@echo "Листинги и журналы лежат в build/asm/: $(ASM_FILES)"

# If <name> fails, make skips the recipe for record-<name> and leaves the existing records intact
record-asm: asm ## Записать листинги и журналы make asm в results/extra/
	@mkdir -p results/extra
	mv $(ASM_FILES:%=build/asm/%) results/extra/
	@echo "Файлы перенесены в results/extra/"

# The control runs of node/shapes.js give V8 this flag: a load site then keeps up to five shapes instead of four
SHAPE_LIMIT := --max-valid-polymorphic-map-count=5

# make howto checks that each file exists and is nonempty before make record-howto moves it
HOWTO_RECORDS := java-gc jol node-gc node-trace-opt node-deopt node-same-map node-dictionary node-ic node-young

# In the recipe matching() wraps grep and also succeeds when no line matches,
# so the recipe can report which output file is missing or empty.
# For every shape of a run V8 logs one LoadIC event of the load site, and the recipe checks the number of these lines.
howto: $(JAR) ## Память и компилятор: примеры вывода JVM, JOL и Node.js в build/howto/howto-*
	@mkdir -p build/howto
	@set -e -o pipefail; \
	matching() { grep "$$@" || [ $$? -eq 1 ]; }; \
	"$(JAVA)" -Xms64m -Xmx64m -XX:+UseSerialGC -Xlog:gc -cp $(JAR) meetup.memory.GcLogDemo > build/howto/java-gc.txt; \
	"$(JAVA)" -cp $(JAR) meetup.memory.JolLong > build/howto/jol.txt 2> build/howto/jol-errors.txt \
		|| { cat build/howto/jol-errors.txt >&2; exit 1; }; \
	node --trace-gc node/howto-gc.js > build/howto/node-gc.txt; \
	node --trace-opt --trace-deopt node/shapes.js 4 > build/howto/node-trace-opt.txt; \
	node --no-use-osr --trace-opt --trace-deopt node/howto-deopt.js > build/howto/node-deopt.txt; \
	node --allow-natives-syntax node/howto-same-map.js > build/howto/howto-node-same-map.txt; \
	node --allow-natives-syntax node/howto-dictionary.js > build/howto/howto-node-dictionary.txt; \
	node node/howto-young.js > build/howto/howto-node-young.txt; \
	node --version | sed 's/^/Node /' > build/howto/howto-node-ic.txt; \
	shapes=0; \
	for run in 4: 8: 5:$(SHAPE_LIMIT) 6:$(SHAPE_LIMIT); do \
		kinds=$${run%%:*}; flag=$${run#*:}; log=build/howto/ic-$$kinds$${flag:+-raised}.log; \
		node $$flag --log-ic --no-logfile-per-isolate --logfile=$$log node/shapes.js $$kinds > /dev/null; \
		echo "форм объектов: $$kinds$${flag:+, $$flag}" >> build/howto/howto-node-ic.txt; \
		awk -v script="$$(pwd -P)/node/shapes.js" -f tools/v8-load-ic.awk $$log >> build/howto/howto-node-ic.txt; \
		shapes=$$((shapes + kinds)); \
	done; \
	sites=$$(grep -c '^  arr\[i\]\.x: ' build/howto/howto-node-ic.txt || true); \
	test "$$sites" -eq "$$shapes" || { echo "В build/howto/howto-node-ic.txt строк arr[i].x: $$sites." \
		"Нужно $$shapes" >&2; exit 1; }; \
	matching '^\[.*\]\[info\]\[gc\]' build/howto/java-gc.txt | sed -n 1,8p > build/howto/howto-java-gc.txt; \
	matching -v WARNING build/howto/jol.txt > build/howto/howto-jol.txt; \
	matching Scavenge build/howto/node-gc.txt | sed -n 1,3p | sed -E 's/, pooled.*//' > build/howto/howto-node-gc.txt; \
	matching sumX build/howto/node-trace-opt.txt | sed -n 1,3p \
		| sed -E 's/ \(sfi = 0x[0-9a-f]+\)//; s/ 0x[0-9a-f]+//g' > build/howto/howto-node-trace-opt.txt; \
	matching -E '(completed optimizing|bailout) .*<JSFunction (score|getX) |^Node |^warm |^call with ' \
		build/howto/node-deopt.txt \
		| sed -E 's/ \(sfi = 0x[0-9a-f]+\)//; s/ 0x[0-9a-f]+//g; s/ - took [^]]*//; s/, opt id [0-9]+//' \
		| sed -E 's/, deopt exit .*/]/' > build/howto/howto-node-deopt.txt; \
	thrown=$$(grep -c deoptimizing build/howto/howto-node-deopt.txt || true); \
	test "$$thrown" = 2 || { echo "В журнале build/howto/node-deopt.txt строк deoptimizing для score и getX:" \
		"$$thrown. Нужно две" >&2; exit 1; }; \
	for file in $(HOWTO_RECORDS); do \
		test -s build/howto/howto-$$file.txt \
			|| { echo "Файла build/howto/howto-$$file.txt нет или он пуст" >&2; exit 1; }; \
	done
	@echo "Примеры вывода лежат в build/howto/: $(HOWTO_RECORDS:%=howto-%.txt)"

record-howto: howto ## Записать примеры make howto в results/extra/
	@mkdir -p results/extra
	mv $(HOWTO_RECORDS:%=build/howto/howto-%.txt) results/extra/
	@echo "Файлы перенесены в results/extra/"

steady: $(JAR) ## Компилятор: замер на HotSpot без JMH, вес в static final и в параметре
	$(STEADY)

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

node-constant: ## Компилятор, Node: цикл остаётся даже с нулём прямо в коде
	MASK=0 node node/constant.js

# make record-node-asm moves these files and leaves the raw output in build/v8/
NODE_ASM_FILES := asm-v8-literal-zero.s asm-v8-empty-loop.s asm-v8-from-param.s asm-v8-from-const.s \
	asm-v8-zero-and-store.s asm-v8-shapes-1.s asm-v8-shapes-4.s asm-v8-shapes-5.s v8-frame-states.txt \
	v8-trace-opt.txt v8-node-version.txt

# V8 prints the machine code of a function with --print-opt-code.
# The listings are made with OSR switched off, and the tool requires exactly one version of TurboFan for a function.
# The log of the optimizations is made by a separate run with OSR.
# The log has no addresses and no times, and the order of its lines depends on the concurrent compilation.
# The listings are for ARM64: the tool counts 4 bytes for an instruction.
# Node writes TurboFan traces for literalZero and zeroAndStore to build/v8.
# The script tools/v8-frame-states.mjs summarizes the frame states of DeoptimizeIf nodes.
# Each run of node/shapes.js prints the machine code for passes with one, four or five object shapes.
node-asm: ## Компилятор, Node: машинный код циклов V8, журнал оптимизаций и состояния кадра в build/v8/
	@test "$$(node -p process.arch)" = arm64 || \
		{ echo "Листинги записаны для ARM64, Node здесь $$(node -p process.arch)" >&2; exit 1; }
	@mkdir -p build/v8
	@set -e -o pipefail; \
	node --version > build/v8/v8-node-version.txt; \
	for loop in literalZero:literal-zero emptyLoop:empty-loop fromParam:from-param fromConst:from-const \
			zeroAndStore:zero-and-store; do \
		MASK=0 node --no-use-osr --print-opt-code --print-opt-code-filter=$${loop%%:*} node/constant.js \
			> build/v8/$${loop#*:}.txt; \
		tools/v8-listing.sh $${loop%%:*} < build/v8/$${loop#*:}.txt > build/v8/asm-v8-$${loop#*:}.s; \
	done; \
	for kinds in 1 4 5; do \
		node --no-use-osr --print-opt-code --print-opt-code-filter=passes node/shapes.js $$kinds \
			> build/v8/shapes-$$kinds.txt; \
		tools/v8-listing.sh passes < build/v8/shapes-$$kinds.txt > build/v8/asm-v8-shapes-$$kinds.s; \
	done; \
	MASK=0 node --trace-opt --trace-deopt node/constant.js \
		| grep -E 'literalZero|emptyLoop|fromParam|zeroAndStore' \
		| sed -E 's/0x[0-9a-f]+/ADDR/g; s/ - took [^]]*//' > build/v8/v8-trace-opt.txt; \
	rm -f build/v8/turbo-*.json; \
	for loop in literalZero zeroAndStore; do \
		MASK=0 node --no-use-osr --trace-turbo --trace-turbo-filter=$$loop --trace-turbo-path=build/v8 \
			--trace-turbo-cfg-file=build/v8/turbo.cfg --print-bytecode --print-bytecode-filter=$$loop \
			node/constant.js > build/v8/bytecode-$$loop.txt; \
		tools/v8-frame-states.mjs build/v8/turbo-$$loop-*.json build/v8/bytecode-$$loop.txt; \
	done > build/v8/v8-frame-states.txt
	@echo "Файлы make node-asm лежат в build/v8/: $(NODE_ASM_FILES)"

record-node-asm: node-asm ## Записать в results/extra/ листинги, журнал, состояния кадра и версию Node.js
	@mkdir -p results/extra
	mv $(NODE_ASM_FILES:%=build/v8/%) results/extra/
	@echo "Файлы перенесены в results/extra/"

# The seed that node/branch.js gives to its child processes
BRANCH_SEED := --random-seed=42

# make record-node-branch-asm moves these files and leaves the raw output in build/v8/
NODE_BRANCH_ASM_FILES := asm-v8-with-branch.s asm-v8-without-branch.s v8-branch-log.txt

# The listings, the log of the optimizations and the times come from one version of Node, and the log names it.
# For the log the recipe runs node/branch.js once for every order of the data, so every order gets its own process.
# The recipe starts every process of node/branch.js directly, so it gives each of them the seed.
node-branch-asm: ## Процессор, Node: машинный код циклов с if и с маской, журнал V8 и время прохода в build/v8/
	@test "$$(node -p process.arch)" = arm64 || \
		{ echo "Листинги записаны для ARM64, Node здесь $$(node -p process.arch)" >&2; exit 1; }
	@mkdir -p build/v8
	@set -e -o pipefail; \
	for loop in withBranch:with-branch withoutBranch:without-branch; do \
		node $(BRANCH_SEED) --no-use-osr --print-opt-code --print-opt-code-filter=$${loop%%:*} \
			node/branch.js случайный > build/v8/$${loop#*:}.txt; \
		tools/v8-listing.sh $${loop%%:*} < build/v8/$${loop#*:}.txt > build/v8/asm-v8-$${loop#*:}.s; \
	done; \
	node --version | sed 's/^/Node /' > build/v8/v8-branch-log.txt; \
	for order in случайный отсортированный; do \
		node $(BRANCH_SEED) --trace-opt --trace-deopt node/branch.js $$order \
			| grep -E 'withBranch|withoutBranch| мс +медиана ' | sed -E 's/0x[0-9a-f]+/ADDR/g; s/ - took [^]]*//' \
			>> build/v8/v8-branch-log.txt; \
	done
	@echo "Файлы make node-branch-asm лежат в build/v8/: $(NODE_BRANCH_ASM_FILES)"

record-node-branch-asm: node-branch-asm ## Записать листинги и журнал make node-branch-asm в results/extra/
	@mkdir -p results/extra
	mv $(NODE_BRANCH_ASM_FILES:%=build/v8/%) results/extra/
	@echo "Файлы перенесены в results/extra/"

node-shapes: ## Компилятор, Node: обход при 1, 4, 5 и 8 формах объектов, а с порогом V8 в 5 форм — при 5 и 6
	node node/shapes.js

node-shapes-real: ## Компилятор, Node: обход массивов, где b есть у всех, не задано у половины или удалено у половины
	node node/shapes-real.js

# The chart generator compares this version of Node.js with the one from make measure
node-toplevel: ## Компилятор, Node: сравнить время обхода на верхнем уровне скрипта и в функции
	@mkdir -p build/v8
	@set -e -o pipefail; { node --version | sed 's/^/Node /'; node node/toplevel.js; } | tee build/v8/v8-toplevel.txt
	@echo "Вывод лежит в build/v8/: v8-toplevel.txt"

record-node-toplevel: node-toplevel ## Записать вывод make node-toplevel в results/extra/v8-toplevel.txt
	@mkdir -p results/extra
	mv build/v8/v8-toplevel.txt results/extra/
	@echo "Файлы перенесены в results/extra/"

# The filter hides the lines about getX because a later slide shows them from a record
node-deopt: ## Компилятор, Node: V8 выбрасывает код score на вызове с 42
	@set -o pipefail; node --no-use-osr --trace-opt --trace-deopt node/howto-deopt.js \
		| grep -E '(completed optimizing|bailout).*<JSFunction score |^call with 42:'

node-branch: ## Процессор, Node: сортировка ускоряет цикл с условием
	node node/branch.js

node-locality: ## Память, Node: сортировка объектов и молодая сборка мусора, нужно около 2 ГБ памяти
	node node/locality.js

node-stride: ## Память, Node: каждый N-й элемент, нужен 1 ГБ памяти
	node node/stride.js

# --- Cleanup ---

clean: ## Удалить всё собранное, results/ остаётся
	./gradlew -q clean
	rm -f jit.log slides/slides.pdf
