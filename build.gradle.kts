plugins {
    java
}

repositories {
    mavenCentral()
}

val jmhVersion = "1.37"

// JOL prints the layout of an object in memory for a slide of act 2
val jolVersion = "0.17"

dependencies {
    implementation("org.openjdk.jmh:jmh-core:$jmhVersion")
    // The JMH annotation processor generates the benchmark code and the list that org.openjdk.jmh.Main reads
    annotationProcessor("org.openjdk.jmh:jmh-generator-annprocess:$jmhVersion")
    implementation("org.openjdk.jol:jol-core:$jolVersion")
}

tasks.withType<JavaCompile>().configureEach {
    options.release = 21
    options.encoding = "UTF-8"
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
