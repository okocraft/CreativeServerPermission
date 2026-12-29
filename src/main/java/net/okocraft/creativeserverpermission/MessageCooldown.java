package net.okocraft.creativeserverpermission;

import org.jetbrains.annotations.NotNull;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.function.LongSupplier;

/**
 * Lets one message through per player and window.
 */
final class MessageCooldown {

    private final Map<UUID, Long> expire = new HashMap<>();
    private final LongSupplier millis;
    private final long windowMillis;

    MessageCooldown(@NotNull LongSupplier millis, long windowMillis) {
        this.millis = millis;
        this.windowMillis = windowMillis;
    }

    /**
     * Starts the window of the player if none is running.
     *
     * @return {@code true} if the message may be sent now
     */
    boolean tryAcquire(@NotNull UUID player) {
        long now = this.millis.getAsLong();
        if (this.expire.getOrDefault(player, 0L) >= now) {
            return false;
        }

        this.expire.put(player, now + this.windowMillis);
        return true;
    }

    void remove(@NotNull UUID player) {
        this.expire.remove(player);
    }
}
