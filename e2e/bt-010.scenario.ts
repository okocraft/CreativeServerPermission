import { scenario } from "@okocraft/paper-e2e";
import { PLAN_FILES, SETTLE, hints, pokeFloor, renamePlanTable, texts } from "./support.ts";

/** Plan's table the plugin's query reads. */
const SESSIONS = "plan_sessions";
/** Not renamed back: every scenario has its own server, and a write by Plan racing the rename back made Plan log an error in CI. */
const SESSIONS_GONE = "plan_sessions_unavailable";

/** How long the plugin gets to log the failed check after the join. */
const FAILURE_LOG_TIMEOUT_MS = 10_000;

/** What the server logs when an event handler or a scheduled task throws. */
const UNHANDLED = /Could not pass event|generated an exception|Exception in thread/;

/** The plugin's own line for a failed check. */
const HANDLED = "Failed to check the play time of";

export default scenario({
  id: "BT-010",
  title: "A failing Plan does not break the join",
  files: PLAN_FILES,
  expectedErrors: [
    {
      pattern:
        /\[Plan\] (?:Ran into CompletionException|\(INCLUDE CONTENTS|Error msg: .*SQLITE_BUSY)/,
      because:
        "the scenario renames one of Plan's tables behind its back, so a transaction Plan has open can fail with SQLITE_BUSY_SNAPSHOT whenever Plan writes at that moment",
    },
  ],
  setupCommands: ["lp creategroup default_creative"],
  async run(env, t) {
    // Plan writes while it starts; the rename must not race those transactions.
    await env.settle(SETTLE);
    renamePlanTable(env, SESSIONS, SESSIONS_GONE);
    const mark = env.server.mark();

    await t.step("Zed joins while Plan's sessions are unavailable", async () => {
      await env.join("Zed");
      const logged = await env.waitUntil(
        () => env.server.since(mark).some((l) => l.includes(HANDLED)),
        FAILURE_LOG_TIMEOUT_MS,
      );
      await env.settle(SETTLE);
      t.check({
        key: "failure-handled",
        covers: ["CB-001"],
        title: "The plugin logs that it could not check Zed's play time and goes on",
        observed: {
          lines: env.server.since(mark).filter((l) => l.includes(HANDLED)),
          zed: env.bot("Zed").raw.entity !== undefined,
        },
        expect: {
          "the plugin logged the failed check": logged,
          "Zed is in the world": env.bot("Zed").raw.entity !== undefined,
        },
      });
      await t.checkAbsent({
        key: "no-unhandled",
        covers: ["CB-001"],
        title: "The failure surfaces as no unhandled exception of an event handler or a task",
        control: "failure-handled",
        window: {
          ms: SETTLE.maxMs,
          reason: "the plugin logged its handled failure; the margin is for a late exception line",
        },
        observe: async () => ({ lines: env.server.since(mark).filter((l) => UNHANDLED.test(l)) }),
        expect: (o) => ({ "no unhandled exception was logged": o.lines.length === 0 }),
      });
    });

    await t.step("Zed left-clicks the floor", async () => {
      const zed = env.bot("Zed");
      await env.act(() => pokeFloor(zed), { until: () => hints(zed) > 0 });
      t.check({
        key: "still-works",
        covers: ["CB-003"],
        title: "The plugin still hints Zed after the failure",
        observed: { zed: texts(zed) },
        expect: { "Zed is hinted once": hints(zed) === 1 },
      });
    });
  },
});
