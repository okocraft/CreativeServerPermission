import { scenario } from "@okocraft/paper-e2e";
import {
  CREATIVE_CONTEXT_FILES,
  GROUP_SETUP,
  NODE,
  ONE_DAY_MS,
  SETTLE,
  hints,
  pokeFloor,
  creativeEntries,
  isPromoted,
  parentInfo,
  seedPlaytime,
  waitPromoted,
  texts,
  waitNode,
  DELIVERY_MS,
} from "./support.ts";

/** Margin after the joins before the absence of a promotion is read. */
const PROMOTION_WINDOW_MS = 1_000;

/** Half a day on each of two servers: neither part reaches a day, only the sum does (DP-002). */
const HALF_DAY_MS = ONE_DAY_MS / 2;
export default scenario({
  id: "BT-004",
  title: "A player with a day of playtime is promoted on join and then no longer hinted",
  files: CREATIVE_CONTEXT_FILES,
  setupCommands: GROUP_SETUP,
  async run(env, t) {
    // Hal needs a LuckPerms user before he can be granted: he joins once without playtime, is granted, and leaves.
    await env.join("Hal");
    await env.permission("Hal", NODE, "true");
    const halGranted = await waitNode(env, "Hal", true);
    const sums = await seedPlaytime(
      env,
      {
        Eve: { main: HALF_DAY_MS, other: HALF_DAY_MS },
        Fay: { main: HALF_DAY_MS, other: HALF_DAY_MS - 1 },
        Hal: { main: HALF_DAY_MS, other: HALF_DAY_MS },
      },
      CREATIVE_CONTEXT_FILES,
      GROUP_SETUP,
    );
    // Setup preconditions (what the file holds), not claims about the plugin.
    if (
      !halGranted ||
      sums["Eve"] !== ONE_DAY_MS ||
      sums["Fay"] !== ONE_DAY_MS - 1 ||
      (sums["Hal"] ?? 0) < ONE_DAY_MS
    ) {
      throw new Error(
        `The seeding did not produce the planned playtimes: Eve ${sums["Eve"]}, Fay ${sums["Fay"]}, Hal ${sums["Hal"]}, Hal granted ${halGranted}`,
      );
    }

    await t.step("Eve, Fay, Gus and Hal join", async () => {
      await env.join("Eve", "Fay", "Gus", "Hal");
      await env.settle(SETTLE);
      const bots = ["Eve", "Fay", "Gus", "Hal"].map((n) => env.bot(n));
      await waitPromoted(env, "Eve");
      const eveParents = await parentInfo(env, "Eve");
      t.check({
        key: "promotion",
        title: "Eve (a day over two servers) is promoted with the server=creative context",
        observed: { parents: eveParents },
        expect: { "Eve has default_creative in the creative context": isPromoted(eveParents) },
      });
      await t.checkAbsent({
        key: "not-promoted",
        title:
          "Fay (a day less 1 ms), Gus (nothing) and Hal (already had the permission) get no creative-context entry",
        control: "promotion",
        window: {
          ms: PROMOTION_WINDOW_MS,
          reason:
            "the promotion is asynchronous; the control was awaited, this is the margin for a late LuckPerms update",
        },
        observe: async () => ({
          fay: await parentInfo(env, "Fay"),
          gus: await parentInfo(env, "Gus"),
          hal: await parentInfo(env, "Hal"),
        }),
        expect: (o) => ({
          "Fay is not promoted": !isPromoted(o.fay),
          "Gus is not promoted": !isPromoted(o.gus),
          "Hal has no creative-context entry": !isPromoted(o.hal),
          "Hal keeps his plain entry": creativeEntries(o.hal) > 0,
        }),
      });

      const [eve, fay, gus, hal] = [env.bot("Eve"), env.bot("Fay"), env.bot("Gus"), env.bot("Hal")];
      await env.act(() => bots.forEach(pokeFloor), {
        until: () => hints(fay) > 0 && hints(gus) > 0,
      });
      await env.settle(SETTLE);
      t.check({
        key: "hint-unpromoted",
        title: "Fay and Gus, who are not promoted, are hinted",
        observed: { fay: texts(fay), gus: texts(gus) },
        expect: {
          "Fay is hinted once": hints(fay) === 1,
          "Gus is hinted once": hints(gus) === 1,
        },
      });
      await t.checkAbsent({
        key: "no-hint-promoted",
        title: "Eve (promoted) and Hal (already had the permission) are not hinted",
        control: "hint-unpromoted",
        window: {
          ms: DELIVERY_MS,
          reason:
            "Fay's hint arrived (the plugin sends it synchronously); the margin is for Eve's and Hal's",
        },
        observe: async () => ({ eve: texts(eve), hal: texts(hal) }),
        expect: () => ({
          "Eve received no hint": hints(eve) === 0,
          "Hal received no hint": hints(hal) === 0,
        }),
      });
    });
  },
});
