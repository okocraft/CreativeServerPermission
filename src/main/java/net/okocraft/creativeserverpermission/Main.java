package net.okocraft.creativeserverpermission;

import com.djrapitops.plan.query.QueryService;
import dev.siroshun.mcmsgdef.directory.DirectorySource;
import dev.siroshun.mcmsgdef.directory.MessageProcessors;
import dev.siroshun.mcmsgdef.file.PropertiesFile;
import net.kyori.adventure.key.Key;
import net.kyori.adventure.translation.GlobalTranslator;
import net.kyori.adventure.translation.Translator;
import net.luckperms.api.LuckPermsProvider;
import net.luckperms.api.node.Node;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.event.block.BlockPlaceEvent;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.plugin.java.JavaPlugin;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.logging.Level;

public class Main extends JavaPlugin implements Listener {

    private static final String GROUP_NODE_NAME = "group.default_creative";
    private static final long ONE_DAY_MILLIS = 24 * 60 * 60 * 1000;

    /**
     * Active time (session length minus AFK time) of a player per Plan server, proxies excluded; the servers that
     * count are chosen in Java, so that names are matched exactly whatever the database collation is.
     * {@link QueryService#query} is used because {@code CommonQueries#fetchPlaytime} cannot exclude AFK time and
     * runs one query per server.
     */
    private static final String PLAYTIME_PER_SERVER_SQL = """
            SELECT v.uuid, v.name, COALESCE(SUM(s.session_end - s.session_start - s.afk_time), 0)
            FROM plan_sessions s
            INNER JOIN plan_users u ON u.id = s.user_id
            INNER JOIN plan_servers v ON v.id = s.server_id
            WHERE u.uuid = ? AND v.is_proxy = 0
            GROUP BY v.id, v.uuid, v.name
            """;

    private static final String SERVERS_SQL = "SELECT uuid, name, is_proxy FROM plan_servers";

    private final Map<UUID, Long> messageCooldownExpire = new HashMap<>();
    private @Nullable Translator messageSource;
    // Published once in onEnable, before the listener is registered; never changed (no reload).
    private PluginConfig config = new PluginConfig(Set.of());

    @Override
    public void onEnable() {
        try {
            config = loadConfig();
        } catch (IOException e) {
            getLogger().log(Level.SEVERE, "Invalid config.yml. Disabling the plugin.", e);
            getServer().getPluginManager().disablePlugin(this);
            return;
        }
        try {
            loadMessages();
        } catch (IOException e) {
            getLogger().log(Level.SEVERE, "Failed to load messages. Disabling the plugin.", e);
            getServer().getPluginManager().disablePlugin(this);
            return;
        }
        getServer().getPluginManager().registerEvents(this, this);
        if (!config.playtimeServers().isEmpty()) {
            getServer().getAsyncScheduler().runNow(this, task -> warnAboutUnusableServerNames());
        }
    }

    private @NotNull PluginConfig loadConfig() throws IOException {
        Path file = getDataPath().resolve("config.yml");
        if (Files.notExists(file)) {
            saveResource("config.yml", false);
        }
        return PluginConfig.load(file);
    }

    // Names that never count are an operator mistake worth a warning, once at startup.
    private void warnAboutUnusableServerNames() {
        try {
            QueryService service = QueryService.getInstance();
            UUID thisServer = service.getServerUUID()
                    .orElseThrow(() -> new IllegalStateException("Plan has no server UUID"));
            Set<String> known = new HashSet<>();
            Set<String> counted = new HashSet<>();
            service.query(SERVERS_SQL, statement -> {
                try (var result = statement.executeQuery()) {
                    while (result.next()) {
                        String name = result.getString(2);
                        known.add(name);
                        if (result.getInt(3) == 0 && !thisServer.toString().equals(result.getString(1))) {
                            counted.add(name);
                        }
                    }
                }
                return null;
            });
            for (String name : config.playtimeServers()) {
                if (!known.contains(name)) {
                    getLogger().warning("config.yml: " + PluginConfig.PLAYTIME_SERVERS + ": Plan does not know a server named '"
                            + name + "' (yet); it counts once a Plan server of that name exists.");
                } else if (!counted.contains(name)) {
                    getLogger().warning("config.yml: " + PluginConfig.PLAYTIME_SERVERS + ": '" + name
                            + "' is this server or a proxy; its playtime never counts.");
                }
            }
        } catch (RuntimeException e) {
            getLogger().log(Level.WARNING, "Could not check the server names of config.yml against Plan", e);
        }
    }

