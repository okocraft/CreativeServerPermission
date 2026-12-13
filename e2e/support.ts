import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { E2eEnv, TestBot } from "@okocraft/paper-e2e";

/** The hint the plugin sends to a player without `group.default_creative` (Main.java). */
export const HINT = "クリエイティブサーバーで遊ぶには1日以上メインサーバーで遊んでください！";

/** The packets the colour of the hint is read from. */
export const CHAT_PACKETS = /system_chat/;

/** The plugin's playtime threshold for promotion: one day. */
export const ONE_DAY_MS = 86_400_000;

/** The plugin's per-player hint cooldown. */
export const HINT_COOLDOWN_MS = 500;

/** The permission node the plugin tests and grants. */
export const NODE = "group.default_creative";

/** How many hints a bot received since its buffer was cleared. */
export function hints(bot: TestBot): number {
  return bot.messages.filter((m) => m.text === HINT).length;
}

/** What a bot received as plain texts, copied now (a bot's own summary keeps growing). */
export function texts(bot: TestBot): string[] {
  return bot.messages.map((m) => m.text);
}

/**
 * How long a "no hint" check watches after the control got its hint. The plugin sends a hint synchronously
 * in the event handler; this covers delivery to another bot's connection many times over.
 */
export const DELIVERY_MS = 1_000;

/** How long a hint may take to arrive after the action that causes it. */
export const HINT_ARRIVAL_MS = 2_000;

/** How long a "no hint" check waits after the control got its hint: delivery latency of the server. */
export const SETTLE = { quietMs: 400, maxMs: 2_000 } as const;

/** Faces the bot straight up, so that an arm swing misses every block (`LEFT_CLICK_AIR`). */
export async function lookUp(bot: TestBot): Promise<void> {
  await bot.raw.look(0, Math.PI / 2, true);
}

/** An arm swing into the air: fires a `PlayerInteractEvent`. */
export function swing(bot: TestBot): void {
  bot.raw.swingArm("right");
}

/** Right-clicks the block under the bot's feet. */
export async function clickFloor(bot: TestBot): Promise<void> {
  const below = bot.raw.blockAt(bot.raw.entity.position.offset(0, -1, 0));
  if (below === null) {
    throw new Error("the block under the bot is not loaded");
  }
  await bot.raw.activateBlock(below);
}

