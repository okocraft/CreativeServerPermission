package net.okocraft.creativeserverpermission;

import org.jetbrains.annotations.NotNull;
import org.spongepowered.configurate.ConfigurateException;
import org.spongepowered.configurate.yaml.YamlConfigurationLoader;

import java.nio.file.Path;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * The validated configuration; immutable, so it can be read from any thread.
 *
 * @param playtimeServers names of the Plan servers whose playtime counts; empty means every server but this one
 */
record PluginConfig(@NotNull Set<String> playtimeServers) {

    static final String PLAYTIME_SERVERS = "playtime-servers";

    PluginConfig {
        playtimeServers = Set.copyOf(playtimeServers);
    }

    /**
     * Reads and validates the file.
     *
     * @throws ConfigurateException if the file cannot be read or {@value #PLAYTIME_SERVERS} is not a list of non-blank names
     */
    static @NotNull PluginConfig load(@NotNull Path file) throws ConfigurateException {
        var root = YamlConfigurationLoader.builder().path(file).build().load();
        var names = root.node(PLAYTIME_SERVERS).getList(String.class, List.of());
        var servers = new LinkedHashSet<String>();
        for (String name : names) {
            if (name == null || name.isBlank()) {
                throw new ConfigurateException(root.node(PLAYTIME_SERVERS),
                        PLAYTIME_SERVERS + " must be a list of non-blank server names");
            }
            servers.add(name);
        }
        return new PluginConfig(servers);
    }

    boolean counts(@NotNull String serverName) {
        return playtimeServers.isEmpty() || playtimeServers.contains(serverName);
    }
}
