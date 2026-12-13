package net.okocraft.creativeserverpermission;

import dev.siroshun.mcmsgdef.DefaultMessageDefiner;
import dev.siroshun.mcmsgdef.MessageKey;
import org.jetbrains.annotations.Contract;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.UnmodifiableView;

import java.util.Map;

final class Messages {

    private static final DefaultMessageDefiner DEFINER = DefaultMessageDefiner.create();

    static final MessageKey PLAY_MAIN_SERVER = DEFINER.define(
            "creativeserverpermission.hint.play-main-server",
            "<red>To play on the creative server, play on the main server for at least one day first!</red>"
    );

    @Contract(pure = true)
    static @NotNull @UnmodifiableView Map<String, String> defaultMessages() {
        return DEFINER.getCollectedMessages();
    }

    private Messages() {
        throw new UnsupportedOperationException();
    }
}
