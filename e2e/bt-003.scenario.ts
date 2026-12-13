import { scenario } from "@okocraft/paper-e2e";
import {
  HINT_COOLDOWN_MS,
  PLAN_FILES,
  SETTLE,
  hints,
  lookUp,
  swing,
  texts,
  HINT_ARRIVAL_MS,
} from "./support.ts";

/** Gap between the swings of Alice's burst: four swings span 150 ms, leaving 350 ms of slack inside the plugin's 500 ms window. */
const SWING_GAP_MS = 50;
/** After Alice's first hint: past the plugin's 500 ms window with 200 ms to spare, and short enough to bracket it. */
const LATER_SWING_AFTER_MS = 700;
const BURST = 4;

export default scenario({
  id: "BT-003",
  title: "The hint is rate limited per player",
  bots: ["Alice", "Bob"],
  files: PLAN_FILES,
  setupCommands: ["lp creategroup default_creative"],
  async run(env, t) {
    const [alice, bob] = [env.bot("Alice"), env.bot("Bob")];
    await lookUp(alice);
    await lookUp(bob);

    await t.step("Alice swings four times in 150 ms; Bob swings once in between", async () => {
      alice.clear();
      bob.clear();
      const sentAt: number[] = [];
      for (let i = 0; i < BURST; i++) {
        swing(alice);
        sentAt.push(Date.now());
        if (i === 1) swing(bob);
        await t.pause(SWING_GAP_MS, "the gap between two swings of the burst");
      }
      await env.waitUntil(() => hints(alice) > 0 && hints(bob) > 0, HINT_ARRIVAL_MS);
      await env.settle(SETTLE);
      t.check({
        key: "burst",
        title: "Alice gets one hint for the burst and Bob gets his own",
        observed: {
          alice: texts(alice),
          bob: texts(bob),
          burstSpanMs: (sentAt.at(-1) ?? 0) - (sentAt[0] ?? 0),
        },
        expect: {
          "the burst fit inside the window (the test, not the plugin, is at fault otherwise)":
            (sentAt.at(-1) ?? 0) - (sentAt[0] ?? 0) < HINT_COOLDOWN_MS - 150,
          "Alice is hinted exactly once": hints(alice) === 1,
          "Bob is hinted exactly once, although Alice's cooldown was running": hints(bob) === 1,
        },
      });
    });

    await t.step("Alice swings again 700 ms after her first hint", async () => {
      const first = alice.messages[0]?.at ?? Date.now();
      const remaining = Math.max(0, first + LATER_SWING_AFTER_MS - Date.now());
      await t.pause(remaining, "reach 700 ms after Alice's first hint: past the 500 ms cooldown");
      alice.clear();
      swing(alice);
      await env.waitUntil(() => hints(alice) > 0, HINT_ARRIVAL_MS);
      await env.settle(SETTLE);
      t.check({
        key: "after-cooldown",
        title: "Alice is hinted again once the cooldown has passed",
        observed: { alice: texts(alice), cooldownMs: HINT_COOLDOWN_MS },
        expect: { "Alice is hinted exactly once more": hints(alice) === 1 },
      });
    });
  },
});
