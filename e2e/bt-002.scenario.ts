import { scenario } from "@okocraft/paper-e2e";
import {
  NODE,
  PLAN_FILES,
  SETTLE,
  hints,
  stand,
  texts,
  waitNode,
  DELIVERY_MS,
  SURFACE_Y,
} from "./support.ts";

const Y = SURFACE_Y;

export default scenario({
  id: "BT-002",
  title: "Breaking a block hints a player without the permission, and not one with it",
  bots: ["Alice", "Bob"],
  files: PLAN_FILES,
  setupCommands: ["lp creategroup default_creative"],
  async run(env, t) {
    const [alice, bob] = [env.bot("Alice"), env.bot("Bob")];
    await env.permission("Bob", NODE, "true");
    const granted = await waitNode(env, "Bob", true);
    const spots = { Alice: { x: 20, z: 20 }, Bob: { x: 30, z: 20 } } as const;
    for (const name of ["Alice", "Bob"] as const) {
      await stand(env, name, spots[name].x, spots[name].z);
      env.server.command(`gamemode creative ${name}`);
    }
    await env.settle(SETTLE);

    const stones = async (name: "Alice" | "Bob", dx: number, dz: number): Promise<number> => {
      const p = spots[name];
      return env.count("stone", [p.x + dx, Y, p.z + dz], [p.x + dx, Y, p.z + dz]);
    };

    await t.step("Alice and Bob each break the stone block next to them", async () => {
      for (const name of ["Alice", "Bob"] as const) {
        await env.setBlock(spots[name].x + 1, Y, spots[name].z, "minecraft:stone");
      }
      const before = [await stones("Alice", 1, 0), await stones("Bob", 1, 0)];
      await env.act(
        async () => {
          await alice.dig(spots.Alice.x + 1, Y, spots.Alice.z);
          await bob.dig(spots.Bob.x + 1, Y, spots.Bob.z);
        },
        { until: () => hints(alice) > 0 },
      );
      await env.settle(SETTLE);
      const after = [await stones("Alice", 1, 0), await stones("Bob", 1, 0)];
      t.check({
        key: "break-hint",
        covers: ["CB-003"],
        title: "Alice is hinted when she breaks a block",
        observed: { before, after, alice: texts(alice) },
        expect: {
          "both blocks existed": before[0] === 1 && before[1] === 1,
          "both blocks were broken (the plugin restricts nothing)":
            after[0] === 0 && after[1] === 0,
          "Alice is hinted once": hints(alice) === 1,
        },
      });
      await t.checkAbsent({
        key: "break-granted",
        covers: ["CB-003"],
        title: "Bob, who has the permission, gets no hint for breaking a block",
        control: "break-hint",
        window: {
          ms: DELIVERY_MS,
          reason:
            "Alice's hint arrived (the plugin sends it synchronously); the margin is for Bob's",
        },
        observe: async () => ({ granted, bob: texts(bob) }),
        expect: () => ({
          "Bob's grant was in effect": granted,
          "Bob received no hint": hints(bob) === 0,
        }),
      });
    });
  },
});
