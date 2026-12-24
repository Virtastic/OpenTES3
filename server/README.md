# openmw-mp

Multiplayer server for OpenTES3. Two processes come out of one build: the **world
server** (`dist/server.mjs`) validates and relays play, enforces the session rules in
[PROTOCOL.md](PROTOCOL.md), persists accounts and world state, and supervises a **sim
peer** — a headless OpenMW that holds cell authority and is the only thing simulating
NPCs (mandatory since 1.1.0; the server refuses to boot without a peer binary and usable
game data). The **gateway** (`dist/gateway.mjs`) fronts ONE public world process (`vvardenfell`,
OT3-28; `src/gateway/worlds.ts`): it starts it at boot, restarts it on a crash, and serves
login, the directory, the dashboard and single player's data through a single port. There
are no private/party worlds any more.
It ships **no game data** — operators supply their own (see
[`../README.md`](../README.md#running-the-world-v2)).

## Dev quickstart

```sh
cd server
npm install
npm run dev        # tsx watch src/main.ts (data in ./devdata, port 8080)
npm test           # typecheck + node:test suite (real ws clients on ephemeral ports)
npm run build      # bundle -> dist/server.mjs
npm start          # node dist/server.mjs
```

`npm run lser-dump -- <file.bin>` pretty-prints an LSER blob as JSON.

## CLI

```
node dist/server.mjs  [--data <dir>] [--shared <dir>] [--port <n>] [--delete-account <name>]
node dist/gateway.mjs [--worlds <dir>] [--shared <dir>] [--port <n>] [--base-port <n>]
```

- `--data` — world data directory. Default: `/data` when it exists (container), else
  `./devdata`.
- `--shared` — directory for state shared across worlds (accounts, identities, friends,
  bans, `gamedata/`, `vanilla-manifest.json`). Defaults to the data dir itself for a
  single-world server.
- `--port` — HTTP+WS port. Default `8080`. The world server's WS endpoint is `/ws`;
  `/healthz` and `/status` are plain HTTP on the same port. The gateway serves
  `/worlds`, `/auth/*`, `/locker/*`, `/saves*` and splices `/w/<worldId>` WebSocket
  upgrades to the right world; world ports (`--base-port` upward) never leave the
  machine.
- Front page (OT3-293): when the player app is mounted (`/client`, or `OMW_CLIENT`), both
  programs serve `/` as the single-player chooser (`play/launcher.html` in chooser mode,
  `net/client-routes.ts` `chooserRoute`), `/play` as the sign-in page and `/join` as the
  launcher in door mode; `/launcher.html` redirects to `/`. With `[setup] singlePlayer =
  false`, or no player app (the production gateway image, behind the engine container's
  Caddy, which serves `/` itself), `/` stays the sign-in page and `/launcher.html` goes to
  `/join`. Single player needs nothing from this server except, for the hosted copy, `/mwdata*`
  for a verified owner; it keeps working while the gateway restarts. Retail data is never
  served to an anonymous or unverified visitor (`test/singleplayer.test.ts`).
- `--delete-account <name>` — erase an account and its data, then exit (see
  [PRIVACY.md](PRIVACY.md)).

Metrics: `GET /metrics` serves the Prometheus text format, gated on
`Authorization: Bearer <[metrics] token>`. It is off by default and answers `404` (not
`401`) while disabled or tokenless, so the endpoint is invisible until an operator turns it
on. `/status` is unaffected: still public, still unauthenticated.

Economy and provenance series (observe only, nothing is refused by them):
- `omwmp_gold_in_total{source}` / `omwmp_gold_out_total{source}` and `omwmp_item_top_movers`
  (OT3-189): where gold enters and leaves, and which items are gained fastest.
- `omwmp_item_increase_total{result,source}` (OT3-278, `src/core/itemsource.ts`,
  `[limits] itemSourceCheck`): every count increase a `PlayerInventory` shows, matched against
  what the server saw within ~30 s before / 10 s after. `result` is `explained` (source = the
  credit: `pickup`, `container`, `trade`, `staff`, `reward`, `quest`, `script`, or a benign class:
  `baseline`, `chargen`, `bound`, `crafted`, `gold_<hint>`), `unobservable-source-likely`
  (`purchase_gold_fell`, `purchase_purse_rose`) or `unexplained` (`none`). Each unexplained one
  also logs `item.unexplained_increase` (character id, item, delta, cell, last credits; rate
  limited) and adds to the character's `itemSource` tally on `GET /admin/api/accounts`;
  `GET /admin/api/itemsources` lists the worst characters.

Signals: `SIGTERM`/`SIGINT` = graceful shutdown (every session gets
`SessionDisconnect SHUTDOWN`, accounts are flushed); `SIGUSR1` = flush accounts now.

## Data dir layout

```
<dataDir>/
  config.toml            # optional operator overrides (deep-merged over config.default.toml)
  accounts/<name>.json   # one file per account (lower-cased name), written atomically
  players/<name>.json    # M2 player snapshot (appearance/equipment/inventory/stats/spells/position)
  world/global.json      # M3 netId ceiling + M4 kill tally + M6 shared journal/globals/factions
  world/cells/<enc>.json # M3 per-cell delta docs (placed/deleted/moved/locks/doors/containers),
                         # filename = encodeURIComponent(cellKey)
  logs/chat-YYYY-MM-DD.jsonl  # A4 durable chat log, one JSON object per line, rotated daily
  reports/<ts>-<reporter>.json # report inbox, filed from the social panel (reporter, target + cell, reason, context)
  identities/<sha256>.json    # Phase B SSO: (issuer, subject) -> account, one file per link

```

Player docs are write-behind: flushed on cell change, level-up, equipment change (10 s
debounce), logout, `SIGTERM`/`SIGUSR1`, and a 45 s sweep. Position coordinates are pulled
from the live pose at flush time (move frames never trigger writes).

To seed an admin: register in-game, stop the server (or it flushes within 30 s), edit
the account JSON's `"rank"` to `1` and restart or relog. `"banned": true` blocks login.

## Quest/phase tables (build step)

`tools/scan-quests.mjs` reads a load order's DIAL/INFO, SCPT, SSCR, GLOB, CELL/REFR and
scripted-object records. It follows `StartScript` calls transitively, from dialogue results and
from other scripts, and writes the tables below plus a report:

| file | contents |
|---|---|
| `phase-cells.json` | per cell: the quest stages (`quest:index`) whose effects touch a ref in it, or the cell itself |
| `phase-quests.json` | per quest: name, kind (faction/main/side), eligibility (givers, factions, min rank, prerequisite journal and global conditions), stages, branches (finishing stages) |
| `phase-stages.json` | per stage: journal text, finished flag, effects (`op`, `ref`, `args`, `source`, `via` = the StartScript chain) |
| `script-classes.json` | per script: startup / global / targeted / local, started by, stopped by, attached to |
| `phase-refs.json` | OT3-264: per cell, the PHASE-RELEVANT placed refs (`c:<refnum>:<content file>` -> `id`, `ops`, `stages`, `home` when the cell is a move destination); every ref not listed stays one shared copy |
| `phase-ref-effects.json` | OT3-264: quest-reachable ref effects (`op`, `cmd`, `target` id or `player` + `character`, `args`, `source`, `via`, `site`, `when` = journal gates, `implicit`, `unresolved`) per stage in `stages`, and those no stage reaches in `unattributed` |
| `phase-scan-report.json` | StartScript call and target counts, unresolved targets, cycles; `refEffects`: counts per op, phase-relevant refs/cells, refs per cell, unresolved by reason, and the counts under each quest-reachable definition (see `refEffects()` in the tool) |

Both images (`Dockerfile` and `Dockerfile.simpeer`) run the scanner in a `phase-tables` stage
and copy the result to `/app/phase-tables`. Game data cannot go in the repo or in the build
context, so it comes in as a named build context:

    docker build --build-context mwdata="/path/to/Data Files" -t openmw-mp .

The load order is Morrowind.esm, Tribunal.esm, Bloodmoon.esm, then the other `.esm` files,
then the `.esp` files, each group by name. If no data is given, or the directory has no `.esm`,
the step writes no tables and the build still succeeds. If data is present and the scan fails,
the build fails. To run the scanner by hand:

    node tools/scan-quests.mjs --out-dir out/ --data-dir "/path/to/Data Files"
    node tools/scan-quests.mjs --out-dir out/ Morrowind.esm Tribunal.esm Bloodmoon.esm

The scan is static and text-level: it is a starting table to spot-check in game, not a proof
of what the engine will do. Unresolved StartScript targets and cycles are reported, never fatal.

## Config reference

Defaults live in [`config.default.toml`](config.default.toml); an operator
`<dataDir>/config.toml` overrides per-key (tables merge, scalars/arrays replace).
Note `plugins` is a top-level key — in an override file it must appear **before** any
`[table]` header.

| key | default | meaning |
|---|---|---|
| `plugins` | `["motd", "respawn", "death-penalty", "pvp", "sharing", "cell-reset", "admin", "bounty-board", "festivals", "world-events", "strongholds"]` | built-in plugins to load, in order |
| `[sharing] map` | `true` | shared explored map (M7). Journal, quest globals, factions and crime are per character (OT3-51/113); the old `journal/questVars/factions/crime` keys are ignored with a warning |
| `[sharing] regressAllowlist` | `[]` | quest ids allowed to move backwards; everything else is monotonic-max |
| `[rules] respawnCellKey/X/Y/Z` | `""`, `0,0,0` | where the respawn plugin sends the dead; empty = see the comment in config.default.toml (temple town / where you fell) |
| `[rules] deathPenalty` | `"none"` | death-penalty plugin mode (`"none"` = no-op seed) |
| `[rules] pvp` | `false` | `false` → the pvp plugin drops player-targeted combat hits (actor targets unaffected) |
| `[rules] difficulty` | `0` | surfaced in `SessionWelcome.flags`; applied client-side by the victim |
| `[limits] maxHitDamage` | `1000` | sanity bound on relayed damage / effect magnitudes (not balance) |
| `[server] name` | `"OpenTES3 server"` | shown in `SessionHelloOk` and `/status` |
| `[server] motd` | `"Welcome."` | sent in `SessionWelcome` + as a server chat line on join |
| `[server] maxPlayers` | `256` | judged at the login: a dropped player's place is kept 2 minutes, everybody else waits in line in the order they came (`src/core/worldline.ts`); an unmeasured guess, replaced by `measuredCapacityPerRegion` x regions when that is set (OT3-139) |
| `[server] password` | `""` | the sim peer's credential only (checked for system peers, never for players); empty = generated into `<dataDir>/peer-password` on first start |
| `[login] allowRegistration` | `true` | `false` refuses `SessionRegister` |
| `[login] requireInvite` | `false` | `true`: a NEW account needs the invite code once (SSO sign-up, `SessionRegister`); the server generates the code (OT3-700) |
| `[login] inviteCode` | `""` | generated, never typed: written to `config.dashboard.toml`; owners read and rotate it on the dashboard |
| `[content] serveToInvited` | `false` | `true`: an account that redeemed the invite code reads `/mwdata` without uploading its ESMs |
| `[content] serveToAll` | `false` | `true`: EVERY signed-in account reads `/mwdata` without uploading its ESMs, invited or not (OT3-1011, the open beta: no invite, no upload). Its own switch, never implied by `requireInvite = false`; the upload stays available, never required. The config check WARNs on open sign-up (`allowRegistration` on, `requireInvite` off) without it, since a new account is never marked invited. `/auth/providers` advertises the grant as `hostedFiles` (`all` \| `invited` \| `none`) so the front door and the launcher say the right thing |
| `[login] resumeWindowSec` | `300` | how long a dropped player can resume in place without logging in again (`core/resume.ts`) |
| `[content] enforce` | `"names"` | `"names"` \| `"strict"` (also compares per-file sha256 against the server's own files) \| `"off"` |
| `[engine] enforce` | `"warn"` | engineHash mismatch: `"warn"` logs, `"refuse"` -> `BAD_ENGINE`, `"off"` skips |
| `[limits] msgsPerSec` | `60` | per-session message token bucket (burst = one second) |
| `[limits] moveMsgsPerSec` | `40` | separate budget for the player's own `PlayerMove` frames; over it, frames are dropped (not a kick) |
| `[limits] actorMoveMsgsPerSec` | `60` | own budget for the cell authority holder's `ActorMoveBatch` stream; over it, frames are dropped |
| `[limits] bytesPerSec` | `65536` | per-session byte token bucket |
| `[limits] maxBufferedBytes` | `262144` | outbound queue soft limit; over it, movement/actor frames to that client are dropped |
| `[limits] maxBufferedBytesHard` | `1048576` | outbound queue hard ceiling; over it the session is disconnected (`RATE`) |
| `[limits] maxConnsPerIp` | `8` | further connections refused (`RATE`) |
| `[limits] maxMsgBytes` | `262144` | ws `maxPayload` |
| `[limits] helloTimeoutMs` | `45000` | `SessionHello` deadline (generous: the client can only send it on a Lua tick, which stalls while the engine streams/loads a retail world) |
| `[limits] loginPerMinPerIp` | `5` | auth attempts per IP per minute |
| `[moderation] chatLog` | `true` | write chat to `logs/chat-YYYY-MM-DD.jsonl` |
| `[moderation] retentionDays` | `14` | days of chat logs and reports kept (pruned at boot and on day rollover) |
| `[moderation] contextLines` | `20` | recent chat lines attached to each report |

Moderation: players report from the social panel (any player), which files a report with
the target's current cell and the last `contextLines` chat lines; `reports [n]` and
`chatlog <player> [minutes]` are rank-1 commands on the dashboard's console, the one
entry point every operator command has (`Admin.exec`). There are no typed `/slash`
commands. Chat logs and reports are **personal data** — see [PRIVACY.md](PRIVACY.md).

Content policy: the sim peer runs the server's own game data, and once it reports its content
list that list is pinned as the world's canonical manifest (exact name+size+order; `strict`
adds sha256 from the server's files) and never adopted from a client (`core/manifest.ts`
setAuthoritative). The old adopt-first rule (the first player's manifest wins until the server
empties) only applies before the peer has reported, and in the peer-less test host. The
engine-hash check follows the same pin.

The table above lists the older keys only. Every key, with its default and meaning, is in
[`config.default.toml`](config.default.toml), which is the reference.

### Configuration for the playtest (OT3-304)

[`deploy/config.playtest.example.toml`](../deploy/config.playtest.example.toml) is the overlay
for a human playtest behind the CDN -> edge -> engine -> gateway chain: what must be set
(`[limits] trustedProxies`, `[engine] pin`, SSO-only with the providers' https redirect URIs,
`[locker] hosts` / `publicBase`, `[admin] allowFrom`, `[server] maxPlayers`, a notification
target), the open decisions with a recommended value (revive, sign-up, probation, engine
enforce, kill-effect check), and the defaults to leave alone. Placeholders only.

Check a config before deploying it, through the real loader:

```sh
node dist/tools/check-config.mjs <config.toml | -> [--profile playtest|production] [--phase-tables <dir>] [--json]
# in the shipped image (it has the phase tables in /app/phase-tables):
docker run --rm -i --network none --entrypoint node <PEER_TAG> dist/tools/check-config.mjs - --profile playtest < config.toml
```

It prints every rule (`src/configcheck.ts`) as ERROR / WARN / INFO / OK with the reason, the
code that reads the key and the fix; exit 1 on any ERROR, 2 when the loader refuses the file
(the server would not boot). It never prints a secret. It also flags keys this build does not
read (a typo, or a key from another branch such as `[limits] cureCheck`) and `<PLACEHOLDER>`
values left from the example. `deploy/deploy-compose.sh --config-path <host path>` runs it as
a pre-flight step. At boot the same rules are logged as one `config.profile_check` line (rule
ids only); `OMW_CONFIG_PROFILE=playtest` selects the profile (default `production`). Boot
behaviour does not change.

## Single sign-on (optional)

SSO runs **alongside** account+password — a self-hoster who ignores `[auth]` sees no
change (`allowPasswordLogin = true` by default). Flow: OAuth 2.0 **Authorization Code +
PKCE (S256)**, with the code→token exchange done **on this server** holding the client
secret (a Backend-For-Frontend). The provider's access/refresh/ID tokens never reach the
browser; all it ever gets is a one-time, 60-second login ticket. Accounts are keyed on
`(issuer, subject)`, never on email — email is mutable and providers re-assign it — and no
email scope is requested.

To enable a provider, register an application with it, set the redirect URI to
`https://<your-host>/auth/<provider>/callback` **byte for byte**, and fill in:

```toml
[auth]
allowPasswordLogin = true
returnUrl = "https://<your-game-page>/"   # required as soon as any provider is enabled

[auth.google]
enabled = true
clientId = "…apps.googleusercontent.com"
clientSecret = "…"                         # Google web clients always have one
redirectUri = "https://<your-host>/auth/google/callback"
```

| Provider | Where to register | Notes |
| --- | --- | --- |
| `discord` | discord.com/developers/applications → OAuth2 → Redirects | OAuth 2.0, **not** OIDC: identity comes from `GET /users/@me` over the access token, scope `identify email` |
| `google` | console.cloud.google.com/apis/credentials → OAuth client, type **Web** | OIDC discovery; scope `openid profile email` |

These are the only two providers; an enabled `[auth.<anything else>]` table refuses to boot.

The callback sends the browser back to `returnUrl` with the result in the URL **fragment**
(`#mpticket=…`, `#mperror=<code>`, `#mplink=<provider>`) — a fragment is never logged,
cached, or sent in a `Referer`. A `return` parameter from the caller is ignored on purpose:
this server is not an open redirector. Players can add further providers to one account via
`/auth/link/:provider?session=<sessionToken>`; an identity already owned by someone else is
refused. Linked identities are **personal data** — see [PRIVACY.md](PRIVACY.md).

## Mods you install run for every player (read before installing a Lua mod)

A mod installed from the dashboard loads in every player's browser and on the sim peer. An
**OpenMW Lua mod** (one that ships a `.omwscripts` file) runs its scripts there unreviewed,
beside the multiplayer scripts: it can break multiplayer controls or UI, and an untrusted one
runs arbitrary (sandboxed) Lua for every visitor. Review a Lua mod before enabling it on a
public world. `[mods] allowLua = false` leaves every mod's `.omwscripts` out of the load order
(the default, `true`, is the old behaviour). Redistribution permission for anything you serve
is yours to check. After any mod change, regenerate the quest tables (Mods page, "Regenerate
tables", or `tools/build-tables.sh --content-list`): see [docs/DATA-RELEASE.md](../docs/DATA-RELEASE.md).

## Trust model (read this before opening the port)

The server runs the game itself. The sim peer (a headless OpenMW on the operator's game data)
is mandatory and authoritative for the world: NPCs, their AI, combat against NPCs, loot,
containers, locks and the world's scripts run there, and the server pins the content list
from it. Browsers draw the result and send intents. What a client still owns:

- **Its own position** (`[limits] clientAuthority = true`, since 2026-10-22): the client says
  where its character is; the server checks the speed over a 200 ms window, refuses an
  impossible move with a correction, and the peer places the avatar where the client put it.
  A modified client can therefore move anywhere that passes the speed check.
- **Its own character sheet and inventory** as reported to the server, bounded by sanity checks
  (`[limits] maxHitDamage`, quest monotonicity, quest-effect checks in `observe` mode by
  default: logged, not refused; see docs/WORLD-MODEL.md).
- **Scripts of the client classes**, only if `[sharing] scriptClasses` is turned on (off by
  default in the code; production turns it on once its proof run passed: DECISIONS-V2
  2026-12-01, docs/sp-with-friends/061). Their orders on peer-held NPCs go through the server's
  checks (`core/scriptorders.ts`).

So a modified client cannot invent NPC deaths or loot that the peer did not produce, but it
can cheat on movement within the speed envelope and on its own stats and inventory within the
bounds. `[server] password` does not gate players (it is only the sim peer's credential), so
there is no "friends only" password; treat kick and ban as moderation tools, not as security
boundaries.

## Measured capacity

**Read this first (2026-11-12).** What follows mixes three kinds of number. Keep them apart:

- **Measured, still valid:** the protocol-level soak below (no peer), the broadcaster
  microbenchmark, the OT3-74 Node-only table (on a loaded laptop, indicative), the OT3-280
  frame counts (exact, from fake sockets; the timings next to them are indicative), and the
  client render-LOD per-avatar costs.
- **Measured under contention, not a capacity:** the first peer-in-the-loop table (OT3-74),
  taken at load average 15-38.
- **Not yet measured:** nothing with the sim peer has been measured on an idle machine. The
  OT3-209 procedure (100 players over 20 phased cells) is written down but has never been run,
  and the hub soak has not been re-run since the OT3-280 crowd rule.

`npm run soak -- --bots 24 --minutes 30 --cells 6` (protocol-level bots: movement at the real
15 Hz, chat, cell hops that thrash cell authority, object spawns, combat, journal writes,
record creation, contended rest requests):

- **RSS 168 → 78 MB** over 30 min — the half-run means fall (126 → 77 MB), i.e. memory settles
  rather than creeping. 24 concurrent players sit well inside the 384 MB compose limit.
- 24/24 sessions alive throughout, zero unexpected drops; ping mean 4 ms, max 85 ms.
- Correctness held under that load, not just stability: journal stages stayed monotonic
  (129/129) while every bot raced the same quest and injected stale writes; 98 record ids were
  issued with no collisions; with PvP off, no player-targeted hit was ever delivered.

The soak fails the run on leak, drop, latency, session-count mismatch, or any of those
invariants — it is a gate, not a benchmark.

### Broadcaster cost (one world, spatial index)

Movement relay is the only per-tick O(population) work, so it sets the process ceiling.
Microbenchmark of `MoveBroadcaster.tick()` (66 ms budget per tick), sender-candidates
examined in brackets:

| Population | Spread over a map | All in ONE cell |
| --- | --- | --- |
| 64 | 0.44 ms (474) | 1.70 ms (4 096) |
| 100 | 0.72 ms (780) | 4.84 ms (10 000) |
| 200 | 1.66 ms (2 450) | 20.7 ms (40 000) |

Two things this says, one of which is a limit rather than a win:

- **Spread out, cost is now linear in population, not quadratic.** The cell index means a
  player in Balmora is never compared against one in Ald'ruhn; at N=200 that is 2 450
  comparisons instead of 40 000. This is what makes a single world of hundreds viable.
- **Co-located, the index cannot help, by construction.** If everyone genuinely is visible
  to everyone, there is no comparison to skip — the clustered column IS N². What bounds
  that case is interest culling and LOD (`interestRadius`, `lod*`), not the index.

Even so, 100 players standing in one cell costs ~7% of one broadcaster tick. The server is
comfortable with a single world of 100 **even in the pathological all-in-one-cell case**;
the binding constraint on players-per-cell is the browser client, which must render and
interpolate every avatar. That is what the render-LOD tiers address.

### Node-side capacity, no peer (OT3-74, INDICATIVE)

`bots/soak.ts` against `dist/testhost.mjs` (which has NO sim peer), 1 minute per step, on a
shared laptop at load 5-12 with a dependency compile running (bots and server share the CPU, so
"CPU %" is the server and "bot CPU %" the fleet; do not quote these as production numbers).
Spread = `--bots N --cells N`; hub = `--onecell --layout cluster --bots N`.

| bots | layout | server CPU % | RSS MB | rx KB/s/client | ping max ms | backpressure drops | join ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 25 | spread | 0 | 197 | 0.3 | 1 | 0 | 18 |
| 25 | hub | 4 | 205 | 10.3 | 1 | 0 | 17 |
| 50 | spread | 2 | 210 | 0.3 | 1 | 0 | 22 |
| 50 | hub | 11 | 235 | 20.8 | 1 | 37 | 20 |
| 100 | spread | 4 | 245 | 0.3 | 2 | 0 | 28 |
| 100 | hub | 71 | 286 | 38.4 | 93 | 3005 | 490 |
| 200 | spread | 13 | 295 | 0.3 | 4 | 0 | 30 |
| 200 | hub | 79 | 312 | 27.1 | 482 | 37777 | 1775 |

First Node wall: a **hub of about 100** (one core saturated by the pose fan-out; backpressure
drops and join time climb at once, ping follows). Spread out, 200 is nowhere near it. Watch
`omwmp_relay_checks_total` and `omwmp_event_loop_delay_p99_seconds` on /metrics; the display cap
(`limits.maxVisiblePlayers`, OT3-197) is the lever, and is untested under this soak.

### Hub fan-out: crowd rule (OT3-280)

Cause of the hub wall above: every accepted pose was also forwarded ON ARRIVAL as its own
one-entry frame to each near-tier watcher, so a hub of N sent N x (N-1) frames per 66 ms on top
of the tick's N batch frames. Counted with `MoveBroadcaster` and fake sockets (N players in one
exterior cell, everyone near, each moving at 15 Hz, shipped [limits]; 150 ticks; timings are
on a loaded laptop and indicative only, frame counts are exact):

| N | frames/tick before | after (`relayCrowdThreshold = 12`) | relay+tick ms before | after |
| --- | --- | --- | --- | --- |
| 13 | 156 | 156 (12 watchers: immediate relay kept) | 0.13 | 0.23 |
| 25 | 600 | 25 | 0.33 | 0.40 |
| 50 | 2 450 | 50 | 0.80 | 0.86 |
| 100 | 9 900 (150k sends/s) | 100 (1.5k sends/s) | 2.53 | 3.27 |
| 200 | 39 784 | 200 | 10.3 | 8.70 |

Bytes on the wire fall ~24% (one envelope per batch, not per pose); the CPU the fake socket
hides is the per-`ws.send` cost, which is what the soak's 71% was. A pose deferred this way
waits at most one tick (inside the client's ~100 ms playout delay); jump/use edges still go at
once. Actor batches are no longer sent past `actorCullRadius` (14336 from the streamed cell's
centre: 7168 actors processing range + 5793 centre-to-corner + margin). Re-run the soak to get
the new hub numbers.

**Not measured: the peer.** testhost has none, so peer frame time, sim/real ratio and the
peer's own RSS are absent, and the peer is the suspected first wall (20-50 scattered players or
one dense city). The numbers above are an upper bound on what the Node process alone allows.
The peer series (`omwmp_peer_frame_interval_ms`, `omwmp_peer_sim_real_ratio`, per region) are
on /metrics for a real run: `soak.ts --attach <port>` at 25/50/100/200 with a peer, spread and
with 50 in Balmora. `maxPlayers` stays 256 until that run publishes the peer's number.

### With the peer in the loop (OT3-74 / OT3-209)

Run a real world (tier2 image: node server + sim peer) and attach the bots to it. The bots
read the peer series from /metrics and the peer's RSS/CPU from the container:
(copy-pasteable commands for every shape, including `--mixed` and `--quests`, are in
[bots/README.md](bots/README.md#soak-soakts-load-and-quest-isolation))

```sh
# config.toml in <datadir>: [server] maxPlayers = 256; [limits] maxConnsPerIp = 1000,
# loginPerMinPerIp = 100000; [metrics] enabled = true, token = "cap-scrape"
docker run -d --name omw-cap --network host \
  -v "$PWD/play/mwdata:/data/gamedata:ro" -v <datadir>:/data openmw-mp:tier2 \
  node --max-old-space-size=512 dist/server.mjs --data /data --port 18737
npx tsx bots/soak.ts --attach 18737 --metrics-token cap-scrape --container omw-cap \
  --content builtin.omwscripts,morrowind.esm,tribunal.esm,bloodmoon.esm,mp.omwscripts \
  --cellkeys spread20 --layout spread --bots 100 --minutes 10 --prefix p100_ --json cap.jsonl
```

- `--content` must equal the server log's `content.authoritative` list, or every bot is
  refused `BAD_CONTENT`.
- `--cellkeys spread20` puts the fleet on 20 real exterior cells (`balmora` = the 4 Balmora
  cells, or a `;`-separated list). Without it bots claim synthetic `k,0` keys.
- Do NOT pass `--server-password` against a real peer: it stands up a fake system peer, and a
  system peer with the wrong content list gets the real peer `simpeer.disabled`
  (seen on the first try of this run; the container had to be restarted).
- Each step prints a `[peer]` line: worst region frame-interval p99, lowest sim/real, held
  cells, peer RSS and CPU, node RSS and CPU, loop p99, server bytes out per session, relay
  checks/s. `--json` appends the full row.

**First numbers, INDICATIVE ONLY.** 2-minute steps, one container reused across steps, on
the shared 32-core laptop at load average **15-38** (other agents were building). The peer is
mostly one thread, so contention inflates its frame time; do not quote these as a capacity.

| bots | cells | peer frame p99 ms | sim/real | held cells | peer RSS MB | peer CPU % | node CPU % | loop p99 ms | out KB/s/session | relay checks/s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 25 | spread20 | 684 | 0.45 | 162 | 417 | 124 | 6 | 22.5 | 2.6 | 643 |
| 50 | spread20 | 815 | 0.33 | 162 | 460 | 159 | 10 | 32.9 | 2.3 | 2221 |
| 50 | balmora | 117 | 1.00 | 16 | 239 | 76 | 27 | 75.1 | 13.3 | 35915 |

What this already says: the wall for spread players is the **peer**, not Node. Every anchor
loads a 3x3 exterior grid, so 20 spread cells is ~160 held cells, and the peer fell to under
half real time at 25 bots while Node sat at 6-10 % CPU. A Balmora hub is cheap for the peer
(16 cells, real time) and moves the cost to Node's pose fan-out (36k relay checks/s, loop p99
75 ms, 71 backpressure drops). Both are far past the 50 ms p99 budget even at 25 spread, so
the ceiling per region peer is well below 25 spread players on this box; how far below needs
the idle run.

**Still to run, on an idle box:** 25/50/100/200 bots, spread20 and balmora, 10 min steps, fresh
container per step. `bots/run-playtest-soak.sh --full` (below) runs 25/50/100.

#### Playtest soak: one command per answer (OT3-308 / OT3-306 / OT3-139)

`bots/run-playtest-soak.sh` does the recipe above end to end and judges it. Run from `server/`
(host `npm ci` done; the bots run on the host), with the machine otherwise idle:

```sh
MWDATA_DIR=<retail Data Files> bots/run-playtest-soak.sh --image openmw-mp:tier2 --capacity  --out <dir>/cap
MWDATA_DIR=<retail Data Files> bots/run-playtest-soak.sh --image openmw-mp:tier2 --isolation --out <dir>/iso
# no --capacity/--isolation = both in one run; --full = the 25/50/100 x 10 min matrix; --dry-run prints every command
# --profile playtest = the playtest sizes on the game settings of the playtest config; --gates overrides a threshold
```

Profiles, the playtest config and the thresholds line: `bots/README.md` "Playtest soak, one
command each" (`bots/soak-profiles.ts`, test/soak-profiles.test.ts). The steps and gates below
are the `default` profile.

- **Preflight:** refuses while `/tmp/omw-build.lock` is held (and holds it for the whole run, so
  no build or sweep starts mid-soak), refuses under 10 GB available (`MIN_FREE_GB`), warns that
  results are not a capacity when load average > 8, refuses a busy port (default 18737).
- **Per step:** a fresh container from `--image` running the world server alone (`dist/server.mjs` as an
  explicit command; the image itself only starts the gateway, OT3-299) on a throwaway docker volume
  (removed after, also on Ctrl-C), retail data from `MWDATA_DIR` mounted read-only, published on
  127.0.0.1 only, capped at `SOAK_MEM` (3g). Config: `[login] allowHarnessAuth` (the bots arrive
  through docker NAT, not loopback, so password login needs it), raised per-IP caps,
  `[metrics]` with a token generated per step. With `--profile playtest` or `--config`, the game
  tables of that config.toml come first (`config.kept.txt` lists the keys). It waits for `sim.state -> up`,
  `content.authoritative` (used as `--content`) and `omwmp_world_simulated 1`, scrapes /metrics,
  runs soak.ts `--attach ... --json`, scrapes again and saves `docker logs`.
- **Steps:** capacity `cap15_spread`, `cap30_spread` (spread20), `cap30_hub` (`--onecell` in
  Balmora -3,-2), `cap30_mixed` (`--mixed 0.5`), 5 min each (`--minutes`); isolation `iso24`:
  `--isolation`, 24 bots (`--iso-bots`), 5 min (`--iso-minutes`) on six of the OT3-209 cells
  (`ISO_CELLKEYS`), with the peer attached, `--admin-token auto` (fresh volume: the first-run owner)
  and `--iso-tables` = the image's baked `/app/phase-tables` (docker cp'd out) or `PHASE_TABLES`
  (mounted and set as `OMW_PHASE_TABLES`, the same dir for both sides).
- **Results** in `--out`: one `NN_<step>/` per step (`rows.jsonl`, `soak.out`, `server.log`,
  `metrics.before.txt`/`metrics.after.txt`, `docker-stats.txt`, `meta.json`, the config with the
  token redacted), `profile.json` (profile and thresholds) and `verdict.txt`. `OSG_STATS=1` also sets `[simPeer] osgStatsFile` and keeps it.

**Reading the verdict** (`bots/soak-verdict.ts`, also runnable alone: `npx tsx bots/soak-verdict.ts <dir>`).
A table (alive, sim/real, frame p99, loop p99, backpressure %, peer RSS) and per step every
gate as `ok`/`FAIL`, then `VERDICT: PASS|FAIL`; the script exits 1 on any FAIL. Gates:
soak.ts's own exit status (drops, leaks, latency); every bot alive; peer `sim_real_ratio` >= 0.95
and frame p99 < 100 ms (worst region, end of step; the peer is paced at 50 ms a frame, OT3-587); Node event-loop p99 < 50 ms; player poses
lost on backed-up sockets < 2 % of move frames sent (`omwmp_backpressure_dropped_total
{kind="move"}` / `omwmp_move_batch_frames_total`, deltas over the step; a pose superseded by a
newer one of the same player is coalesced, not lost, and reported as `omwmp_lossy_coalesced_total`,
OT3-725; actor drops reported, not gated); no `omwmp_quest_effect_checks_total{result=~"unexpected_.*"}` increase; no
`quest.peer_journal_unattributed` line in the log; no peer crash or restart
(`omwmp_simpeer_crashed_total` / `_spawned_total` unchanged, `omwmp_world_simulated` 1) and no
`sim.state`, `simpeer.crashed|disabled|...` or `sim.outage_*` line inside the step window.
Isolation adds: zero violations (crossover or persistence), the report's own failures empty, its
`effectUnexpected` counter read and 0, and effects captured as facts (else the server lacked the
table and nothing was tested). **Missing data fails**: a NaN peer sample, an absent row, a failed
scrape. "Can this box hold the playtest" = `--capacity` PASS at the size expected; if `cap30_*`
fails while `cap15_spread` passes, the cap for Monday is the lower number.

**Cost** (from the code, not measured): one container per step (peer ~0.5 GB RSS measured at
25-50 bots, node <= 512 MB heap, capped at 3 GB) plus ONE host node process for the whole fleet
(~0.1-0.3 GB); ~4 GB peak, well under the 10 GB preflight. Time per step = boot to peer up
(~15 s to 2 min with retail data) + join (argon2, 8 at a time) + the step minutes + quiesce and,
for isolation, logout/relog read-back (~1 min): default `--capacity` ~30 min, `--isolation` ~8 min,
both ~40 min; `--full` (9 x 10 min) ~2 h. **Do not run concurrently** with a docker build, a
harness sweep, full `npm test` suites or a browser session: the lock keeps builds and sweeps
out, nothing keeps the rest out, and any of them invalidates the peer's frame time.

**What it cannot cover:** combat deaths (OT3-270) and private-fight forks (OT3-269), because a
protocol bot's `CombatHit` on an actor is refused while a peer holds the cell (#362) and the
isolation kills are quest-script kills; parties (bots never party, so the anchor-world party
exception is not modelled); browser rendering cost per avatar (see "Client cost per avatar");
real network latency and loss (everything is on 127.0.0.1). Under NAT all bots share one source
address, as a LAN party would.

#### OT3-209: 100 players over 20 phased cells (procedure; run it on an IDLE machine)

The bots never advance a quest, so the phases come from the test-only synthetic facts
(OT3-275, `[phases] soakVariantsPerCell`): every online character gets one `disabled` fact on a
real quest-disabled ref of the cell it stands in (from the image's `phase-tables/phase-refs.json`),
variant = hash(character) mod N. Nothing is written to the characters. The setting is refused
at boot unless `[login] allowHarnessAuth = true`, so it cannot be on by accident in production.

1. Fresh `<datadir>/config.toml`: the attach settings above, plus

   ```toml
   [login]
   allowHarnessAuth = true        # required by soakVariantsPerCell: a throwaway soak box only, never a real world
   [phases]
   soakVariantsPerCell = 3        # 5 bots per cell -> ~2.6 phases per cell (>= 2 in ~99% of cells)
   alertActivePerCell = 1         # so omwmp_phase_cells_over_alert counts the cells with >= 2 phases
   ```

2. Baseline, then the phased run, each in a FRESH container (`docker rm -f omw-cap` between),
   10-minute steps. The 20 cells are the exterior cells with the most quest-toggled refs,
   pairwise out of each other's view (test/phasesim.ts `phasedExteriors` on the retail table):

   ```sh
   CELLS="-24,19;-5,-5;10,1;-5,9;-22,17;-9,4;-21,27;-20,25;-24,27;-27,21;-1,8;-18,23;-2,11;0,12;0,5;4,6;5,11;5,8;2,4;-18,25"
   A="--attach 18737 --metrics-token cap-scrape --container omw-cap \
     --content builtin.omwscripts,morrowind.esm,tribunal.esm,bloodmoon.esm,mp.omwscripts"
   # soakVariantsPerCell = 0 for the baseline, 3 for the phased run:
   npx tsx bots/soak.ts $A --cellkeys "$CELLS" --layout spread --bots 100 --minutes 10 --prefix p209base_ --json ot3-209.jsonl
   npx tsx bots/soak.ts $A --cellkeys "$CELLS" --layout spread --bots 100 --minutes 10 --prefix p209ph_  --json ot3-209.jsonl
   ```

3. Read, from the `[peer]` line / `--json` row and `curl -H 'Authorization: Bearer cap-scrape' :18737/metrics`:
   - `omwmp_peer_frame_interval_ms{quantile="0.99"}` and `omwmp_peer_sim_real_ratio` per region;
   - peer RSS (the `[peer]` line, read through `--container`);
   - `omwmp_phase_cells_over_alert{region="world"}` (want 20: every cell phased at least twice),
     `omwmp_phase_active_peer_phases` (distinct keys on the peer, expect ~50 of 60),
     `omwmp_phase_max_per_cell` / `omwmp_phase_max_demand_per_cell` (3),
     `omwmp_phase_capped_total` and `omwmp_phase_capped_players` (want 0; non-zero means the
     run measured fewer phases than it asked for: lower soakVariantsPerCell to 2),
     `omwmp_phase_tagset_id_wraps_total` (want 0), `omwmp_phase_facts_per_character_max` (1).
4. **Pass line (module 17 budget):** per region peer RSS about 0.5 GB and peer frame p99 under
   50 ms with sim/real at 1. Record both runs' rows here; the phased minus baseline delta is the
   cost of phasing. If it misses, write the plan here instead (regions, the per-cell cap, or
   the sim-range gate), with the numbers that justify it.

Expected key counts (test/phasebudget.test.ts, retail table, pessimistic independent quest
progress): 100 real players over those 20 cells make at most 5 peer phases in a cell and 47 in
the region; spread over all 519 phase-relevant cells, 2 per cell and 20 in the region. 64 per
region is enough for spread populations; a dense crowd in one heavily scripted cell (Raven
Rock) is what the per-cell cap (8) is for.

#### Isolation soak (OT3-278, P16/C4): no state crosses between characters under load

`--isolation` (bots/isolation.ts; composes with `--bots`, `--minutes`, `--cellkeys`, `--onecell`,
`--mixed`, `--json`) puts bots at DIFFERENT stages of the same quests into shared cells: bot i is
on quest `floor(i/C) % Q` at cohort `i % C` (cohort 0 = not started). Each turn a bot writes its
journal stages (plus a stale one), a story global `<quest>_iso` = 10000+i, and the quest effects
of its reached stages on the cell's phase-relevant refs (ObjectEnabled disable, or enable where the
stage does both and the world starts with it hidden, ScriptEffect
kill / lock{1+i%100} / unlock / additem{1+i%50, once}), then resyncs the cell. The run FAILS on
any crossover, seen by the bot itself (live events, WorldCellState after each turn, JournalSync /
GlobalVarSync / WorldCellState after relog) or by staff (`GET /admin/api/facts?who=` after
logout), and on a lost own state at read-back. Each violation names the seer and its stage, the
key, what it saw vs. expected, the candidate causers (the relay's `byId` first) and the time;
`--json` gets one `{"isolation": report}` row with all of them. With metrics it also fails if
`omwmp_quest_effect_checks_total{result=~"unexpected_.*"}` moves (a staged effect judged
unexpected: the server's journal is not what the bot wrote) or if
`omwmp_phase_captures_total{result="captured"}` does NOT move (the server lacks the table, so the
refs are shared world and every "crossover" is by design).

Gate invocations (standalone uses a synthetic built-in table it hands the spawned server as
`OMW_PHASE_TABLES`; `npm run build` first):

```sh
npx tsx bots/soak.ts --isolation --onecell --bots 16 --minutes 3 --json iso.jsonl          # one hub cell
npx tsx bots/soak.ts --isolation --bots 24 --cells 4 --minutes 5 --json iso.jsonl          # + cell hops
# against a real peer: the SAME tables the server loaded (server/phase-tables, from retail data, not in git)
npx tsx bots/soak.ts $A --isolation --iso-tables <phase-tables> --cellkeys spread20 --bots 40 \
  --minutes 5 --admin-token <owner token> --prefix iso_ --json iso.jsonl
```

What everybody must see is read before the first bot acts, by one visitor per quest cell. With `--attach` it stays until the
sim peer has the cell and nothing there has changed for `--iso-settle` seconds (15): a new world's start scripts hide 140
things, which the peer reports at 20 a second. A cell that does not come to rest in 60 s fails the run by name.

What it does NOT prove: kills are quest-script kills (ScriptEffect kill), not combat. Per-character
combat deaths (OT3-270) and private-fight forks (OT3-269) need the sim peer to resolve a blow, a
protocol bot's CombatHit on an actor is refused while a peer holds the cell (#362), and the
standalone testhost has no peer. Peer-side story attribution (`omwmp_peer_story_dropped_total`,
the `quest.peer_journal_unattributed` log line, which is not a metric) only moves with a peer
attached, and the bots never party, so the documented party exception (members see the anchor's
world, partyphase.ts) is not modelled. Retail quests need `--iso-tables`: it picks refs one stage
of one quest changes with one supported op in the bots' cells (`--iso-quests` to choose), re-keyed
through `phase-load-order.json` into the `--content` list. Key spaces: the table on disk stays in scanner space
(Morrowind.esm = file 0, with a `phase-load-order.json` so the server re-keys by name), while the
bots send and check WIRE keys derived from the content list they present: `--content`, required
with `--attach`, or standalone the test manifest (builtin.omwscripts, Morrowind.esm, mp.omwscripts),
which the spawned world adopts from its first client. A table keyed for a different list than the
bots' manifest is refused at start. Tests: `test/isolationsoak.test.ts`
(clean pass, injected crossover caught, no-table control).

### Client cost per avatar (render LOD)

Measured with `wasm-build/measure-avatar-cost.sh` (removed in OT3-240; in git history), which runs all three arms back to back so
they share contention conditions. Host load 4-8 throughout (an idle workstation); one
browser client in a retail cell with protocol bots ramped into it.

Frame cost at 64 co-located avatars, and the marginal cost of each additional avatar:

| configuration | fps @ 64 | frame @ 64 | per avatar |
| --- | --- | --- | --- |
| `renderLod = "full"` (every avatar fully simulated) | 37 | 26.2 ms | 0.177 ms |
| tiered, everyone degraded | 40 | 22.8 ms | 0.139 ms |
| **tiered + `lodNearMaxAvatars = 12` (shipped)** | **48** | **20.0 ms** | **0.086 ms** |

**64 players in a single cell runs at 48 fps.** The shipped configuration is the best of the
three, and roughly halves the per-avatar cost against no LOD at all.

> **Correction.** An earlier revision of this section quoted ~1.22 ms per avatar and
> concluded 64 co-located players would be ~10 fps. Those numbers were taken while the host
> was at load 54-131 and are wrong by an order of magnitude — contention inflates the
> steering path (CPU-bound) far more than it inflates the degraded path, which also made the
> LOD win look like ~20x when it is closer to 2x. The caveat was attached at the time, but
> the figures should not have been published as headline capacity. Capacity claims are only
> meaningful from an idle box, which is what the script above exists to enforce.

### Browser tab memory (OT3-642)

**Not measured yet: the budgets below are provisional.** The engine links with a 1.5 GB initial
wasm heap that may grow to 16 GiB and never shrinks. The game page (`play/index.html`
`omwMemory`) now measures it:

- `window.__omwMem` (what the harness reads): `heapMb` (the wasm heap), `jsMb` (the JS heap,
  Chrome), `tabMb` (the whole tab, Chrome, once a minute), `peakMb`, `puppets` (player puppets
  drawn), `budgetMb`, `level` (`ok`/`warn`/`critical`), `grows`/`growFailed`, `samples[]` (one a
  minute) and `report()` (with the last hour's slope).
- Budget of wasm heap by quality tier (`navigator.deviceMemory` picks it, `?tier=` forces it):
  **low 2048, mid 3072, high 4096 MB** (provisional). Past it the player gets a quiet note and the
  page logs `[mem] warn`; past 1.5x, or when a growth fails, `[mem] critical` and a note with
  **Rejoin now** (a reload rejoins in place, the heap starts fresh); an engine abort out of memory
  shows "The game ran out of memory" with **Rejoin** instead of a dead tab (`[mem] oom`).
- Server side, from `/clientlog`: `omwmp_client_wasm_heap_mb{tier}` (each client's 5 s telemetry
  window) and `omwmp_client_memory_events_total{kind=warn|critical|oom}`.
- `?memcap=<MB>` (test hook) makes a growth past that size fail, as on a full machine (s743);
  `?membudget=<MB>` overrides the budget.

To measure (the coordinator, after the bake, on an idle machine): `MEASURE_ON=1 MEASURE_TIER=<tier>
SCENARIOS="s742" ... run-harness.sh` once per tier: a 2-hour tour (heap at start/end/peak, the last
hour's slope) and a crowd step (MB per visible player). Then replace the provisional budgets in
`omwMemory` and this section with the measured figures, and publish the minimum RAM per tier in
the player docs.

| tier | budget (provisional) | heap after 2 h | last-hour slope | MB per visible player |
| --- | --- | --- | --- | --- |
| low | 2048 MB | not measured | not measured | not measured |
| mid | 3072 MB | not measured | not measured | not measured |
| high | 4096 MB | not measured | not measured | not measured |

### Per-cell agreement under crowd load

`s42-crowded-cell` measures how far two clients disagree about a shared NPC's position while
a cell is crowded (2 browser clients + 20 protocol bots). Current, with the authority
capability rule in place:

| | units |
| --- | --- |
| uncrowded baseline | 36–78 |
| crowded: best | 36.6 |
| crowded: median | **59.7** |
| crowded: worst | 147.2 |

The median under load sits BELOW the uncrowded budget, and the actor stream keeps flowing.

> **Correction.** An earlier revision reported 93/148/249/583 units here and explained it as
> frame-time steering lag on the non-holder. That explanation was wrong. Most of it was
> authority thrashing: cell authority was elected on network fitness alone, so protocol bots
> — perfect on RTT, no engine at all — won the cell, produced nothing, and the NPC stream
> stalled outright. Fixing the election (a holder must declare `simulatesActors`) removed
> the bulk of the divergence. The lesson is the one this repo keeps relearning: a plausible
> mechanism is not a diagnosis, and the number should have been attributed before it was
> explained.

What remains is genuine steering lag and is small. It cannot desync state — M5 routes every
actor hit to the authority holder, which applies damage from its own state — and at these
magnitudes it is not a meaningful aim-fidelity problem either. Whether a busier cell than
this degrades further is a playtest question.

## VPS headroom

Production shares one VPS with unrelated services (AGENTS.md "Where things run"), so headroom
is whatever the co-tenants leave, and it changes. Do not trust a number written here: measure
on the host with `free -m`, `nproc`, `df -h` and `docker stats --no-stream` before raising a
container memory limit, `[server] maxPlayers` or the peer's phase caps. `[server] maxPlayers`
is the relief valve when the box gets tight. Never stop or prune a container that is not
`opentes3*` to make room.

## When the sim peer dies

OT3-278. The sim peer is the only thing that simulates NPCs, so a world without one has frozen
NPCs and quests that cannot progress. The server refuses players into such a world and recovers
by itself; nothing here needs a server restart. Keys are in `[simPeer]` (config.default.toml).

**What can stop it, and what happens by itself**

| Failure | What the server does |
|---|---|
| Peer process exits | Restarted after `restartBackoffMs`, doubling per early crash (15 s .. 300 s). |
| 5 early crashes in a row (crash loop), no other peer up (with one up, only the crashing peer waits, 5 minutes a try: finding 617) | Peer *disabled* (`simpeer.disabled`, kind `crash_loop`), then retried for ever: one probe at a time, `recoverRetryMinSec` (60) doubling to `recoverRetryMaxSec` (300). |
| Refused at hello: `BAD_PROTO` / `BAD_ENGINE` (wrong image, scripts differ) / `BAD_CONTENT` | Disabled, kind `misconfig`; retried only every `misconfigRetrySec` (900). The log line's `operator` field says what to fix. |
| Never says hello (wedged while loading) | Killed after `startTimeoutMs`; during an outage that counts as a failed probe. |
| Alive but silent (holds cells, sends nothing) | Killed and restarted (`simpeer.restart_silent`). |
| Alive but far too slow (`omwmp_peer_sim_real_ratio` collapsed, huge frame p99) | Only with `slowRestart = true` (off by default): restarted after `slowRestartAfterSec` (180) of continuous collapse, never in its first `slowRestartStartGraceSec` (300), at most once per `slowRestartMinGapSec` (1800) per region (`simpeer.restart_slow`, `omwmp_simpeer_slow_restarts_total`). |
| One region's peer dies (`[[simPeer.regions]]`) | That region only; a warm spare is promoted into it at once (the default region included, unless another system peer already serves it). If none is ready, the region is in its own outage (below). |

Every recovery attempt is the full start + hello handshake. The first one that completes logs
`simpeer.recovered` and the world reopens on its own.

**What players see**

- New joiners: admitted during an ordinary restart (they wait on "Waiting for the world to be
  simulated"). Once the peer is disabled, or nothing has simulated the world for
  `refuseJoinsAfterSec` (120), they are refused with SHUTDOWN, `recovering: true` and a message
  saying they will be let in automatically. Their client keeps redialling (past its usual
  45 s first-dial grace) and gets in without any action once the world is simulated again.
- Players already in keep their session and see "The world's simulation is restarting". Their
  NPCs stand still; nothing they do is applied as if simulated: unheld cells refuse script
  spawns, reveal toggles and loot seeds during the outage (chargen cells excepted). After
  `outageGraceSec` (300) they are disconnected to "The world is recovering" with a resume
  ticket and rejoin in place once it is back. Characters are saved on that disconnect as on
  any other.
- Sessions not yet in the world (at the profile prompt or the character picker) are left
  connected when the grace runs out: nothing is frozen in front of them. Entering the world
  (SessionReady) during an outage is refused exactly like joining (SHUTDOWN, `recovering: true`),
  with a resume ticket parked, so the client's redial puts them in once it is back (OT3-301).
- The front page's Online card says "Recovering, back shortly" (`GET /worlds` row
  `recovering: true`).

**One region down** (OT3-301, `[[simPeer.regions]]` only). A region is judged like the world
whenever it owns a held cell (a player stands there) and no peer serves it: its players see the
same "simulation is restarting" banner (SimReady false for their region), client claims in its
unheld cells are held, and entering the world with a character saved there is refused retryably
(at SessionReady, after `refuseJoinsAfterSec`; the saved position is only known after login).
Refusing beats admitting into a frozen region that would evict them after the grace anyway.
Past `outageGraceSec` its players only go to the reconnect screen; `regionOutageAction = "keep"`
leaves them in. The outage ends only when a peer for that region is in: its peer stays wanted
while it lasts, even once its players have left. Players elsewhere are never touched, and one
region never triggers the last-resort exit. Another region's peer does not take the cells over
(regions are fixed partitions keyed by peer); the warm spare does. Log lines carry `region`;
metric `omwmp_region_unsimulated_seconds{region}`; admin status `simRegions`.

**Last resort.** Unsimulated for `exitAfterUnsimulatedSec` (3600; 0 = never), the world process
shuts down cleanly (`sim.outage_exit`: flush, SHUTDOWN to everyone) and the gateway starts it
fresh on the next dial. It can fire at most once per that period, so it is not a restart storm.
The container healthcheck (gateway `/healthz`) stays 200: the gateway is healthy, and restarting
the container would not fix a peer the world process can restart itself. `/healthz` reports
`recovering: <n worlds>`.

**Alerting** (OT3-301). Recovering for `alertAfterRecoveringSec` (600; 0 = never) logs one
`sim.outage_alert` per outage (per region too, with `region`), and the first moment it is
simulated again after one logs one `sim.outage_recovered`. Both are in the default
`[notifications].events`, so the existing webhook/mail notifier (net/admin/notify.ts) sends them
off the box; an older config.toml must add them to its own list. `deploy/mp-health.py` counts
them, and `--probe` already exits 1 while a world is recovering.

**What needs a human**: only a `misconfig` outage (a peer image or game data that does not match
the server). It keeps retrying every 15 minutes, so fixing the files is enough; no restart.

**Watching it**: one `sim.state` line per change (`up` / `starting` / `restarting` /
`recovering`), `sim.join_refused` at most once a minute (with `suppressed`), metrics
`omwmp_world_simulated`, `omwmp_world_unsimulated_seconds`, `omwmp_simpeer_disabled`,
`omwmp_sim_outage_refused_total`; the world's `/status` and the admin status carry
`sim: {state, unsimulatedSec, reason, kind, nextRetrySec}`; `deploy/mp-health.py --probe` flags a
recovering world and counts the outage events. The peerless test host and a soak server
(`simPeer.enabled = false`) are never judged.

## Backups

Hourly cron on the host (installed manually, one-time). `tools/backup-sqlite.mjs` takes a
`VACUUM INTO` snapshot of every `.db` and `.sqlite` (social.sqlite) under the data dir while the server keeps writing
(one transaction-consistent image per store, no SIGUSR1 needed), checks each copy with
`PRAGMA integrity_check`, copies the other files (chat logs, JSON stores) as-is, skips
`gamedata/` and what the simulator can make again (`navmesh.db`, its `openmw.log`), and tars the set into `data/backups/sqlite-<time>.tar.gz`, keeping the newest
48. `--ship` runs your own command on the archive to move it off the box; its credentials
stay in your rclone/aws config, never in this repo. The container is `openmw-web` for the
self-hosting `docker-compose.yml`:

```sh
# /etc/cron.d/openmw-web-backup (as root)
7 * * * * root docker exec openmw-web node tools/backup-sqlite.mjs --data /data --ship 'rclone copy {} offsite:openmw-backups/' 2>&1 | logger -t openmw-web-backup
```

One line, because cron knows no continuation. Without `logger` the result goes to cron's mail, which most hosts throw away; read it with
`journalctl -t openmw-web-backup`. As root, not `-u`: root's own files in the data dir are part of the backup.

Off-box retention is the bucket's lifecycle rule (OT3-396: set it to at most 30 days; that is
the erasure window in PRIVACY.md). `--ship` also ships `erasures.jsonl` (kept out of the
archives); after a restore run `node dist/tools/replay-erasures.mjs --data <dir>`. The ops
runbook is `docs/OPS-RECOVERY.md`. The server exports
`opentes3_backup_age_seconds` (seconds since the last good backup, `-1` = none yet); alert
when it passes 7200.

Restore: stop the container, then
`node tools/restore-sqlite.mjs --archive <sqlite-*.tar.gz> --data <data dir> --apply`, then
`docker compose up -d`. Without `--apply` the tool only checks the archive (unpack,
`integrity_check` on every database) and can run beside a live server. With it, everything in
the data dir is moved to `<data>/pre-restore-<time>/` (databases with their `-wal`/`-shm`) and
the archive's files are moved in; `gamedata/`, `backups/` and `backup-status.json` stay. Do not
untar over a data dir that still has files in it: an old `-wal` would sit next to a restored
database. `backup-sqlite.mjs --verify-ship '<listing command>' [--max-age-hours N]` checks that
the newest archive off the box is recent. The commands and how often to run them:
docs/PLAYTEST-OPS.md "Backups and restore"; test: `test/backuprestore.test.ts`.
Before OT3-305 the tool copied `social.sqlite` (a WAL database) raw, with its `-wal`/`-shm` and
no integrity check: an archive taken while the server ran could hold a torn friends/party store.
Archives from a stopped server (deploy-compose.sh step 3) were consistent.

### Verifying the backup actually restores

Configuring a backup and knowing it restores are two different exercises. Having a cron
line is not evidence; a completed round trip is. `scripts/restore-drill.sh` is that
evidence:

```sh
server/scripts/restore-drill.sh          # ~15 s; --keep leaves the scratch dir for inspection
```

It boots a world on an ephemeral port and a scratch data dir in the production (gateway)
layout, the shared stores at the root and the world under `worlds/vvardenfell/`, drives a
**real** omw-mp/1 client to create an account plus a known character (appearance, cell,
coordinates) and a chat line, takes a backup with `tools/backup-sqlite.mjs` **exactly the way
the cron above does**, deletes the data dir, restores with `tools/restore-sqlite.mjs --apply`,
boots again, and then **asserts** the state came back: the account logs in,
`SessionWelcome.playerRecord` carries the same appearance and position, and `moderation.db`
still holds the seeded chat line. Any mismatch exits nonzero with a reason, so it can gate CI —
it never prints "probably fine". Test: `test/restoredrill.test.ts`.

It boots the world with `src/testhost.ts` (OT3-657), the harness entry: the same server and
stores, no game data and no sim peer. `main.ts` cannot pass from a checkout: without game data
and a headless openmw it comes up in setup mode and `/healthz` answers 503 by design. A boot
with the peer is the peer image's job (docs/PLAYTEST-OPS.md "Backups and restore").

`restore-drill.sh --from <sqlite-*.tar.gz>` drills a **real** backup instead: fetch the last
archive back from off-box storage, and the drill restores it into a scratch dir with
`tools/restore-sqlite.mjs` (a corrupt archive is refused there) and boots each world in it on
the archive's own data (`worlds/<id>`; an archive from the old single-world layout boots that).
If the archive holds the drill's canary account (run the seed once against that server), the
seeded character is verified too.

Run it after any change to the persistence layer, the flush path, or the backup command
itself. If it fails, the nightly cron is not a backup, it is a tarball.

### Running the data tools in the production image (OT3-278)

The production (tier2) image has no `tsx` and no `src/`, so the `node --import tsx tools/*.ts`
lines below only work in a checkout. The image carries the same tools compiled into
`dist/tools/` (`esbuild.mjs`): `node dist/tools/migrate-quest-facts.mjs` and
`node dist/tools/repair-fact-keys.mjs`, same flags. Run them where the data is, on a COPY first.
In the gateway layout `players.db` is in the shared dir (`/data`) and each world's `world.db`
under `/data/worlds/<worldId>/`, hence `--data /data/worlds/<worldId> --shared /data`.

```sh
# on the host, in the peer compose directory; <image> = the running peer image tag
docker compose stop -t 60                        # the tools refuse while the server holds the dbs
cp -a <DATA_DIR> <DATA_DIR>.copy                 # never point a first run at the live data
# 1. dry run against the copy (writes nothing); read report.txt
docker run --rm -v <DATA_DIR>.copy:/data --entrypoint node <image> \
  dist/tools/migrate-quest-facts.mjs --data /data/worlds/<worldId> --shared /data \
  --tables /app/phase-tables > report.txt
# 2. apply on the copy (--apply REQUIRES --backup-dir), check the result, then repeat 1 and 2
#    against <DATA_DIR> itself with the same flags
docker run --rm -v <DATA_DIR>.copy:/data --entrypoint node <image> \
  dist/tools/migrate-quest-facts.mjs --data /data/worlds/<worldId> --shared /data \
  --tables /app/phase-tables --apply --backup-dir /data/backups/migrate-<date>
docker compose up -d
```

`repair-fact-keys.mjs` the same way (`--tables /app/phase-tables`, `--apply --backup-dir <dir>`).
With `PHASE_TABLES=host` (deploy/build-prod.sh) the image has no tables: mount them and pass
their path to `--tables`.

### Upgrade checklist: a data dir written by an older v2 build (OT3-305, rehearsed)

`test/upgraderehearsal.test.ts` runs this sequence on a data dir that OLDER BUILDS' OWN CODE wrote
(`test/upgradefixture.ts` extracts `git archive <commit>` and runs its server and stores):
250907dd (last build before the phase-table re-key: `/quest set ... effects` wrote scanner keys),
0583a85f (2026-11-09, the week the test server was set up: no facts yet) and 5b4ae1cf (2026-10-27,
oldest v2 schema). Synthetic data only. The order below is the one that has NO window in which a
first boot can move a scanner key past repair: both tools run on the stopped OLD data, before the
new build ever boots (rehearsed: the result is identical to boot-first, key for key).

Paths are the gateway layout (`players.db` in `/data`, `world.db` in `/data/worlds/<worldId>/world/`;
`ls <DATA_DIR>/worlds`). A single-world dir with `<DATA_DIR>/world/world.db` takes `--data /data`
and no `--shared`. `<new>` = the NEW peer image (it ships `dist/tools/*.mjs` and
`/app/phase-tables`, the tables its server loads: pass the same dir to `--tables`; an image built
with `PHASE_TABLES=host` has none: mount the host's and point both `OMW_PHASE_TABLES` and `--tables` at it).

1. **Stop and back up** (deploy-compose.sh steps 2-3 do this: cold `backup-sqlite.mjs` + tarball).
   By hand: `docker compose stop -t 60`, then
   `docker run --rm -v <DATA_DIR>:/data -v <BK>:/backups --entrypoint node <new> tools/backup-sqlite.mjs --data /data --out /backups --keep 1000`.
   Check: `backup ok: <n> dbs` (n counts every `.db` and `social.sqlite`). Untar it into a
   scratch dir once and open a db: the archive is the rollback.
2. **Repair, dry run** (writes nothing):
   `docker run --rm -v <DATA_DIR>:/data --entrypoint node <new> dist/tools/repair-fact-keys.mjs --data /data/worlds/<worldId> --shared /data --tables /app/phase-tables > repair.txt`.
   Check the `totals:` line. Builds before 2026-11-11 have no facts: `rewrite 0 ...` everywhere is
   right. `ambiguous` and `conflict` lines are for a human (runbook below); `unresolved` keys never
   apply. Exit 3 = something still holds the dbs (a container is up).
3. **Repair, apply**: the same plus `--apply --backup-dir /data/backups/repair-<date>`. Check
   `applied: N keys rewritten, M duplicates dropped`; a re-run shows `rewrite 0, duplicate 0`.
4. **Migrate, dry run**: `... dist/tools/migrate-quest-facts.mjs --data /data/worlds/<worldId> --shared /data --tables /app/phase-tables > migrate.txt`.
   Read every `[cell]` block: `migrate` lines name who gets the fact and via which stage;
   `unattributable-keep` stays shared unless you pass `--unattributable restore` or an override;
   `cap-blocked` stays shared; no `NOT READ` line may be present.
5. **Migrate, apply**: the same plus `--apply --backup-dir /data/backups/migrate-<date>`. Check
   `restore drill: OK`, `applied: ... facts on ... characters, ... shared changes restored`, and that
   a dry re-run has no `migrate=` in its `totals:` line.
6. **Deploy and first boot** (`docker compose up -d` with the new image). In the log, once:
   - `sqlite.migrated` for each schema step the old build lacked: from a 2026-11-09 build only
     `002-admin-audit-outcome` (admin_audit.db); from 5b4ae1cf also `003-one-world-positions`,
     `004-snapshots`, `002-kill-table`, `002-ban-until`, `002-report-status` and new stores;
   - `content_table.phase_rekeyed` with `refs` > 0, and NO `content_table.phase_tables_missing`;
   - NO `players.content_remapped` / `world.content_remapped` unless you meant to change the load
     order (if they appear unplanned, stop: the peer's list is not the one the data was written in);
   - `players.facts_in_scanner_keyspace` only for the `conflict` keys of step 2 (gone otherwise);
     `players.facts_past_content_list` for the `unresolved` past-the-end keys (harmless).
7. **Check two characters** in a cell the migration touched: one who did the quest sees its result,
   one who did not sees the base world (rehearsed per viewer, `WorldCellState`).
8. **Only now** change the load order, if planned. Every character doc is stamped (`keyspace`) and
   is remapped by file name at that boot.

If the first boot already happened before step 2 (the documented order, still valid): keep the load
order unchanged until steps 2-5 are done. Rehearsed hazard: a boot with a file inserted before
Morrowind.esm moved a scanner Tribunal key `c:200:1` to `c:200:2`, where repair can no longer see it.

**Timings** (rehearsal, 3009 characters with snapshots, players.db 95 MB, a loaded laptop): backup
1.1 s; repair `--apply` 0.7 s; migrate `--apply` (backup + drill + write) 1.8 s; first boot
1.35 s to listening (stamp pass) + 0.2 s at the peer's hello; a boot WITH a content-list change
2.0 s at the hello (every doc remapped in one transaction); a later boot 0.4 s.

**Rollback.** Restore the step-1 archive (stop, empty the data dir, untar, start the old image): the
rehearsal restores it logically identical, row for row. Running the OLD image on the UPGRADED data
without restoring also works for 250907dd and 0583a85f (they ignore `keyspace`, open the stores,
log characters in), but it is not a rollback: facts already moved stay moved, and a build from
before 2026-10-28 (3b9b4399) reads every shared kill tally as 0 (the `kill` table replaced
`world_global.kills`). Facts written after the upgrade are lost by a restore; decide before
reopening the world.

### Runbook: migrating old quest effects into characters' facts (OT3-276)

Worlds that ran before the per-character world hold quest-caused changes to phase-relevant refs
(disabled / enabled / killed / deleted / moved / locked by a quest script) in the SHARED cell docs,
so an NPC one character's quest removed is gone for everyone. `tools/migrate-quest-facts.ts` moves
each such change onto the characters whose journal says they did it and restores the base ref.
It is offline only, and needs the phase tables of the content the world runs (`phase-tables/`
from the image, or `tools/build-phase-tables.sh <Data Files> <dir>`). Run from `server/`:

**First run `repair-fact-keys` (the next runbook) if this world ever ran a build before
a1d0e331**: the migration writes new facts beside the old ones, and a scanner-keyed fact left in
place can then shadow or conflict with them.

1. **Stop the server** (and the gateway / every world sharing the data dir). The tool opens both
   databases with an exclusive lock and refuses (exit 3) while any process has them open.
2. **Dry run** (the default; writes nothing):
   `node --import tsx tools/migrate-quest-facts.ts --data /data [--shared <dir>] --tables phase-tables > report.txt`
   (`--json` for the machine-readable report). `--shared` is only for a gateway setup where
   `players.db` lives in a different dir from `world/world.db`.
3. **Read the report.** Per cell and ref: the shared change, the candidate quest stages, the
   characters attributed (id, name, which stage), or why not. Outcomes: `migrate` (facts written,
   base restored), `unattributable-keep` (a quest effect nobody's journal proves: left shared),
   `shared` (no quest effect in the tables names it: a combat death, a lockpick; never touched),
   `cap-blocked` (a character is at a fact cap: left shared so they do not lose it). Decide the
   unattributable rows: `--unattributable restore` restores all of them, or list single refs in an
   overrides file `{"<cellKey>|<refKey>": "keep" | "restore" | {"chars": ["<charId>", ...]}}`
   passed with `--overrides <file>`.
4. **Backup + drill** (optional on its own; `--apply` does it again):
   `node --import tsx tools/migrate-quest-facts.ts --data /data --tables phase-tables --restore-drill --backup-dir /data/backups`
   takes a `VACUUM INTO` copy of `players.db` and `world/world.db`, integrity-checks it, restores
   it into a scratch dir and compares every row with the originals (`drill.json` in the backup).
5. **Apply**: the same command line as the dry run plus `--apply --backup-dir /data/backups`
   (and the `--unattributable` / `--overrides` you chose). It takes a fresh backup and runs the
   drill FIRST and migrates only if the drill passed. It prints the backup dir and the exact
   restore command. Facts are committed first (players.db), then the shared restore (world.db):
   a crash in between leaves both (nobody loses the NPC) and re-running finishes the job.
   Re-running a migrated world reports nothing to do.
   A character doc stamped with a content list other than world.db's (`keyspace`; in practice a
   gateway world on another list wrote it last) is listed as `NOT READ` and `--apply` refuses:
   its keys are in that other list, so a fact written here would be remapped again on load.
   Boot the server on this world once (it brings every doc into its list), stop it, run again.
6. **Start the server.** A character who had done the quest still sees its result; one who had
   not sees the base world again.
7. **Roll back** (server stopped): `cp <backup>/players.db <shared>/players.db;
   cp <backup>/world/world.db /data/world/world.db; rm -f` the four `-wal`/`-shm` files next to
   them (the tool prints this line with the real paths). Facts written by play after the
   migration are lost with a rollback, so decide before reopening the world.

Left shared on purpose: containers (inventories already have per-character views; restoring the
first-seen roll would wipe deposits), doors, placed objects, member vars, follows, taken items,
and every ref the tables do not list. Known blind spots: effects gated only by globals or by
`lt` journal conditions cannot be pinned on anyone and come out unattributable; effects whose
target the scanner could not resolve have no candidates (`shared`).

### Runbook: repairing facts keyed in the scanner's key space (OT3-265)

Before a1d0e331, `/quest set ... effects` and earlier runs of `migrate-quest-facts.ts` wrote
facts under phase-refs.json's keys, which number files as the scanner does (Morrowind.esm = 0)
instead of the world's content list (builtin.omwscripts = 0, Morrowind.esm = 1). Those facts
name the wrong ref and never apply. `tools/repair-fact-keys.ts` finds and rewrites them.
Run it on a COPY of the data first, with the server stopped (players.db is opened exclusively).

**ORDER MATTERS: run it before any content-list change and before `migrate-quest-facts`.** At the
first boot of a build with OT3-265, every unstamped character doc is stamped with the world's
CURRENT content list without changing its keys, so a legacy scanner-space key survives as it was
and this tool can still map it. That holds only until the content list (plugins added, removed or
reordered) next changes: the server then remaps every stamped doc by file name, and a scanner key
such as `c:R:1` (the scanner's Tribunal.esm) is moved as if it were Morrowind.esm -- after that it
can no longer be told apart or repaired. So, on any world that ran before a1d0e331:
1. stop the server; 2. dry run; 3. `--apply --backup-dir`; 4. only then change the load order or
run `migrate-quest-facts`. Safest of all: run it before the new build's first boot (both tools read the
old build's data as it is; see the rehearsed upgrade checklist above). The server logs `players.facts_in_scanner_keyspace` (warn) at boot while
any character still holds a fact keyed under index 0 (builtin.omwscripts, provably scanner space);
an `ambiguous` key (below) is not counted, since it cannot be proven wrong. After the repair it
keeps firing only for `conflict` keys (decide those by hand). A key past the END of the list (a
plugin removed while an older build ran) is not scanner space and the tool cannot place it: it is
logged apart as `players.facts_past_content_list` and never applies; leave it or `/facts clear` it.

1. **Dry run** (the default, writes nothing):
   `node --import tsx tools/repair-fact-keys.ts --data /data [--shared <dir>] --tables phase-tables > report.txt`
   (`--content-list builtin.omwscripts,Morrowind.esm,...` only for a world.db with no stamped list;
   `--json` for a machine-readable report). Each line is one fact key:
   - `rewrite` - not a phase ref of its cell in the world's key space, a ref of the raw
     (scanner) table that maps onto one, AND provably not a world key: its file index names no
     content plugin of the world's list (index 0 = builtin.omwscripts, which holds no refs; a
     non-plugin entry; past the end). It will move to the printed key.
   - `ambiguous` - the same match, but the file index IS a plugin of the world's list (`c:R:1`
     is Morrowind.esm): it may be a scanner-space ref of the next scanner file, or a valid fact
     on a Morrowind.esm ref the phase tables do not list. Never rewritten; check each by hand
     (legacy facts on Morrowind.esm refs are always index 0, so these are only ever refs of
     Tribunal/Bloodmoon/mods in the scanner's numbering).
   - `duplicate` - the character already has the SAME fact under the mapped key (kill credit wrote
     the right key, a later `/quest set ... effects` the scanner's): `--apply` drops the copy.
   - `conflict` - the character already has a DIFFERENT fact under the mapped key: left alone.
   - `unresolved` - its file index names no content plugin (builtin.omwscripts, past the end)
     and the tables cannot place it: left alone, decide by hand.
   - `skipped` - a doc stamped with another content list; the server brings it into the
     world's list when it loads it, then re-run.
   A key that is valid as-is is never reported or touched, and a key the tables do not list is
   not judged. Snapshots are not rewritten (a later restore can bring old keys back: re-run).
2. **Apply**: the same command plus `--apply --backup-dir /data/backups`. It writes a
   `VACUUM INTO` copy of players.db, checks it (integrity, character count), then rewrites every
   `rewrite` key in one transaction and prints the restore command. Re-running reports nothing.
3. **Roll back** (server stopped): `cp <backup> <shared>/players.db; rm -f` its `-wal`/`-shm`.

## Deploys and connected players

A deploy drains before it swaps: the running container is stopped
with `docker compose stop -t 29`, which sends `SIGTERM` and lets the server broadcast
`SessionDisconnect SHUTDOWN` to every session and flush all state within the compose
`stop_grace_period` (30 s). Players see a shutdown notice and reconnect, rather than having
the socket vanish mid-session.

**Known limitation — a deploy invalidates every resume ticket.** Session resume tickets live
in memory only (`src/core/resume.ts`, `[login] resumeWindowSec`), so they do not survive the
process. After a deploy every player pays a full re-login (argon2id, chargen-skip handshake,
world re-sync) instead of rejoining in place. That is acceptable for one server with a short
deploy window, and it is **not** acceptable for the persistent-worlds plan: multiple servers,
or a server that redeploys during peak, need tickets in shared durable storage (a small
signed-ticket file or a shared store keyed by account, expiring on the same window) so a
restart or a hand-off is invisible to the player. Nothing else in the resume path assumes
in-memory storage — `ResumeStore` is the only thing that would change.