    @Override
    public void onDisable() {
        if (messageSource != null) {
            GlobalTranslator.translator().removeSource(messageSource);
            messageSource = null;
        }
    }

    private void loadMessages() throws IOException {
        Translator source = DirectorySource.propertiesFiles(getDataPath().resolve("languages"))
                .defaultLocale(Locale.ENGLISH, Locale.JAPANESE)
                .primaryLocale(Locale.ENGLISH)
                .messageProcessor(MessageProcessors.appendMissingMessagesToPropertiesFile(this::loadDefaultMessages))
                .loadAsMiniMessageTranslationStore(Key.key("creativeserverpermission", "languages"));
        GlobalTranslator.translator().addSource(source);
        messageSource = source;
    }

    private @Nullable Map<String, String> loadDefaultMessages(@NotNull Locale locale) throws IOException {
        if (locale.equals(Locale.ENGLISH)) {
            return Messages.defaultMessages();
        }
        try (var input = getResource("languages/" + locale + ".properties")) {
            return input != null ? PropertiesFile.load(input) : null;
        }
    }

    // MONITOR: the hint is sent only for actions that really go through, whatever the plugin load order is.
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onBlockBreak(BlockBreakEvent event) {
        tellPlay1DayIfNoPerm(event.getPlayer());
    }

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onBlockPlace(BlockPlaceEvent event) {
        tellPlay1DayIfNoPerm(event.getPlayer());
    }

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onInteract(PlayerInteractEvent event) {
        tellPlay1DayIfNoPerm(event.getPlayer());
    }

    @EventHandler
    public void onQuit(PlayerQuitEvent event) {
        messageCooldownExpire.remove(event.getPlayer().getUniqueId());
    }

    private void tellPlay1DayIfNoPerm(Player player) {
        if (player.hasPermission(GROUP_NODE_NAME)) {
            return;
        }

        long now = System.currentTimeMillis();
        long prev = messageCooldownExpire.getOrDefault(player.getUniqueId(), 0L);
        if (prev < now) {
            messageCooldownExpire.put(player.getUniqueId(), now + 500);
            player.sendMessage(Messages.PLAY_MAIN_SERVER);
        }
    }

    @EventHandler
    public void onPlayerJoin(PlayerJoinEvent event) {
        Player player = event.getPlayer();
        if (player.hasPermission(GROUP_NODE_NAME)) {
            return;
        }

        // The Plan query is blocking I/O, so it must not run on the thread that owns the player.
        // Only the UUID crosses to the async task.
        UUID uniqueId = player.getUniqueId();
        getServer().getAsyncScheduler().runNow(this, task -> promoteIfPlayedEnough(uniqueId));
    }

    private void promoteIfPlayedEnough(UUID uniqueId) {
        try {
            if (getMainServerPlayTime(uniqueId) < ONE_DAY_MILLIS) {
                return;
            }

            Node node = Node.builder(GROUP_NODE_NAME).withContext("server", "creative").value(true).build();
            LuckPermsProvider.get().getUserManager().modifyUser(uniqueId, user -> user.data().add(node))
                    .exceptionally(e -> {
                        getLogger().log(Level.WARNING, "Failed to promote " + uniqueId, e);
                        return null;
                    });
        } catch (RuntimeException e) {
            // A failing Plan or LuckPerms must not break anything else; the player is checked again on the next join.
            getLogger().log(Level.WARNING, "Failed to check the play time of " + uniqueId, e);
        }
    }

    private long getMainServerPlayTime(UUID player) {
        QueryService service = QueryService.getInstance();
        String thisServer = service.getServerUUID()
                .orElseThrow(() -> new IllegalStateException("Plan has no server UUID"))
                .toString();
        return service.query(PLAYTIME_PER_SERVER_SQL, statement -> {
            statement.setString(1, player.toString());
            long total = 0;
            try (var result = statement.executeQuery()) {
                while (result.next()) {
                    if (!thisServer.equals(result.getString(1)) && config.counts(result.getString(2))) {
                        total += result.getLong(3);
                    }
                }
            }
            return total;
        });
    }
}
