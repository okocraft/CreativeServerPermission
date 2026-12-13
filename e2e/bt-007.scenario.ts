import { scenario } from "@okocraft/paper-e2e";
import {
  DELIVERY_MS,
  HINT_COOLDOWN_MS,
  PLAN_FILES,
  SETTLE,
  hints,
  pokeFloor,
  texts,
} from "./support.ts";

/** The event another plugin cancels. */
const INTERACT_EVENT = "org.bukkit.event.player.PlayerInteractEvent";

/** Between two steps: longer than the plugin's per-player cooldown, so that a missing hint is not the cooldown's doing. */
const BETWEEN_STEPS_MS = HINT_COOLDOWN_MS * 2;

/** The helper plugin's marker for a cancelled call. */
const CANCELLED = "E2E CANCELLED";

export default scenario({
  id: "BT-007",
  title: "No hint is sent for an interaction another plugin has cancelled",
  bots: ["Alice"],
  files: PLAN_FILES,
  setupCommands: ["lp creategroup default_creative"],
  async run(env, t) {
    const alice = env.bot("Alice");

    await t.step("Alice left-clicks the floor while nothing cancels", async () => {
      await env.act(() => pokeFloor(alice), { until: () => hints(alice) > 0 });
      await env.settle(SETTLE);
      t.check({
        key: "hint-uncancelled",
        covers: ["CB-003"],
        title: "Alice (no grant) is hinted for an interaction nobody cancelled",
        observed: { alice: texts(alice) },
        expect: { "Alice is hinted once": hints(alice) === 1 },
      });
    });

    await t.pause(
      BETWEEN_STEPS_MS,
      "let the 500 ms hint cooldown expire, so only the cancellation can explain a missing hint",
    );

    await t.step(
      "Another plugin cancels every interaction and Alice left-clicks the floor",
      async () => {
        alice.clear();
        await env.helper(`e2ecancel ${INTERACT_EVENT}`);
        const mark = env.server.mark();
        await env.act(() => pokeFloor(alice), {
          until: () => env.server.since(mark).some((line) => line.includes(CANCELLED)),
        });
        await t.checkAbsent({
          key: "hint-cancelled",
          covers: ["CB-003"],
          title: "Alice gets no hint for the cancelled interaction",
          control: "hint-uncancelled",
          window: {
            ms: DELIVERY_MS,
            reason:
              "the plugin sends the hint synchronously in the event handler; this is the margin for its delivery",
          },
          observe: async () => ({
            cancelledCalls: env.server.since(mark).filter((line) => line.includes(CANCELLED))
              .length,
            alice: texts(alice),
          }),
          expect: (o) => ({
            "the interaction was cancelled by the other plugin": o.cancelledCalls > 0,
            "Alice received no hint": hints(alice) === 0,
          }),
        });
      },
    );
  },
});
