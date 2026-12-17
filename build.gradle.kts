plugins {
    java
}

repositories {
    mavenCentral()
}

val jmhVersion = "1.37"

// JOL prints the size and the fields of a Long object
val jolVersion = "0.17"

dependencies {
    implementation("org.openjdk.jmh:jmh-core:$jmhVersion")
    // The JMH annotation processor generates the benchmark code and the list that org.openjdk.jmh.Main reads
    annotationProcessor("org.openjdk.jmh:jmh-generator-annprocess:$jmhVersion")
    implementation("org.openjdk.jol:jol-core:$jolVersion")
    // The annotation marks the methods that a test calls, and the jar does not need it
    compileOnly("org.jetbrains:annotations:26.0.1")
    testImplementation(platform("org.junit:junit-bom:6.0.3"))
    testImplementation("org.junit.jupiter:junit-jupiter")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.test {
    useJUnitPlatform()
    // The test of MissProbe runs a pass over its array of 256 MB
    maxHeapSize = "1g"
    // The test of VectorSumBench runs its loops, which use the Vector API
    jvmArgs("--add-modules=jdk.incubator.vector")
    // WeightProbeTest needs a nonzero weight to detect a skipped call to scoreStatic
    systemProperty("feature.weight", "5")
}

tasks.withType<JavaCompile>().configureEach {
    options.release = 25
    options.encoding = "UTF-8"
    // VectorSumBench uses the Vector API, which is an incubator module
    options.compilerArgs.add("--add-modules=jdk.incubator.vector")
}

// One self-contained jar: the benchmarks, the live demos and JMH with its dependencies.
// Benchmarks run with java -jar and not with a Gradle task, so the Gradle JVM does not run during a measurement.
tasks.jar {
    archiveFileName = "benchmarks.jar"
    manifest {
        attributes("Main-Class" to "org.openjdk.jmh.Main")
    }
    from(configurations.runtimeClasspath.map { classpath -> classpath.map { if (it.isDirectory) it else zipTree(it) } })
    // Every dependency jar has its own META-INF/MANIFEST.MF. Only the manifest defined above goes into the common jar.
    duplicatesStrategy = DuplicatesStrategy.EXCLUDE
}
