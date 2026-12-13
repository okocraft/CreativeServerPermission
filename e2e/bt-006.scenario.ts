import { readFileSync } from "node:fs";
import { scenario } from "@okocraft/paper-e2e";
import {
  CREATIVE_CONTEXT_FILES,
  DELIVERY_MS,
  GROUP_SETUP,
  ONE_DAY_MS,
  SETTLE,
  hints,
  pokeFloor,
  isPromoted,
  offlineUuid,
  parentInfo,
  seedPlaytime,
  waitPromoted,
  texts,
} from "./support.ts";

/** Margin after the joins before the absence of a promotion is read (the plugin promotes asynchronously after the join). */
const PROMOTION_WINDOW_MS = 1_000;

const FILES = {
  ...CREATIVE_CONTEXT_FILES,
  "ops.json": `[{"uuid":"${offlineUuid("Olga")}","name":"Olga","level":4,"bypassesPlayerLimit":false}]\n`,
};

export default scenario({
  id: "BT-006",
  title: "Operators are neither hinted nor promoted",
  files: FILES,
  setupCommands: GROUP_SETUP,
  async run(env, t) {
    const sums = await seedPlaytime(
      env,
      { Olga: { main: ONE_DAY_MS }, Pam: { main: ONE_DAY_MS } },
      FILES,
      GROUP_SETUP,
    );
    const ops = readFileSync(`${env.server.dir}/ops.json`, "utf8");
    if (sums["Olga"] !== ONE_DAY_MS || sums["Pam"] !== ONE_DAY_MS || !ops.includes("Olga")) {
      throw new Error(
        "The setup did not produce a day of playtime for Olga and Pam, or Olga is not an operator",
      );
    }

    await t.step("Olga (operator), Pam and Quinn join", async () => {
      await env.join("Olga", "Pam", "Quinn");
      await env.settle(SETTLE);
      await waitPromoted(env, "Pam");
      const pam = await parentInfo(env, "Pam");
      t.check({
        key: "promotion",
        title: "Pam (a day, not an operator) is promoted",
        observed: { parents: pam },
        expect: { "Pam has default_creative in the creative context": isPromoted(pam) },
      });
      await t.checkAbsent({
        key: "op-not-promoted",
        title: "Olga (a day, operator) is not promoted",
        control: "promotion",
        window: {
          ms: PROMOTION_WINDOW_MS,
          reason:
            "the promotion is asynchronous; the control was awaited, this is the margin for a late LuckPerms update",
        },
        observe: async () => ({ olga: await parentInfo(env, "Olga") }),
        expect: (o) => ({ "Olga has no creative-context entry": !isPromoted(o.olga) }),
      });
    });

    await t.step("All three left-click the block under their feet", async () => {
      const [olga, pam, quinn] = [env.bot("Olga"), env.bot("Pam"), env.bot("Quinn")];
      await env.act(() => [olga, pam, quinn].forEach(pokeFloor), {
        until: () => hints(quinn) > 0,
      });
      await env.settle(SETTLE);
      t.check({
        key: "hint-control",
        title: "Quinn (no playtime, not an operator) is hinted",
        observed: { quinn: texts(quinn) },
        expect: { "Quinn is hinted once": hints(quinn) === 1 },
      });
      await t.checkAbsent({
        key: "op-not-hinted",
        title: "Olga (operator) is not hinted",
        control: "hint-control",
        window: {
          ms: DELIVERY_MS,
          reason:
            "Quinn's hint arrived (the plugin sends it synchronously); the margin is for Olga's",
        },
        observe: async () => ({ olga: texts(olga) }),
        expect: () => ({ "Olga received no hint": hints(olga) === 0 }),
      });
    });
  },
});
