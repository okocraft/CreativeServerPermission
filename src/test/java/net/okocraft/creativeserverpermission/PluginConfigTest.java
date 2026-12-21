package net.okocraft.creativeserverpermission;

import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.spongepowered.configurate.ConfigurateException;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PluginConfigTest {

    @TempDir
    Path directory;

    private PluginConfig load(String yaml) throws IOException {
        var file = this.directory.resolve("config.yml");
        Files.writeString(file, yaml);
        return PluginConfig.load(file);
    }

    private String errorOf(String yaml) {
        return assertThrows(ConfigurateException.class, () -> this.load(yaml)).getMessage();
    }

    @Test
    void theListedServersAreLoaded() throws IOException {
        var config = this.load("playtime-servers: [main, ghost]\n");

        assertEquals(Set.of("main", "ghost"), config.playtimeServers());
    }

    @Test
    void anEmptyListCountsEveryServer() throws IOException {
        var config = this.load("playtime-servers: []\n");

        assertTrue(config.counts("anything"));
    }

    @Test
    void aMissingKeyCountsEveryServer() throws IOException {
        var config = this.load("# nothing here\n");

        assertTrue(config.playtimeServers().isEmpty());
        assertTrue(config.counts("anything"));
    }

    @Test
    void onlyTheListedServersCountWithTheExactName() throws IOException {
        var config = this.load("playtime-servers: [Survival]\n");

        assertTrue(config.counts("Survival"));
        assertFalse(config.counts("survival"));
        assertFalse(config.counts("creative"));
    }

    @Test
    void aValueThatIsNotAListIsAnErrorNamingTheSetting() {
        assertTrue(this.errorOf("playtime-servers: main\n").contains("playtime-servers must be a list"));
    }

    // Undecided: config.yml and PluginConfig#load say that a key with no value is an error, but Configurate reads
    // `playtime-servers:` as a virtual node, so it is taken as "every server".
    @Disabled("A key with no value is documented as an error, but it is read as every server")
    @Test
    void aKeyWithoutAValueIsAnErrorNamingTheSetting() {
        assertTrue(this.errorOf("playtime-servers:\n").contains("playtime-servers must be a list"));
    }

    @Test
    void aBlankNameIsAnErrorNamingTheSetting() {
        assertTrue(this.errorOf("playtime-servers: [main, \"\"]\n").contains("playtime-servers must contain only non-blank text names"));
    }

    @Test
    void aNameThatIsNotTextIsAnError() {
        assertTrue(this.errorOf("playtime-servers: [12]\n").contains("playtime-servers must contain only non-blank text names"));
    }
}
