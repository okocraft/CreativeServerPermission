import { scenario } from "@okocraft/paper-e2e";
import { SETTLE, withPlaytimeServers } from "./support.ts";

/** A list with a blank name: not a list of server names. */
const INVALID = withPlaytimeServers('["main", ""]');

export default scenario({
  id: "BT-013",
  title: "An invalid config.yml disables the plugin with an error naming the setting",
  files: INVALID,
  expectedErrors: [
    {
      pattern: /Invalid config\.yml\. Disabling the plugin/,
      because: "BT-013 provokes the plugin's fail-closed error with an invalid playtime-servers",
    },
  ],
  async run(env, t) {
    await env.settle(SETTLE);
    const lines = [...env.server.lines];
    const errors = lines.filter((l) => l.includes("Invalid config.yml"));
    const causes = lines.filter((l) =>
      l.includes("playtime-servers must contain only non-blank text names"),
    );
    const disabled = lines.filter((l) => l.includes("Disabling CreativeServerPermission"));
    const enabled = lines.filter((l) => l.includes("Enabling CreativeServerPermission"));
    t.check({
      key: "fail-closed",
      covers: ["CB-008"],
      title: "The plugin logs the invalid setting and is disabled",
      observed: { errors, causes, disabled },
      expect: {
        "the plugin tried to enable once": enabled.length === 1,
        "the error is logged": errors.length >= 1,
        "the cause names the setting and the constraint": causes.length >= 1,
        "the plugin was disabled": disabled.length === 1,
      },
    });
  },
});
