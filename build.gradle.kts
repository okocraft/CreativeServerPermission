plugins {
    alias(libs.plugins.paperPlugin)
}

group = "net.okocraft"
version = "1.0.0"

repositories {
    mavenCentral()
    maven("https://repo.papermc.io/repository/maven-public/") {
        content {
            includeGroup("org.geysermc.configurate")
        }
    }
    maven("https://jitpack.io")
}

paperPlugin {
    paper(libs.paper.api)
    jarName = "CreativeServerPermission-${project.version}"
}

dependencies {
    implementation(libs.mcmsgdef)

    // Paper provides Configurate at runtime.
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
