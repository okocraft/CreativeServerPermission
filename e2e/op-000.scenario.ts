import { scenario } from "@okocraft/paper-e2e";
import { PLAN_FILES } from "./support.ts";

export default scenario({
  id: "OP-000",
  title: "CreativeServerPermission enables",
  files: PLAN_FILES,
  async run(env, t) {
    const lines = env.server.lines;
    const enabled = lines.filter((line) => line.includes("Enabling CreativeServerPermission"));
    const dependencies = ["Enabling LuckPerms", "Enabling Plan"].map(
      (needle) => lines.filter((line) => line.includes(needle)).length,
    );
    const ours = lines.filter(
      (line) =>
        /ERROR|Exception/.test(line) &&
        /CreativeServerPermission|creativeserverpermission/.test(line),
    );
    t.check({
      key: "enabled",
      title: "CreativeServerPermission is enabled together with LuckPerms and Plan",
      observed: { enableLines: enabled, dependencies, ours },
      expect: {
        "the plugin was enabled once": enabled.length === 1,
        "LuckPerms was enabled": dependencies[0] === 1,
        "Plan was enabled": dependencies[1] === 1,
        "no error or exception mentions the plugin": ours.length === 0,
      },
    });
  },
});
