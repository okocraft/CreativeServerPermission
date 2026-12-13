import { scenario } from "@okocraft/paper-e2e";
import {
  CREATIVE_CONTEXT_FILES,
  GROUP_SETUP,
  ONE_DAY_MS,
  SETTLE,
  isPromoted,
  parentInfo,
  seedPlaytime,
  serverNameWarnings,
  waitPromoted,
  waitServerNameWarnings,
  withPlaytimeServers,
} from "./support.ts";

/** Margin after the joins before the absence of a promotion is read. */
const PROMOTION_WINDOW_MS = 1_000;

/** Plan's name for its own server when the administrator did not change it (`Server.ServerName`). */
const OWN_NAME = "Plan";

/** `main` is a server Plan knows; the creative server's own name and the proxy's name are listed too. */
const CONFIGURED = withPlaytimeServers(`[main, ${OWN_NAME}, proxy]`);

export default scenario({
  id: "BT-012",
  title:
    "A listed name of the creative server itself or of a proxy never counts, and is warned about",
  files: CREATIVE_CONTEXT_FILES,
  setupCommands: GROUP_SETUP,
  async run(env, t) {
    const sums = await seedPlaytime(
      env,
      {
        // A day on the main server.
        Zoe: { main: ONE_DAY_MS },
        // A day on the creative server itself only, whose name is listed.
        Vic: { local: ONE_DAY_MS },
        // A day on the proxy row only, whose name is listed.
        Wes: { proxy: ONE_DAY_MS },
      },
      CONFIGURED,
      GROUP_SETUP,
    );
    // Setup preconditions (what the file holds), not claims about the plugin.
    if (sums["Zoe"] !== ONE_DAY_MS) {
      throw new Error(`The seeding did not produce a day for Zoe: ${sums["Zoe"]}`);
    }

    await t.step("The configured names are checked against Plan", async () => {
      const warned = await waitServerNameWarnings(env, 2);
      await env.settle(SETTLE);
      const warnings = serverNameWarnings(env);
      t.check({
        key: "warned",
        covers: ["CB-008"],
        title:
          "The plugin warns once about Plan (the creative server itself) and once about proxy, and not about main",
        observed: { warnings },
        expect: {
          "two warnings were logged": warned && warnings.length === 2,
          "one names Plan": warnings.filter((l) => l.includes(`'${OWN_NAME}'`)).length === 1,
          "one names proxy": warnings.filter((l) => l.includes("'proxy'")).length === 1,
          "none names main": !warnings.some((l) => l.includes("'main'")),
        },
      });
    });

    await t.step("Zoe, Vic and Wes join", async () => {
      await env.join("Zoe", "Vic", "Wes");
      await env.settle(SETTLE);
      await waitPromoted(env, "Zoe");
      const zoe = await parentInfo(env, "Zoe");
      t.check({
        key: "listed",
        covers: ["CB-008"],
        title: "Zoe (a day on the listed main server) is promoted",
        observed: { parents: zoe },
        expect: { "Zoe has default_creative in the creative context": isPromoted(zoe) },
      });
      await t.checkAbsent({
        key: "never-counted",
        covers: ["CB-008", "CB-002"],
        title:
          "Vic (a day on the creative server, whose name is listed) and Wes (a day on the listed proxy) are not promoted",
        control: "listed",
        window: {
          ms: PROMOTION_WINDOW_MS,
          reason:
            "Zoe's promotion arrived (the plugin promotes asynchronously after the join); this is the margin for a late LuckPerms update of the others",
        },
        observe: async () => ({
          vic: await parentInfo(env, "Vic"),
          wes: await parentInfo(env, "Wes"),
        }),
        expect: (o) => ({
          "Vic is not promoted": !isPromoted(o.vic),
          "Wes is not promoted": !isPromoted(o.wes),
        }),
      });
    });
  },
});
