package net.okocraft.creativeserverpermission;

import org.jetbrains.annotations.NotNull;
import org.spongepowered.configurate.ConfigurateException;
import org.spongepowered.configurate.yaml.YamlConfigurationLoader;

import java.nio.file.Path;
import java.util.LinkedHashSet;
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
     * @throws ConfigurateException if the file cannot be read or {@value #PLAYTIME_SERVERS} is not a list of non-blank text names
     */
    static @NotNull PluginConfig load(@NotNull Path file) throws ConfigurateException {
        var root = YamlConfigurationLoader.builder().path(file).build().load();
        var node = root.node(PLAYTIME_SERVERS);
        var servers = new LinkedHashSet<String>();
        if (node.virtual()) {
            return new PluginConfig(servers);
        }
        // A missing key means "every server"; a key with no list (e.g. `playtime-servers:` alone) is an error,
        // so that deleting the entries by mistake does not silently widen the promotion rule.
        if (!node.isList()) {
            throw new ConfigurateException(node, PLAYTIME_SERVERS + " must be a list of server names");
        }
        for (var child : node.childrenList()) {
            if (!(child.raw() instanceof String name) || name.isBlank()) {
                throw new ConfigurateException(child,
                        PLAYTIME_SERVERS + " must contain only non-blank text names (quote names such as yes or 12)");
            }
            servers.add(name);
        }
        return new PluginConfig(servers);
    }

    boolean counts(@NotNull String serverName) {
        return playtimeServers.isEmpty() || playtimeServers.contains(serverName);
    }
}
