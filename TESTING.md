# Game Test Guidelines

## Scope

These tests verify that CreativeServerPermission works on a real Paper server together with LuckPerms and Plan: the hint shown to players who lack `group.default_creative`, its per-player rate limit, and the promotion of players with at least one day of Plan playtime when they join.

A passing result means:

- A player without `group.default_creative` is told, in red, to play on the main server for a day when they interact with or break a block; a player with the permission is not.
- The hint is sent at most once per 500 ms per player.
- A player with 24 hours of Plan playtime (summed over servers) gets the `server=creative` group node on join; a player with one millisecond less, or none, does not.
- Operators are neither hinted nor promoted (Bukkit's default for the undeclared node).

Not covered: see "Not automated" below. The plugin has no unit tests; everything here relies on real LuckPerms, Plan and Paper behavior.

Plan playtime is seeded directly into Plan's SQLite database (`plan_servers`, `plan_users`, `plan_sessions`) while the server is stopped. That schema is internal to Plan (pinned by sha256 in `e2e/e2e.config.json`); a Plan upgrade can require adapting `e2e/support.ts`.

## Core Behaviors

### CB-001: Promotion on join

Description:
On `PlayerJoinEvent`, a player who does not have `group.default_creative` and whose Plan playtime summed over all servers is at least 24 hours receives the node `group.default_creative` with context `server=creative`, and the user is saved.

Importance:
This is how players earn access to the creative server.

Related code:
- `src/main/java/net/okocraft/creativeserverpermission/Main.java`

### CB-002: Join without promotion

Description:
A player who already has `group.default_creative` (or is an operator, because the node is not declared and defaults to op) is not promoted; a player below 24 hours or without Plan data is not promoted.

Importance:
Promoting too early or twice would grant creative access wrongly or pile up duplicate nodes.

Related code:
- `src/main/java/net/okocraft/creativeserverpermission/Main.java`

### CB-003: Hint to players without the permission

Description:
A player without `group.default_creative` who breaks or places a block or triggers `PlayerInteractEvent` receives a red Japanese message asking them to play on the main server for a day first. Players with the permission receive nothing. The plugin itself restricts nothing.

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
`QueryService` / `CommonQueries#fetchServerUUIDs` and `fetchPlaytime` give the playtime summed over servers.

Affected behaviors:
- CB-001

Regression risks:
- Plan API or database changes; sessions no longer counted as before.

Related code:
- `src/main/java/net/okocraft/creativeserverpermission/Main.java`

### DP-003: Paper player events

Platform:
Paper | Bukkit API

Usage:
`PlayerJoinEvent`, `PlayerQuitEvent`, `PlayerInteractEvent`, `BlockBreakEvent`, `BlockPlaceEvent`.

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
`Player#sendMessage(Component)` with red text.

Affected behaviors:
- CB-003

Regression risks:
- The component is no longer delivered or loses its colour.

Related code:
- `src/main/java/net/okocraft/creativeserverpermission/Main.java`

## Baseline Smoke Tests

The Baseline Smoke Tests are automated in [`e2e/`](e2e), one scenario file per plan item (`OP-000`, `BT-001` to `BT-006`). They run on a real Paper server with bots: build the plugin with `./gradlew build`, then run `paper-e2e run` in `e2e/` (the version of `paper-e2e` is pinned in `e2e/e2e.config.json`), or start the `E2E` workflow. Differences from a manual test:

- Players are non-operators and permissions are set through LuckPerms; the only operator is Olga in `BT-006`, as the subject of the "operators are skipped" case.
- Plan playtime is seeded into Plan's database while the server is stopped; the scenarios read the sums back. Plan's web server and geolocation are switched off in the test configuration (the web server port is shared by every server on the machine).
- The hint is triggered by an arm swing into the air or a click on the floor; a bot's `dig` triggers the break.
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
1. All three swing an arm into the air.
2. After the cooldown, all three click the floor.
3. Bob's grant is removed and he swings again.

Pass criteria:
- Alice and Carol (whose denial is confirmed) receive exactly one hint per swing step and per click step.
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

### BT-003: The hint is rate limited per player

Purpose:
Verify the 500 ms window, per player.

Setup:
1. Bots Alice and Bob without grants.

Operation:
1. Alice swings four times, 50 ms apart; Bob swings once in between.
2. 700 ms after her first hint Alice swings again.

Pass criteria:
- Alice receives exactly one hint for the burst.
- Bob receives his own hint while Alice's window runs.
- Alice receives exactly one more hint for the later swing.

Covers:
- CB-004

### BT-004: A player with a day of playtime is promoted on join and then no longer hinted

Purpose:
Verify the promotion, the cross-server sum and the exact boundary, and its consequence.

Setup:
1. LuckPerms server context `creative`; group `default_creative`.
2. Plan data: Eve half a day on each of two servers; Fay half a day plus half a day less 1 ms; Gus none; Hal like Eve and a plain grant of `group.default_creative` made before.

Operation:
1. Eve, Fay, Gus and Hal join; their LuckPerms parents are read.
2. All four swing an arm into the air.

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
1. Default LuckPerms server context; Plan data: Ivy one day.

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
1. Olga is an operator with one day of Plan playtime; Pam is a non-operator with the same; Quinn has no playtime.

Operation:
1. All three join and swing an arm into the air.

Pass criteria:
- Pam is promoted; Olga is not.
- Quinn is hinted; Olga is not.

Notes:
This documents the platform default (an undeclared permission defaults to op), not a rule the plugin states; a deliberate change that promotes or hints operators is not a regression of the plugin's purpose.

Covers:
- CB-002
- CB-003

## Not automated

- Cooldown cleanup on quit (CB-005): a rejoin takes seconds, longer than the 500 ms cooldown, so a missing cleanup is not observable.
- `onBlockBreak` and `onBlockPlace` as handlers of their own: the interaction event of the same action sends the hint first and starts the cooldown; a survival dig also fires repeated interaction events, so a completion hint cannot be told apart. A bot's block placement also changes nothing on the server in this harness.
- `Action.PHYSICAL` triggers (pressure plates): bots do not walk.
- Failures of Plan or LuckPerms, a missing LuckPerms user: not provokable.

## Held cases (suspected bugs)

These are not automated: a check would either conform to the behavior or cannot be observed.

- Blocking Plan database queries and an unawaited `saveUser` run on the main thread inside `PlayerJoinEvent` (`Main.java:89`, `:98`); there is no error handling around the Plan calls, so an unavailable Plan makes every join log "Could not pass event". Expected: queries off the tick thread, errors handled.
- The hint is also sent when another plugin has cancelled the event (no `ignoreCancelled`, `Main.java:44-57`). Unsure whether intended; not asserted either way.
- The playtime sum includes the creative server itself and AFK time, while the message asks for time on "the main server" (`Main.java:34-42`, `:75`). Unsure whether intended.
- The message is hard-coded in Japanese in the logic (`Main.java:75`), against the OKOCRAFT message guideline (English and Japanese, text outside logic).
- On a server whose LuckPerms context is not `creative`, a promoted player is still hinted and every join repeats the Plan query and `saveUser` (seen while writing `BT-005`; deliberately not asserted).

## Maintenance Rules

Update this file when:

- A Core Behavior is added, removed, or changed.
- The way the plugin depends on LuckPerms, Plan or Paper changes, or Plan's database schema changes.
- A new regression is discovered, or a baseline test proves unstable or redundant.

## Environment notes

- Every scenario starts a fresh server, and Plan downloads its SQLite driver on each start; the E2E run needs network access for that and for the pinned Plan jar.
