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
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.logging.Level;

public class Main extends JavaPlugin implements Listener {

    private static final String GROUP_NODE_NAME = "group.default_creative";
    private static final long ONE_DAY_MILLIS = 24 * 60 * 60 * 1000;

    /**
     * Active time (session length minus AFK time) of a player on every server Plan knows except this one and
     * proxies: the time spent on the main server. {@link QueryService#query} is used because
     * {@code CommonQueries#fetchPlaytime} cannot exclude AFK time and runs one query per server.
     */
    private static final String MAIN_SERVER_PLAYTIME_SQL = """
            SELECT COALESCE(SUM(s.session_end - s.session_start - s.afk_time), 0)
            FROM plan_sessions s
            INNER JOIN plan_users u ON u.id = s.user_id
            INNER JOIN plan_servers v ON v.id = s.server_id
            WHERE u.uuid = ? AND v.uuid <> ? AND v.is_proxy = 0
            """;

    private final Map<UUID, Long> messageCooldownExpire = new HashMap<>();
    private @Nullable Translator messageSource;

    @Override
    public void onEnable() {
        try {
            loadMessages();
        } catch (IOException e) {
            getLogger().log(Level.SEVERE, "Failed to load messages. Disabling the plugin.", e);
            getServer().getPluginManager().disablePlugin(this);
            return;
        }
        getServer().getPluginManager().registerEvents(this, this);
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
        UUID thisServer = service.getServerUUID()
                .orElseThrow(() -> new IllegalStateException("Plan has no server UUID"));
        return service.query(MAIN_SERVER_PLAYTIME_SQL, statement -> {
            statement.setString(1, player.toString());
            statement.setString(2, thisServer.toString());
            try (var result = statement.executeQuery()) {
                return result.next() ? result.getLong(1) : 0L;
            }
        });
    }
}
