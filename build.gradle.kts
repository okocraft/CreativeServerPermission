plugins {
    alias(libs.plugins.paperPlugin)
}

group = "net.okocraft"
version = "1.0.0"

repositories {
    mavenCentral()
    maven("https://jitpack.io")
}

paperPlugin {
    paper(libs.paper.api)
    paperDescriptor()
    jarName = "CreativeServerPermission-${project.version}"
}

dependencies {
    implementation(libs.mcmsgdef)

    // Provided by Paper 26.3; loaded by CreativeServerPermissionLoader where the server does not provide it.
    compileOnly(libs.configurate.yaml)
    compileOnly("com.github.plan-player-analytics:Plan:5.9.3945")
    compileOnly("net.luckperms:api:5.5")

    testImplementation(libs.junit.jupiter)
    testImplementation(libs.configurate.yaml)
}

tests {
    junit(libs.junit.bom)
}

tasks.shadowJar {
    minimize()
}

tasks.processResources {
    // The loader downloads the same Configurate version that the plugin is compiled against.
    val configurateVersion = libs.versions.configurate.get()
    inputs.property("configurateVersion", configurateVersion)
    filesMatching("configurate-yaml-version.txt") {
        expand("version" to configurateVersion)
    }
}
