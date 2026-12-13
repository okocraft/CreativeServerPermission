import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { E2eEnv, TestBot } from "@okocraft/paper-e2e";

/** The hint (English default of `Messages.PLAY_MAIN_SERVER`) a player with an English client gets without `group.default_creative`. */
export const HINT =
  "To play on the creative server, play on the main server for at least one day first!";

/** The bundled Japanese translation of the hint (`languages/ja.properties`). */
export const HINT_JA = "クリエイティブサーバーで遊ぶには1日以上メインサーバーで遊んでください！";

/** The packets the colour of the hint is read from. */
export const CHAT_PACKETS = /system_chat/;

/** The plugin's playtime threshold for promotion: one day. */
export const ONE_DAY_MS = 86_400_000;

/** The plugin's per-player hint cooldown. */
export const HINT_COOLDOWN_MS = 500;

/** The permission node the plugin tests and grants. */
export const NODE = "group.default_creative";

/**
 * A left click on the block under the bot's feet: starts breaking it (a single packet, the block stays) and
 * fires `PlayerInteractEvent` for a block. A swing into the air does not do for the hint: Paper marks
 * that event as cancelled (no block to use), and the plugin ignores cancelled events.
 */
export function pokeFloor(bot: TestBot): void {
  bot.leftClickBlock(
    Math.floor(bot.blockPosition.x),
    Math.floor(bot.blockPosition.y) - 1,
    Math.floor(bot.blockPosition.z),
  );
}

/** How many hints (in any language the plugin ships) a bot received since its buffer was cleared. */
export function hints(bot: TestBot): number {
  return bot.messages.filter((m) => m.text === HINT || m.text === HINT_JA).length;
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

/** The server row of a proxy. */
const PROXY_SERVER_UUID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

/** A second server besides the main one, to show that the plugin sums over the servers other than its own. */
const OTHER_SERVER_UUID = "66666666-7777-8888-9999-000000000000";

interface PlaytimeSeed {
  /** Playtime on Plan's own server (the creative server the plugin runs on), in ms. */
  readonly local?: number;
  /** Playtime on a second server (the "main server"), in ms. */
  readonly main?: number;
  /** AFK time inside the main server session, in ms (counted by Plan as part of the session length). */
  readonly mainAfk?: number;
  /** Playtime on a third server, in ms. */
  readonly other?: number;
  /** Playtime on a proxy server row (Plan keeps the proxy as a server of its own), in ms. */
  readonly proxy?: number;
}

/**
 * Seeds Plan's database with played time, as if the players had played that long before. The server is
 * stopped while the file is written (Plan holds the database) and started again afterwards, with the
 * data of the previous run. Returns what the main servers' sessions (every server but Plan's own one and
 * the proxy) sum to per player, AFK time not subtracted (read back from the file).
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
    db.prepare(
      "INSERT OR IGNORE INTO plan_servers (uuid, name, web_address, is_installed, is_proxy, plan_version) VALUES (?, 'other', 'http://127.0.0.1:2', 1, 0, '5.9 build 3904')",
    ).run(OTHER_SERVER_UUID);
    db.prepare(
      "INSERT OR IGNORE INTO plan_servers (uuid, name, web_address, is_installed, is_proxy, plan_version) VALUES (?, 'proxy', 'http://127.0.0.1:3', 1, 1, '5.9 build 3904')",
    ).run(PROXY_SERVER_UUID);
    const serverId = (uuid: string): number =>
      (db.prepare("SELECT id FROM plan_servers WHERE uuid = ?").get(uuid) as { id: number }).id;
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
      for (const [id, ms, afk] of [
        [local.id, seed.local, 0],
        [serverId(MAIN_SERVER_UUID), seed.main, seed.mainAfk ?? 0],
        [serverId(OTHER_SERVER_UUID), seed.other, 0],
        [serverId(PROXY_SERVER_UUID), seed.proxy, 0],
      ] as const) {
        if (ms !== undefined && ms > 0) {
          db.prepare(
            "INSERT INTO plan_sessions (user_id, server_id, session_start, session_end, mob_kills, deaths, afk_time) VALUES (?, ?, ?, ?, 0, 0, ?)",
          ).run(user.id, id, start, start + ms, afk);
        }
      }
      const row = db
        .prepare(
          "SELECT COALESCE(SUM(session_end - session_start), 0) AS total FROM plan_sessions WHERE user_id = ? AND server_id IN (?, ?)",
        )
        .get(user.id, serverId(MAIN_SERVER_UUID), serverId(OTHER_SERVER_UUID)) as { total: number };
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

/** The one chunk (x and z 16..31) that contains every spot the scenarios use. */
const ARENA = { from: [16, 16], to: [16, 16] } as const;

/** Puts a player on the flat test world at a known spot with loaded chunks around. */
export async function stand(env: E2eEnv, name: string, x: number, z: number): Promise<void> {
  await env.forceload(ARENA.from, ARENA.to);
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

/** How long the plugin gets to promote after the join: a Plan query and a LuckPerms save run asynchronously. */
const PROMOTION_TIMEOUT_MS = 10_000;

/** Waits until the player is promoted (see {@link isPromoted}); returns whether that happened in time. */
export async function waitPromoted(env: E2eEnv, name: string): Promise<boolean> {
  return env.waitUntil(async () => isPromoted(await parentInfo(env, name)), PROMOTION_TIMEOUT_MS);
}

/** How long a rename waits for Plan's own connection to release the database file. */
const PLAN_DB_BUSY_MS = 5_000;

/**
 * Renames a table of Plan's database while the server runs (Plan is idle between the joins of this
 * scenario), to make the plugin's query fail the way an unavailable Plan does. Plan's schema is internal.
 */
export function renamePlanTable(env: E2eEnv, from: string, to: string): void {
  const db = new DatabaseSync(`${env.server.dir}/plugins/Plan/database.db`);
  db.exec(`PRAGMA busy_timeout = ${PLAN_DB_BUSY_MS}`);
  db.exec(`ALTER TABLE ${from} RENAME TO ${to}`);
  db.close();
}

/** The plugin's configuration file in the server directory. */
export const PLUGIN_CONFIG_PATH = "plugins/CreativeServerPermission/config.yml";

/** The files of a promotion scenario with `playtime-servers` set to `yaml` (a YAML value, e.g. `[main]`). */
export function withPlaytimeServers(yaml: string): Record<string, string> {
  return { ...CREATIVE_CONTEXT_FILES, [PLUGIN_CONFIG_PATH]: `playtime-servers: ${yaml}\n` };
}

/** The warnings the plugin logs about the names in `playtime-servers`, copied now. */
export function serverNameWarnings(env: E2eEnv): string[] {
  return env.server.lines.filter((l) => /config\.yml: playtime-servers:/.test(l));
}

/** How long the plugin gets to log the warnings about the configured names after the server started. */
const WARNING_TIMEOUT_MS = 10_000;

/** Waits until the plugin logged `count` warnings about the names in `playtime-servers`. */
export async function waitServerNameWarnings(env: E2eEnv, count: number): Promise<boolean> {
  return env.waitUntil(() => serverNameWarnings(env).length >= count, WARNING_TIMEOUT_MS);
}

/** A file of the server directory as text, or "" when it does not exist. */
export function readServerFile(env: E2eEnv, path: string): string {
  const file = `${env.server.dir}/${path}`;
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}