/** The UUID a player gets on an offline-mode server. */
export function offlineUuid(name: string): string {
  const h = createHash("md5").update(`OfflinePlayer:${name}`).digest();
  h[6] = (h[6]! & 0x0f) | 0x30;
  h[8] = (h[8]! & 0x3f) | 0x80;
  const hex = h.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The log line in which Plan names its own server UUID. */
const PLAN_REGISTERED = /\[Plan\] Registering a new server in database with UUID ([0-9a-f-]{36})/;

/** How long Plan gets to register its own server row after the server started. */
const PLAN_REGISTER_TIMEOUT_MS = 20_000;

/** How far in the past the seeded sessions start. */
const SEED_AGE_MS = 30 * ONE_DAY_MS;

/** The server row the seeded "main server" sessions belong to. */
const MAIN_SERVER_UUID = "11111111-2222-3333-4444-555555555555";

interface PlaytimeSeed {
  /** Playtime on Plan's own server (the one the plugin runs on), in ms. */
  readonly local?: number;
  /** Playtime on a second server (the "main server"), in ms. */
  readonly main?: number;
}

/**
 * Seeds Plan's database with played time, as if the players had played that long before. The server is
 * stopped while the file is written (Plan holds the database) and started again afterwards, with the
 * data of the previous run. Returns what Plan's sessions sum to per player (read back from the file).
 * The schema is internal to Plan 5.9 (pinned in e2e.config.json).
 */
export async function seedPlaytime(
  env: E2eEnv,
  seeds: Readonly<Record<string, PlaytimeSeed>>,
  files: Readonly<Record<string, string>>,
  setupCommands: readonly string[],
): Promise<Record<string, number>> {
  // Plan logs its own server UUID when it registers the server (first start of a run); the graceful stop
  // below lets it finish writing the row.
  const registered = await env.waitUntil(
    () => env.server.lines.some((l) => PLAN_REGISTERED.test(l)),
    PLAN_REGISTER_TIMEOUT_MS,
  );
  const localUuid = env.server.lines
    .map((l) => PLAN_REGISTERED.exec(l)?.[1])
    .find((u) => u !== undefined);
  if (!registered || localUuid === undefined) {
    throw new Error("Plan did not log the registration of its server");
  }
  await env.stop();
  const db = new DatabaseSync(`${env.server.dir}/plugins/Plan/database.db`);
  const sums: Record<string, number> = {};
  {
    db.exec("PRAGMA busy_timeout = 5000");
    const local = db.prepare("SELECT id FROM plan_servers WHERE uuid = ?").get(localUuid) as {
      id: number;
    };
    db.prepare(
      "INSERT OR IGNORE INTO plan_servers (uuid, name, web_address, is_installed, is_proxy, plan_version) VALUES (?, 'main', 'http://127.0.0.1:1', 1, 0, '5.9 build 3904')",
    ).run(MAIN_SERVER_UUID);
    const main = db.prepare("SELECT id FROM plan_servers WHERE uuid = ?").get(MAIN_SERVER_UUID) as {
      id: number;
    };
    // Sessions must end before "now" (the plugin queries up to now) and sit far from it: 30 days back.
    const start = Date.now() - SEED_AGE_MS;
    for (const [name, seed] of Object.entries(seeds)) {
      const uuid = offlineUuid(name);
      db.prepare("INSERT OR IGNORE INTO plan_users (uuid, registered, name) VALUES (?, ?, ?)").run(
        uuid,
        start,
        name,
      );
      const user = db.prepare("SELECT id FROM plan_users WHERE uuid = ?").get(uuid) as {
        id: number;
      };
      for (const [serverId, ms] of [
        [local.id, seed.local],
        [main.id, seed.main],
      ] as const) {
        if (ms !== undefined && ms > 0) {
          db.prepare(
            "INSERT INTO plan_sessions (user_id, server_id, session_start, session_end, mob_kills, deaths, afk_time) VALUES (?, ?, ?, ?, 0, 0, 0)",
          ).run(user.id, serverId, start, start + ms);
        }
      }
      const row = db
        .prepare(
          "SELECT COALESCE(SUM(session_end - session_start), 0) AS total FROM plan_sessions WHERE user_id = ?",
        )
        .get(user.id) as { total: number };
      sums[name] = Number(row.total);
    }
  }
  db.close();
  await env.start({ fresh: false, files, setupCommands });
  return sums;
}

type Nbt = { type?: string; value?: unknown };

/**
 * The `color` of the chat component (as the client receives it: NBT with typed values) whose text is
 * `text`, or undefined.
 */
export function colourOf(data: unknown, text: string): string | undefined {
  if (typeof data !== "object" || data === null) {
    return undefined;
  }
  const node = data as Record<string, unknown>;
  const fields = node["value"] as Record<string, Nbt> | undefined;
  if (fields?.["text"]?.value === text && typeof fields["color"]?.value === "string") {
    return fields["color"].value;
  }
  for (const value of Object.values(node)) {
    const found = colourOf(value, text);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

/** How long the server gets to apply a LuckPerms change to an online player. */
const PERMISSION_TIMEOUT_MS = 10_000;
/** LuckPerms' answer to `permission check` is quick; this bounds one poll. */
const LP_ANSWER_MS = 1_000;

/** Waits until LuckPerms reports whether the player has the node set directly; returns whether it did in time. */
export async function waitNode(
  env: E2eEnv,
  name: string,
  has: boolean | "false",
): Promise<boolean> {
  return env.waitUntil(async () => {
    const out = await env.server.run(`lp user ${name} permission check ${NODE}`, LP_ANSWER_MS);
    return out.some(
      (l) =>
        l.includes(NODE) &&
        (has === true
          ? /set to true/i.test(l)
          : has === "false"
            ? /set to false/i.test(l)
            : l.includes("does not have")),
    );
  }, PERMISSION_TIMEOUT_MS);
}

/** The flat test world surface height the bots stand at. */
export const SURFACE_Y = -60;

/** Forceloaded area (chunks) that contains every spot the scenarios use. */
const ARENA = "0 0 48 48";

/** Puts a player on the flat test world at a known spot with loaded chunks around. */
export async function stand(env: E2eEnv, name: string, x: number, z: number): Promise<void> {
  env.server.command(`forceload add ${ARENA}`);
  await env.teleport(name, x, SURFACE_Y, z);
}

/** LuckPerms' answer lines to `parent info`, the way inherited groups (and their contexts) are listed. */
export async function parentInfo(env: E2eEnv, name: string): Promise<string[]> {
  return env.server.run(`lp user ${name} parent info`, LP_ANSWER_MS);
}

/**
 * Plan config for the tests; the rest of Plan's defaults apply. Geolocation is off (it needs a downloaded
 * database and an accepted EULA, so Plan logs an error on every start). The web server is off: its port
 * (8804) is shared by every server on the machine, and Plan fails to enable when it is taken (parallel runs).
 */
export const PLAN_FILES = {
  "plugins/Plan/config.yml":
    "Data_gathering:\n    Geolocations: false\nWebserver:\n    Disable_Webserver: true\n",
} as const;

/** LuckPerms config that gives the server the context `creative` (the plugin's node is added with it). */
export const CREATIVE_CONTEXT_FILES = {
  ...PLAN_FILES,
  "plugins/LuckPerms/config.yml": "server: creative\n",
} as const;

/** Setup of every promotion scenario: the group the plugin's node points at. */
export const GROUP_SETUP = ["lp creategroup default_creative"] as const;

/** Whether `parent info` lists the group the plugin promotes into, with the creative server context. */
export function isPromoted(lines: readonly string[]): boolean {
  return lines.some((l) => l.includes("default_creative") && l.includes("server=creative"));
}

/** The number of `default_creative` entries in LuckPerms' `parent info` answer. */
export function creativeEntries(lines: readonly string[]): number {
  return lines.filter((l) => l.includes("default_creative")).length;
}
