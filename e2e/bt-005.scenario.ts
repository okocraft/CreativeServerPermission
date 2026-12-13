import { scenario } from "@okocraft/paper-e2e";
import {
  GROUP_SETUP,
  ONE_DAY_MS,
  PLAN_FILES,
  SETTLE,
  creativeEntries,
  isPromoted,
  parentInfo,
  seedPlaytime,
  waitPromoted,
} from "./support.ts";

/** How long the server gets to log that a player left, after the bot quit. */
const QUIT_TIMEOUT_MS = 10_000;

export default scenario({
  id: "BT-005",
  title:
    "On a server whose context is not creative, the promotion is added once and not duplicated on rejoin",
  files: PLAN_FILES,
  setupCommands: GROUP_SETUP,
  async run(env, t) {
    const sums = await seedPlaytime(env, { Ivy: { main: ONE_DAY_MS } }, PLAN_FILES, GROUP_SETUP);
    if (sums["Ivy"] !== ONE_DAY_MS) {
      throw new Error(`The seeding did not produce a day for Ivy: ${sums["Ivy"]}`);
    }

    await t.step("Ivy joins", async () => {
      await env.join("Ivy");
      await env.settle(SETTLE);
      await waitPromoted(env, "Ivy");
      const parents = await parentInfo(env, "Ivy");
      t.check({
        key: "first-join",
        title: "After her first join, Ivy has exactly one creative-context entry",
        observed: { parents },
        expect: {
          "Ivy has exactly one default_creative entry": creativeEntries(parents) === 1,
          "the entry is the creative-context one": isPromoted(parents),
        },
      });
    });

    await t.step("Ivy quits and joins again", async () => {
      const mark = env.server.mark();
      await env.bot("Ivy").quit();
      await env.waitUntil(
        () => env.server.since(mark).some((l) => l.includes("Ivy left the game")),
        QUIT_TIMEOUT_MS,
      );
      await env.join("Ivy");
      await env.settle(SETTLE);
      const parents = await parentInfo(env, "Ivy");
      t.check({
        key: "second-join",
        title: "After her second join, Ivy still has exactly one creative-context entry",
        observed: { parents },
        expect: {
          "Ivy has exactly one default_creative entry": creativeEntries(parents) === 1,
          "the entry is the creative-context one": isPromoted(parents),
        },
      });
    });
  },
});
