import { scenario } from "@okocraft/paper-e2e";
import {
  CREATIVE_CONTEXT_FILES,
  GROUP_SETUP,
  ONE_DAY_MS,
  PLUGIN_CONFIG_PATH,
  SETTLE,
  isPromoted,
  parentInfo,
  readServerFile,
  seedPlaytime,
  serverNameWarnings,
  waitPromoted,
  waitServerNameWarnings,
  withPlaytimeServers,
} from "./support.ts";

/** Margin after the joins before the absence of a promotion is read. */
const PROMOTION_WINDOW_MS = 1_000;

const HALF_DAY_MS = ONE_DAY_MS / 2;

/** The administrator's file: one name that exists in Plan (`main`) and one that does not. */
const CONFIGURED = withPlaytimeServers("[main, ghost]");

export default scenario({
  id: "BT-011",
  title: "Only the Plan servers named in the configuration count towards the day",
  // The first start has no data in Plan yet; the configured names are checked on the restart after the seeding.
  files: CREATIVE_CONTEXT_FILES,
  setupCommands: GROUP_SETUP,
  async run(env, t) {
    const sums = await seedPlaytime(
      env,
      {
        // A day on the listed server.
        Ann: { main: ONE_DAY_MS },
        // A day on a server that is not listed.
        Bob: { other: ONE_DAY_MS },
        // Half a day on the listed and half a day on the unlisted server: only half a day counts.
        Cyd: { main: HALF_DAY_MS, other: HALF_DAY_MS },
      },
      CONFIGURED,
      GROUP_SETUP,
    );
    // Setup preconditions (what the file holds), not claims about the plugin.
    if (sums["Ann"] !== ONE_DAY_MS || sums["Bob"] !== ONE_DAY_MS || sums["Cyd"] !== ONE_DAY_MS) {
      throw new Error(
        `The seeding did not produce the planned playtimes: Ann ${sums["Ann"]}, Bob ${sums["Bob"]}, Cyd ${sums["Cyd"]}`,
      );
    }

    await t.step("The configured names are checked against Plan", async () => {
      const warned = await waitServerNameWarnings(env, 1);
      await env.settle(SETTLE);
      const warnings = serverNameWarnings(env);
      t.check({
        key: "unknown-name-warned",
        covers: ["CB-008"],
        title:
          "The plugin warns once that Plan does not know a server named ghost, and not about main",
        observed: { warnings },
        expect: {
          "a warning was logged": warned,
          "exactly one warning was logged": warnings.length === 1,
          "it names ghost": warnings.some(
            (l) => l.includes("'ghost'") && l.includes("does not know"),
          ),
          "it does not name main": !warnings.some((l) => l.includes("'main'")),
        },
      });
    });

    await t.step("Ann, Bob and Cyd join", async () => {
      await env.join("Ann", "Bob", "Cyd");
      await env.settle(SETTLE);
      await waitPromoted(env, "Ann");
      const ann = await parentInfo(env, "Ann");
      t.check({
        key: "listed",
        covers: ["CB-008", "CB-001"],
        title: "Ann (a day on the listed server) is promoted",
        observed: { parents: ann },
        expect: { "Ann has default_creative in the creative context": isPromoted(ann) },
      });
      await t.checkAbsent({
        key: "unlisted",
        covers: ["CB-008"],
        title:
          "Bob (a day on an unlisted server) and Cyd (half a day on the listed and half a day on an unlisted server) are not promoted",
        control: "listed",
        window: {
          ms: PROMOTION_WINDOW_MS,
          reason:
            "Ann's promotion arrived (the plugin promotes asynchronously after the join); this is the margin for a late LuckPerms update of the others",
        },
        observe: async () => ({
          bob: await parentInfo(env, "Bob"),
          cyd: await parentInfo(env, "Cyd"),
        }),
        expect: (o) => ({
          "Bob is not promoted": !isPromoted(o.bob),
          "Cyd is not promoted": !isPromoted(o.cyd),
        }),
      });
    });

    await t.step("The administrator's file is as written", async () => {
      const file = readServerFile(env, PLUGIN_CONFIG_PATH);
      t.check({
        key: "file-kept",
        covers: ["CB-008"],
        title: "The existing config.yml was not overwritten with the default",
        observed: { file },
        expect: { "the file is the administrator's": file === CONFIGURED[PLUGIN_CONFIG_PATH] },
      });
    });
  },
});
