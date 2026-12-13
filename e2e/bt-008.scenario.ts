import { scenario } from "@okocraft/paper-e2e";
import {
  CREATIVE_CONTEXT_FILES,
  GROUP_SETUP,
  ONE_DAY_MS,
  SETTLE,
  isPromoted,
  parentInfo,
  PLUGIN_CONFIG_PATH,
  readServerFile,
  seedPlaytime,
  waitPromoted,
} from "./support.ts";

/** Margin after the joins before the absence of a promotion is read. */
const PROMOTION_WINDOW_MS = 1_000;

/** AFK time inside Opal's and Pia's main server session. */
const AFK_MS = 3_600_000;

export default scenario({
  id: "BT-008",
  title: "Only active time on the main server counts towards the day",
  files: CREATIVE_CONTEXT_FILES,
  setupCommands: GROUP_SETUP,
  async run(env, t) {
    const sums = await seedPlaytime(
      env,
      {
        // A day on the creative server itself only.
        Nan: { local: ONE_DAY_MS },
        // A day on the main server, one hour of it AFK: 23 active hours.
        Opal: { main: ONE_DAY_MS, mainAfk: AFK_MS },
        // A day and an hour on the main server, one hour of it AFK: exactly one active day.
        Pia: { main: ONE_DAY_MS + AFK_MS, mainAfk: AFK_MS },
        // A day on the proxy row only.
        Rex: { proxy: ONE_DAY_MS },
        // Twelve hours on the main server and a day on the creative server.
        Sue: { main: ONE_DAY_MS / 2, local: ONE_DAY_MS },
      },
      CREATIVE_CONTEXT_FILES,
      GROUP_SETUP,
    );
    // Setup preconditions (what the file holds), not claims about the plugin.
    if (
      sums["Nan"] !== 0 ||
      sums["Opal"] !== ONE_DAY_MS ||
      sums["Pia"] !== ONE_DAY_MS + AFK_MS ||
      sums["Rex"] !== 0 ||
      sums["Sue"] !== ONE_DAY_MS / 2
    ) {
      throw new Error(
        `The seeding did not produce the planned playtimes: Nan ${sums["Nan"]}, Opal ${sums["Opal"]}, Pia ${sums["Pia"]}, Rex ${sums["Rex"]}, Sue ${sums["Sue"]}`,
      );
    }

    await t.step("Nan, Opal, Pia, Rex and Sue join", async () => {
      await env.join("Nan", "Opal", "Pia", "Rex", "Sue");
      await env.settle(SETTLE);
      await waitPromoted(env, "Pia");
      const pia = await parentInfo(env, "Pia");
      t.check({
        key: "boundary",
        covers: ["CB-001"],
        title: "Pia (exactly a day of active time on the main server) is promoted",
        observed: { parents: pia },
        expect: { "Pia has default_creative in the creative context": isPromoted(pia) },
      });
      const config = readServerFile(env, PLUGIN_CONFIG_PATH);
      t.check({
        key: "default-config",
        covers: ["CB-008"],
        title:
          "The plugin created the default config.yml with an empty playtime-servers, which counts every server but the creative one (as Pia's promotion above shows)",
        observed: { config },
        expect: { "playtime-servers is an empty list": /^playtime-servers: \[\]$/m.test(config) },
      });
      await t.checkAbsent({
        key: "not-counted",
        covers: ["CB-001"],
        title:
          "Nan (a day on the creative server only), Opal (23 active hours), Rex (a day on a proxy) and Sue (12 hours on the main server and a day on the creative server) are not promoted",
        control: "boundary",
        window: {
          ms: PROMOTION_WINDOW_MS,
          reason:
            "Pia's promotion arrived (the plugin promotes asynchronously after the join); this is the margin for a late LuckPerms update of the others",
        },
        observe: async () => ({
          nan: await parentInfo(env, "Nan"),
          opal: await parentInfo(env, "Opal"),
          rex: await parentInfo(env, "Rex"),
          sue: await parentInfo(env, "Sue"),
        }),
        expect: (o) => ({
          "Nan is not promoted": !isPromoted(o.nan),
          "Opal is not promoted": !isPromoted(o.opal),
          "Rex is not promoted": !isPromoted(o.rex),
          "Sue is not promoted": !isPromoted(o.sue),
        }),
      });
    });
  },
});
