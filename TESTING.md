# Game Test Guidelines

## Scope

These tests verify that CreativeServerPermission works on a real Paper server together with LuckPerms and Plan: the hint shown to players who lack `group.default_creative`, its translation, its per-player rate limit, and the promotion of players with at least one day of active Plan playtime on the main server when they join.

A passing result means:

- A player without `group.default_creative` is told, in red and in the language of their client (English, Japanese, or an administrator's file), to play on the main server for a day when they interact with or break a block; a player with the permission is not, and neither is a player whose action another plugin cancelled.
- The hint is sent at most once per 500 ms per player.
- A player with 24 hours of Plan playtime on the main server (every Plan server but the creative server itself and proxies, AFK time not counted) gets the `server=creative` group node on join; a player with one millisecond less, or none, does not.
- Which Plan servers count is set by name in `config.yml` (`playtime-servers`); an empty list counts every Plan server but the creative one.
- A failing Plan query is logged and does not break the join.
- Operators are neither hinted nor promoted (Bukkit's default for the undeclared node).

Not covered: see "Not automated" below. The plugin has no unit tests; everything here relies on real LuckPerms, Plan and Paper behavior.

Plan playtime is seeded directly into Plan's SQLite database (`plan_servers`, `plan_users`, `plan_sessions`) while the server is stopped. That schema is internal to Plan (pinned by sha256 in `e2e/e2e.config.json`); a Plan upgrade can require adapting `e2e/support.ts`.

## Core Behaviors

### CB-001: Promotion on join

Description:
On `PlayerJoinEvent`, a player who does not have `group.default_creative` is checked asynchronously: when their active playtime (session length minus AFK time) summed over the counted Plan servers is at least 24 hours (the servers named in `playtime-servers` of `config.yml`, or, when that list is empty, every Plan server; in both cases the plugin's own server and proxies never count), they receive the node `group.default_creative` with context `server=creative`, and the user is saved. A failing check is logged and leaves the join untouched.

Importance:
This is how players earn access to the creative server.

Related code:
- `src/main/java/net/okocraft/creativeserverpermission/Main.java`

### CB-002: Join without promotion

Description:
A player who already has `group.default_creative` (or is an operator, because the node is not declared and defaults to op) is not promoted; a player below 24 hours or without Plan data is not promoted. Time on the creative server itself, on a proxy and AFK time do not count.

Importance:
Promoting too early or twice would grant creative access wrongly or pile up duplicate nodes.

Related code:
- `src/main/java/net/okocraft/creativeserverpermission/Main.java`

### CB-003: Hint to players without the permission

Description:
A player without `group.default_creative` who breaks or places a block or triggers a `PlayerInteractEvent` that no plugin has cancelled by the end of the event (the handlers run at `MONITOR`) receives a red message asking them to play on the main server for a day first. The message is a translatable `mcmsgdef` message (key `creativeserverpermission.hint.play-main-server`): English is the default, Japanese is bundled, and administrators can edit `plugins/CreativeServerPermission/languages/*.properties`. Players with the permission receive nothing. The plugin itself restricts nothing. Paper marks an interaction with no block (a click into the air) as cancelled, so those clicks are not hinted.

Importance:
It is the only feedback those players get.

Related code:
- `src/main/java/net/okocraft/creativeserverpermission/Main.java`

### CB-004: Hint rate limit

Description:
At most one hint per player per 500 ms.

Importance:
Interaction events fire often; without the limit players would be spammed.

Related code:
- `src/main/java/net/okocraft/creativeserverpermission/Main.java`
- `src/main/java/net/okocraft/creativeserverpermission/MessageCooldown.java`

### CB-005: Cooldown cleanup on quit

Description:
`PlayerQuitEvent` removes the player's cooldown entry.

Importance:
Prevents a leak of cooldown entries. Not observable by a bot (see "Not automated").

Related code:
- `src/main/java/net/okocraft/creativeserverpermission/Main.java`

### CB-006: Plugin enables

Description:
The plugin enables with its hard dependencies Plan and LuckPerms and registers its listener.

Importance:
Nothing works otherwise.

Related code:
- `src/main/java/net/okocraft/creativeserverpermission/Main.java`
- `src/main/resources/plugin.yml`

### CB-008: Configurable servers

Description:
`plugins/CreativeServerPermission/config.yml` (a default resource, created only when missing and never overwritten) has `playtime-servers`, a list of Plan server names. Names are matched exactly. The plugin's own server and proxies never count, whatever is listed; an empty or missing list counts every other Plan server. At startup the names are checked against Plan once and a warning is logged for each name that Plan does not know, and for each name that only refers to this server or a proxy. A `playtime-servers` that is present but not a list of non-blank text names (including an empty value) is an error: the plugin logs it and disables itself. The file is read once when the plugin enables; there is no reload (the plugin has no command; restart the server).

Importance:
It lets administrators choose which servers' playtime earns the creative server.

Related code:
- `src/main/java/net/okocraft/creativeserverpermission/Main.java`
- `src/main/java/net/okocraft/creativeserverpermission/PluginConfig.java`
- `src/main/resources/config.yml`

### CB-007: Message localization

Description:
The plugin loads English and Japanese messages at enable, creates or completes the language files in its data folder without overwriting administrator edits, registers one translation source with Adventure and removes it on disable.

Importance:
Players read the hint in their own language, and administrators can change the wording.

Related code:
- `src/main/java/net/okocraft/creativeserverpermission/Messages.java`
- `src/main/java/net/okocraft/creativeserverpermission/Main.java`
- `src/main/resources/languages/ja.properties`

## Platform Dependency Points

### DP-001: LuckPerms permission and node API

Platform:
LuckPerms | Bukkit API

Usage:
`Player#hasPermission` resolves `group.default_creative` through LuckPerms; the promotion adds an inheritance node with context `server=creative` through `UserManager` and saves the user. The node only applies where LuckPerms' `server` context is `creative`.

Affected behaviors:
- CB-001
- CB-002
- CB-003

Regression risks:
- Node or context API changes; permission resolution changes; the undeclared node's default (op) changes.

Related code:
- `src/main/java/net/okocraft/creativeserverpermission/Main.java`

### DP-002: Plan query API

Platform:
Plan

Usage:
`QueryService#query` with one SQL statement over `plan_sessions`, `plan_users` and `plan_servers` (session length minus `afk_time` per non-proxy server; the counted servers are chosen by name in Java, `QueryService#getServerUUID` is always left out) and one over `plan_servers` for the check of the configured names, because `CommonQueries#fetchPlaytime` cannot exclude AFK time and runs one query per server. That schema is internal to Plan (pinned in `e2e/e2e.config.json`).

Affected behaviors:
- CB-001
- CB-008

Regression risks:
- Plan API or database changes (table or column names); sessions no longer counted as before; an unavailable Plan.

Related code:
- `src/main/java/net/okocraft/creativeserverpermission/Main.java`

### DP-003: Paper player events

Platform:
Paper | Bukkit API

Usage:
`PlayerJoinEvent`, `PlayerQuitEvent`, `PlayerInteractEvent`, `BlockBreakEvent`, `BlockPlaceEvent` (the three hint handlers run at `MONITOR` and ignore cancelled events), and the async scheduler for the Plan query.

Affected behaviors:
- CB-001
- CB-003
- CB-004
- CB-005

Regression risks:
- Event delivery or firing order changes.

Related code:
- `src/main/java/net/okocraft/creativeserverpermission/Main.java`

### DP-004: Adventure messages

Platform:
Paper | Adventure

Usage:
`Player#sendMessage(ComponentLike)` with a translatable component, rendered through `GlobalTranslator` in the client's locale; the red colour comes from the MiniMessage translation.

Affected behaviors:
- CB-003
- CB-007

Regression risks:
- The component is no longer delivered or loses its colour.

Related code:
- `src/main/java/net/okocraft/creativeserverpermission/Main.java`

## Baseline Smoke Tests

The Baseline Smoke Tests are automated in [`e2e/`](e2e), one scenario file per plan item (`OP-000`, `BT-001` to `BT-013`, without `BT-003`, which is a unit test). They run on a real Paper server with bots: build the plugin with `./gradlew build`, then run `paper-e2e run` in `e2e/` (the version of `paper-e2e` is pinned in `e2e/e2e.config.json`), or start the `E2E` workflow. Differences from a manual test:

- Players are non-operators and permissions are set through LuckPerms; the only operator is Olga in `BT-006`, as the subject of the "operators are skipped" case.
- Plan playtime is seeded into Plan's database while the server is stopped (on the creative server's own row, the "main" server, another server and a proxy row, with AFK time); the scenarios read the sums back. Plan's web server and geolocation are switched off in the test configuration (the web server port is shared by every server on the machine).
- The hint is triggered by a left or right click on the floor block under the bot (a swing into the air is a cancelled interaction for Paper and is not hinted); a bot's `dig` triggers the break. Another plugin's cancellation is made by the helper plugin's `e2ecancel`.
- The language of a bot is its client locale; the default `en_US` is used by every scenario except `BT-009`.
- `BT-004` and `BT-006` set LuckPerms' `server` context to `creative`, as on the creative server; `BT-005` keeps the default.
- LuckPerms' `lp user <name> parent info` is the observation for promotion.

### OP-000: CreativeServerPermission enables

Purpose:
Verify that the plugin enables on the current Paper runtime together with LuckPerms and Plan.

Pass criteria:
- The server log shows CreativeServerPermission enabled once.
- LuckPerms and Plan are enabled.
- No error or exception mentions the plugin.

Covers:
- CB-006

### BT-001: A player without the permission is hinted on interaction; a player with it is not

Purpose:
Verify the hint against the real LuckPerms states: default, granted, explicitly denied, unset again.

Setup:
1. Bots Alice (no grant), Bob (`group.default_creative` true), Carol (false), all non-operators.

Operation:
1. All three left-click the floor block.
2. After the cooldown, all three right-click it.
3. Bob's grant is removed and he left-clicks again.

Pass criteria:
- Alice and Carol (whose denial is confirmed) receive exactly one hint per left-click step and per right-click step.
- The hint is red.
- Bob receives no hint while Alice's hint arrives.
- After the grant is removed, Bob is hinted.

Covers:
- CB-003
- DP-001
- DP-003
- DP-004

### BT-002: Breaking a block hints a player without the permission, and not one with it

Purpose:
Verify the hint on a real block break.

Setup:
1. Bots Alice (no grant) and Bob (granted) in creative mode, each next to a stone block.

Operation:
1. Both break their block.

Pass criteria:
- Both blocks are broken (the plugin restricts nothing).
- Alice receives the hint once; Bob receives none.

Covers:
- CB-003

Notes:
The hint of a break comes from the interaction event that starts the dig; this scenario does not show that `onBlockBreak` itself sends one (see "Not automated").

### BT-004: A player with a day of playtime is promoted on join and then no longer hinted

Purpose:
Verify the promotion, the cross-server sum and the exact boundary, and its consequence.

Setup:
1. LuckPerms server context `creative`; group `default_creative`.
2. Plan data (all on servers other than the creative server's own): Eve half a day on each of two servers; Fay half a day plus half a day less 1 ms; Gus none; Hal like Eve and a plain grant of `group.default_creative` made before.

Operation:
1. Eve, Fay, Gus and Hal join; their LuckPerms parents are read.
2. All four left-click the floor block.

Pass criteria:
- Eve has `default_creative` with the `server=creative` context; Fay and Gus have not.
- Hal has no creative-context entry.
- Fay and Gus are hinted; Eve and Hal are not.

Covers:
- CB-001
- CB-002
- CB-003
- DP-001
- DP-002

### BT-005: On a server whose context is not `creative`, the promotion is added once and not duplicated on rejoin

Purpose:
Verify that promotion happens with the default LuckPerms server context too, and that rejoining adds no second entry.

Setup:
1. Default LuckPerms server context; Plan data: Ivy one day on the main server.

Operation:
1. Ivy joins and is read; she quits, joins again and is read.

Pass criteria:
- After each join Ivy has exactly one creative-context entry.

Covers:
- CB-001
- DP-001

### BT-006: Operators are neither hinted nor promoted

Purpose:
Record the platform default the plugin relies on: an undeclared permission defaults to op.

Setup:
1. Olga is an operator with one day of Plan playtime on the main server; Pam is a non-operator with the same; Quinn has no playtime.

Operation:
1. All three join and left-click the floor block.

Pass criteria:
- Pam is promoted; Olga is not.
- Quinn is hinted; Olga is not.

Notes:
This documents the platform default (an undeclared permission defaults to op), not a rule the plugin states; a deliberate change that promotes or hints operators is not a regression of the plugin's purpose.

Covers:
- CB-002
- CB-003

### BT-007: No hint is sent for an interaction another plugin has cancelled

Purpose:
Verify that the hint respects another plugin's cancellation.

Setup:
1. Alice without a grant, non-operator.

Operation:
1. Alice left-clicks the floor block.
2. After the cooldown, the helper plugin cancels every `PlayerInteractEvent` and Alice left-clicks the floor again.

Pass criteria:
- The first click hints Alice.
- The second click is cancelled (the helper logs it) and Alice receives no hint.

Covers:
- CB-003

Notes:
`onBlockBreak` and `onBlockPlace` carry the same `ignoreCancelled` flag; they are not observable apart from the interaction event (see "Not automated").

### BT-008: Only active time on the main server counts towards the day

Purpose:
Verify what the playtime sum includes.

Setup:
1. LuckPerms server context `creative`.
2. Plan data: Nan one day on the creative server's own row only; Opal one day on the main server with one hour AFK; Pia one day and one hour on the main server with one hour AFK; Rex one day on a proxy row; Sue twelve hours on the main server and one day on the creative server's row.

Operation:
1. All five join; their LuckPerms parents are read.

Pass criteria:
- Pia (exactly one active day) has `default_creative` with the `server=creative` context.
- Nan, Opal, Rex and Sue have not.
- The plugin created the default `config.yml` with an empty `playtime-servers` (the empty list is the "every server but the creative one" behaviour; so do `BT-004`, `BT-005` and `BT-006`, which seed several servers and use the default file).

Covers:
- CB-001
- CB-002
- CB-008
- DP-002

### BT-009: The hint is shown in the language of the player's client

Purpose:
Verify the message localization.

Setup:
1. Bots Jun (`ja_JP`), Kim (`en_US`), Lee (`fr_FR`), Max (`de_DE`), no grants.
2. An administrator's `languages/fr.properties` is in the plugin's data folder before the server starts.

Operation:
1. All four left-click the floor block.
2. The language files in the plugin's data folder are read.

Pass criteria:
- Jun receives the Japanese text, Kim the English default, Lee the French administrator text, Max the English fallback; the Japanese and English hints are red.
- `en.properties` and `ja.properties` were created with the key; `fr.properties` is unchanged.

Covers:
- CB-003
- CB-007
- DP-004

### BT-010: A failing Plan does not break the join

Purpose:
Verify the error handling around the Plan query.

Setup:
1. The server runs with Plan; Plan's `plan_sessions` table is renamed before Zed joins, so the query fails (the server is discarded after the scenario).

Operation:
1. Zed joins; the server log is read.
2. Zed left-clicks the floor block.

Pass criteria:
- The plugin logs that it could not check Zed's play time.
- No `Could not pass event`, task exception or uncaught-exception line appears.
- Zed is in the world and is hinted.

Covers:
- CB-001
- CB-003
- DP-002

### BT-011: Only the Plan servers named in the configuration count towards the day

Purpose:
Verify the selection by name, the sum over the listed servers only, the warning for an unknown name, and that an existing `config.yml` is kept.

Setup:
1. LuckPerms server context `creative`; `config.yml` is the administrator's `playtime-servers: [main, ghost]`, in place when the server restarts after the seeding.
2. Plan data: Ann one day on `main`; Bob one day on `other` (not listed); Cyd half a day on `main` and half a day on `other`.

Operation:
1. The server log is read after the restart.
2. Ann, Bob and Cyd join; their LuckPerms parents are read; `config.yml` is read.

Pass criteria:
- Exactly one warning is logged, naming `ghost` (Plan does not know it), none naming `main`.
- Ann has `default_creative` with the `server=creative` context; Bob and Cyd have not.
- `config.yml` is the file the administrator wrote.

Covers:
- CB-001
- CB-008
- DP-002

### BT-012: A listed name of the creative server itself or of a proxy never counts, and is warned about

Purpose:
Verify that the plugin's own server and proxies stay excluded when listed, and that the administrator is told.

Setup:
1. LuckPerms server context `creative`; `playtime-servers: [main, Plan, proxy]` (`Plan` is Plan's default name of the creative server itself).
2. Plan data: Zoe one day on `main`; Vic one day on the creative server's own row; Wes one day on the proxy row.

Operation:
1. The server log is read after the restart.
2. Zoe, Vic and Wes join; their LuckPerms parents are read.

Pass criteria:
- Exactly two warnings are logged, one naming `Plan`, one naming `proxy`; none naming `main`.
- Zoe has `default_creative` with the `server=creative` context; Vic and Wes have not.

Covers:
- CB-002
- CB-008

### BT-013: An invalid config.yml disables the plugin with an error naming the setting

Purpose:
Verify that an invalid configuration fails closed.

Setup:
1. `config.yml` has `playtime-servers: ["main", ""]` (a blank name).

Operation:
1. The server log is read after the start.

Pass criteria:
- The plugin logs `Invalid config.yml` with the cause that `playtime-servers` must be a list of non-blank text names.
- The plugin is disabled.

Covers:
- CB-008

## Verified by unit tests

- Hint rate limit (CB-004, formerly `BT-003`): one message per player and 500 ms window, the window per player, its last millisecond, and the cleanup on quit (CB-005) (`MessageCooldownTest`).
- The validation of `config.yml` (the names listed, an empty list or a missing key counting every server, errors naming the setting) is also checked without a server (`PluginConfigTest`); `BT-013` keeps the check that the plugin is disabled.

## Not automated

- Cooldown cleanup on quit (CB-005): a rejoin takes seconds, longer than the 500 ms cooldown, so a missing cleanup is not observable.
- `onBlockBreak` and `onBlockPlace` as handlers of their own (and their `ignoreCancelled` flag): the interaction event of the same action sends the hint first and starts the cooldown; a survival dig also fires repeated interaction events, so a completion hint cannot be told apart. A bot's block placement also changes nothing on the server in this harness.
- `Action.PHYSICAL` triggers (pressure plates): bots do not walk.
- Failures of LuckPerms, a missing LuckPerms user, a Plan without a server UUID: not provokable. A failing Plan query is covered by `BT-010`.
- Proxy networks: Plan's own bookkeeping of proxy sessions is not reproduced; only that a proxy row's time is not counted (`BT-008`).
- Reload of `config.yml` (the plugin has none, by design: the file is read once at enable and the configuration is an immutable snapshot) and malformed YAML syntax (the same error path as `BT-013`, from Configurate).
- Case-sensitivity of the names: the match is `String#equals` in Java; not tested separately.
- Message reload (the plugin has none) and removal of the translation source on disable: not observable.

## Known limitations / accepted

- On a server whose LuckPerms `server` context is not `creative`, a promoted player is still hinted (the node only applies in the `creative` context) and every join repeats the Plan query. Accepted: the plugin is installed only on the creative server. `BT-005` records that the promotion is still added once.
- Interactions with no block (a click into the air) are not hinted, because Paper marks them as cancelled.
- The promotion is applied a moment after the join (asynchronously), so a player who acts within that moment can still be hinted once.

## Maintenance Rules

Update this file when:

- A Core Behavior is added, removed, or changed.
- The way the plugin depends on LuckPerms, Plan or Paper changes, or Plan's database schema changes.
- A new regression is discovered, or a baseline test proves unstable or redundant.

## Environment notes

- Every scenario starts a fresh server, and Plan downloads its SQLite driver on each start; the E2E run needs network access for that and for the pinned Plan jar.
