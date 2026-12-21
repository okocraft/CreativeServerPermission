package net.okocraft.creativeserverpermission;

import org.junit.jupiter.api.Test;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class MessageCooldownTest {

    private static final UUID ALICE = UUID.fromString("00000000-0000-0000-0000-00000000000a");
    private static final UUID BOB = UUID.fromString("00000000-0000-0000-0000-00000000000b");

    private final AtomicLong now = new AtomicLong(10_000);
    private final MessageCooldown cooldown = new MessageCooldown(this.now::get, 500);

    @Test
    void aBurstGetsOneMessage() {
        assertTrue(this.cooldown.tryAcquire(ALICE));

        for (int i = 0; i < 3; i++) {
            this.now.addAndGet(50);
            assertFalse(this.cooldown.tryAcquire(ALICE));
        }
    }

    @Test
    void theWindowIsPerPlayer() {
        assertTrue(this.cooldown.tryAcquire(ALICE));
        this.now.addAndGet(50);

        assertTrue(this.cooldown.tryAcquire(BOB));
    }

    @Test
    void theWindowEndsAfterFiveHundredMilliseconds() {
        this.cooldown.tryAcquire(ALICE);

        this.now.addAndGet(500);
        assertFalse(this.cooldown.tryAcquire(ALICE), "the last millisecond of the window");

        this.now.addAndGet(1);
        assertTrue(this.cooldown.tryAcquire(ALICE));
    }

    @Test
    void aRefusedMessageDoesNotExtendTheWindow() {
        this.cooldown.tryAcquire(ALICE);
        this.now.addAndGet(300);
        this.cooldown.tryAcquire(ALICE);

        this.now.addAndGet(201);

        assertTrue(this.cooldown.tryAcquire(ALICE));
    }

    @Test
    void removingAPlayerStartsHerOver() {
        this.cooldown.tryAcquire(ALICE);

        this.cooldown.remove(ALICE);

        assertTrue(this.cooldown.tryAcquire(ALICE));
    }
}
