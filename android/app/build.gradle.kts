plugins { id("com.android.application"); id("org.jetbrains.kotlin.android"); id("org.jetbrains.kotlin.plugin.compose") }
android {
    namespace = "eg.kaffini.lab"
    compileSdk = 36
    buildToolsVersion = "35.0.0"
    defaultConfig { applicationId = "eg.kaffini.lab"; minSdk = 23; targetSdk = 35; versionCode = 1; versionName = "0.1-lab" }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    buildFeatures { compose = true }
    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/demoAssets"))
}
kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }
val generateDemoAssets by tasks.registering(Exec::class) {
    val base = rootProject.projectDir.parentFile
    val out = layout.buildDirectory.dir("generated/demoAssets")
    workingDir(base)
    commandLine("node", rootProject.file("test/generate-demo.mjs").absolutePath, base.absolutePath, out.get().asFile.absolutePath)
    inputs.files(base.resolve("src/engine.mjs"), base.resolve("src/fixtures.mjs"), base.resolve("data/recipes.json"), rootProject.file("test/generate-demo.mjs"))
    inputs.files(fileTree(base.resolve("web/photos")),fileTree(base.resolve("docs/brand")){ include("studio-appliance-sheet.png") })
    outputs.dir(out)
}
tasks.named("preBuild") { dependsOn(generateDemoAssets) }
val plannerGoldens=layout.buildDirectory.file("generated/plannerParity/current.json")
val generatePlannerParity by tasks.registering(Exec::class) {
    val base=rootProject.projectDir.parentFile
    workingDir(base)
    doFirst { plannerGoldens.get().asFile.parentFile.mkdirs() }
    commandLine("node",rootProject.file("test/generate-planner-parity.mjs").absolutePath,plannerGoldens.get().asFile.absolutePath)
    inputs.files(base.resolve("src/engine.mjs"),base.resolve("src/fixtures.mjs"),rootProject.file("test/generate-planner-parity.mjs"))
    outputs.file(plannerGoldens)
}
tasks.withType<org.gradle.api.tasks.testing.Test>().configureEach {
    dependsOn(generatePlannerParity)
    systemProperty("kaffini.parity",plannerGoldens.get().asFile.absolutePath)
}
dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.12.01"))
    implementation("androidx.activity:activity-compose:1.10.0")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.ui:ui")
    implementation("com.google.code.gson:gson:2.11.0")
    testImplementation("junit:junit:4.13.2")
}
