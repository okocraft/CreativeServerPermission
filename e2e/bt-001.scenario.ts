import type { TestBot } from "@okocraft/paper-e2e";
import { scenario } from "@okocraft/paper-e2e";
import {
  CHAT_PACKETS,
  HINT,
  HINT_COOLDOWN_MS,
  NODE,
  PLAN_FILES,
  SETTLE,
  colourOf,
  hints,
  texts,
  waitNode,
  DELIVERY_MS,
} from "./support.ts";

/** Between two steps: longer than the plugin's per-player cooldown, so that the next action is not suppressed. */
const BETWEEN_STEPS_MS = HINT_COOLDOWN_MS * 2;

const bot = (username: string) => ({ username, recordPackets: CHAT_PACKETS });

export default scenario({
  id: "BT-001",
  title: "A player without the permission is hinted on interaction; a player with it is not",
  bots: [bot("Alice"), bot("Bob"), bot("Carol")],
  files: PLAN_FILES,
  setupCommands: ["lp creategroup default_creative"],
  async run(env, t) {
    const [alice, bob, carol] = [env.bot("Alice"), env.bot("Bob"), env.bot("Carol")];
    const all = [alice, bob, carol];
    await env.permission("Bob", NODE, "true");
    await env.permission("Carol", NODE, "false");
    const granted = await waitNode(env, "Bob", true);
    const denied = await waitNode(env, "Carol", "false");
    for (const b of all) await b.lookUp();

    const act = async (what: (b: TestBot) => void | Promise<void>): Promise<void> => {
      await env.act(
        async () => {
          for (const b of all) await what(b);
        },
        { until: () => hints(alice) > 0 },
      );
      await env.settle(SETTLE);
    };

    await t.step("All three swing an arm into the air", async () => {
      await act((b) => b.swingArm());
      t.check({
        key: "hint-air",
        title:
          "Alice (no grant) and Carol (explicitly denied) are told to play a day on the main server",
        observed: { granted, denied, alice: texts(alice), carol: texts(carol) },
        expect: {
          "Bob's grant was in effect": granted,
          "Carol's denial was in effect": denied,
          "Alice is hinted once": hints(alice) === 1,
          "Carol is hinted once": hints(carol) === 1,
        },
      });
      t.check({
        key: "hint-colour",
        title: "The hint is shown in red",
        observed: { colours: alice.packets.map((p) => colourOf(p.data, HINT)) },
        expect: { "the hint is red": alice.packets.some((p) => colourOf(p.data, HINT) === "red") },
      });
      await t.checkAbsent({
        key: "granted-air",
        title: "Bob, who has the permission, gets no hint for the swing",
        control: "hint-air",
        window: {
          ms: DELIVERY_MS,
          reason:
            "Alice's hint arrived (the plugin sends it synchronously); the margin is for Bob's",
        },
        observe: async () => ({ bob: texts(bob) }),
        expect: () => ({ "Bob received no hint": hints(bob) === 0 }),
      });
    });

    await t.pause(BETWEEN_STEPS_MS, "let the 500 ms hint cooldown of every bot expire");

    await t.step("All three right-click the block under their feet", async () => {
      await act((b) =>
        b.rightClickBlock(
          Math.floor(b.blockPosition.x),
          Math.floor(b.blockPosition.y) - 1,
          Math.floor(b.blockPosition.z),
        ),
      );
      t.check({
        key: "hint-block",
        title: "Alice and Carol are hinted once for the click on a block",
        observed: { alice: texts(alice), carol: texts(carol) },
        expect: {
          "Alice is hinted once": hints(alice) === 1,
          "Carol is hinted once": hints(carol) === 1,
        },
      });
      await t.checkAbsent({
        key: "granted-block",
        title: "Bob, who has the permission, gets no hint for the click",
        control: "hint-block",
        window: {
          ms: DELIVERY_MS,
          reason:
            "Alice's hint arrived (the plugin sends it synchronously); the margin is for Bob's",
        },
        observe: async () => ({ bob: texts(bob) }),
        expect: () => ({ "Bob received no hint": hints(bob) === 0 }),
      });
    });

    await t.pause(BETWEEN_STEPS_MS, "let the 500 ms hint cooldown of every bot expire");

    await t.step("Bob's grant is removed and he swings again", async () => {
      await env.permission("Bob", NODE, "unset");
      const lost = await waitNode(env, "Bob", false);
      await act((b) => b.swingArm());
      t.check({
        key: "hint-after-unset",
        title: "Bob is hinted once the grant is gone",
        observed: { lost, bob: texts(bob) },
        expect: {
          "the grant was removed": lost,
          "Bob is hinted once": hints(bob) === 1,
        },
      });
    });
  },
});
