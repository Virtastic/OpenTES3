# Bots

## Soak (`soak.ts`): load and quest isolation

Protocol-level bots (no browser, no WASM) driving the real wire: 15 Hz movement, chat, cell
hops, drop/pickup, container ops, player-targeted hits (dropped with PvP off), journal races,
record creation, rest. It is a gate: any drop, leak, stall or broken invariant exits nonzero.
Full flag reference: the header of `soak.ts`. Run from `server/`; standalone runs need
`npm run build` first (they spawn `dist/testhost.mjs`, which has NO sim peer).

### Standalone (no peer)

```sh
npm run build
npx tsx bots/soak.ts --bots 24 --cells 6 --minutes 5                 # spread, synthetic cells
npx tsx bots/soak.ts --onecell --layout cluster --bots 50 --minutes 3 # hub: everyone in one cell
npx tsx bots/soak.ts --ramp --steps 8,16,32 --step-minutes 2          # one-cell ramp (implies --onecell)
npx tsx bots/soak.ts --mixed 0.5 --bots 100 --minutes 5               # half in Balmora, half on spread20
npx tsx bots/soak.ts --mixed 0.5 --bots 24 --minutes 3 --quests       # + quest isolation check
```

Standalone writes its own throwaway config (per-IP caps raised, metrics on) and gives a
`--onecell` run a fake system peer to hold the cell; the actor columns then read zero.

### Playtest soak, one command each (`run-playtest-soak.sh`, OT3-308 / OT3-306)

Before the playtest, on an idle machine, from `server/` (host `npm ci` done). Neither command was
run by the author of the profiles; `--dry-run` was (test/soak-profiles.test.ts).

```sh
# Capacity: 10 and 30 in one town, 30 spread, 30 mixed, 5 min each (about 30 min)
MWDATA_DIR=<retail Data Files> bots/run-playtest-soak.sh --image openmw-mp:tier2 --profile playtest --capacity  --out <dir>/cap
# Isolation: 24 bots at different quest stages in shared cells, 5 min (about 8 min)
MWDATA_DIR=<retail Data Files> bots/run-playtest-soak.sh --image openmw-mp:tier2 --profile playtest --isolation --out <dir>/iso
```

`--profile playtest` runs every step's server with the game settings of the playtest config:
`deploy/config.playtest.example.toml`, or your filled-in file with `--config <config.toml>`. Only
the tables that decide how the game is simulated and checked are taken (`[rules]`, `[sharing]`,
`[limits]` without its network keys, `[economy]`, `[phases]`, `[simPeer]` without its paths, and
the other game tables). `[server]`, `[login]`, `[auth]`, `[engine]`, `[admin]`, `[locker]`,
`[metrics]`, `[notifications]`, `[setup]`, `[gateway]`, `[dev]` and `[mods]` are never copied, so
no host name, client id or token reaches the results. Then the fleet keys are set: harness auth,
`maxPlayers = 256`, raised per-address caps, metrics with a per-run token. Each step directory
gets `config.kept.txt` (the keys taken) next to the config it ran with.

The run ends with these lines, and exits 1 on FAIL (missing data is a FAIL):

```
THRESHOLDS (profile playtest, playtest config): peer sim_real_ratio >= 0.95, peer frame p99 < 100 ms, node event-loop p99 < 50 ms, backpressure move drops < 2 %, cross-character writes = 0
CAPACITY: PASS (4 of 4 steps; worst sim_real_ratio …, frame p99 … ms, loop p99 … ms, move drops … %)
ISOLATION: PASS (1 of 1 steps; cross-character writes 0)
VERDICT: PASS (5 steps)
```

| threshold | measured as | `--gates` name |
| --- | --- | --- |
| peer sim_real_ratio >= 0.95 | `omwmp_peer_sim_real_ratio`, worst region at the end of the step | `simRealMin` |
| peer frame p99 < 100 ms (the peer is paced at 50 ms a frame; OT3-587) | `omwmp_peer_frame_interval_ms` p99, worst region | `peerFrameP99MaxMs` |
| node event-loop p99 < 50 ms | the server's event-loop delay p99 over the step | `loopP99MaxMs` |
| backpressure move drops < 2 % | `omwmp_backpressure_dropped_total{kind="move"}` (poses really lost: cut by a pending frame's 255-entry cap) / `omwmp_move_batch_frames_total`, deltas over the step; superseded poses (`omwmp_lossy_coalesced_total`) are reported, not gated (OT3-725) | `bpDropMaxPct` |
| cross-character writes = 0 | isolation violations: a value of one character seen on another, live, in a resync, in the staff facts listing or after relog. The line names the kinds of effect the bots made and the ones they did not (NOT looked at): a leak of those would not show | fixed |

`--gates simRealMin=0.9,loopP99MaxMs=80` overrides a threshold for one run; the THRESHOLDS line
and `<out>/profile.json` record what was used. An unknown name or a value out of range stops the
run before it starts. The other gates (soak.ts exit status, every bot alive, no peer crash, no
unexpected quest effect) are not adjustable: server/README.md "Playtest soak".

Other profiles (`npx tsx bots/soak-profiles.ts list`): `hub` (25 and 50 in one Balmora cell with
the playtest config, 10 min each, OT3-443), `default` (the OT3-308 steps on default settings; what
runs without `--profile`), `full` (25/50/100 x 10 min on default settings; `--full`), `ravenrock`
(OT3-441), `growth` (OT3-444 database growth) and `loss` (OT3-444, with `--netem` / `SOAK_ENV`; the
ladder is `bots/measure-loss.sh`). Every ticket's command, result file and threshold:
docs/MEASUREMENTS.md. `bots/measure.ts` holds the census, drift and growth reports.

Also done for you: build-lock and memory preflight, a fresh container and volume per step, the
content list, the tables, teardown. `--dry-run` prints the plan, the kept config keys and every
command. A load average above 8 prints a warning: the figures are then not a capacity.

**One step, or on a cluster (OT3-308).** `--only spread30` runs just the named steps of the plan;
`--cluster 3` (or `3:1` with a warm spare) runs the profile's own capacity steps with
`[simPeer.cluster]` on (rebalance 60 s, imbalance 2, cooldown 300 s; `PIN_CORES` pins the peers).
Results and the launch numbers: docs/CAPACITY-2026-11-16.md.

**Peer cluster Stage 1 (`--stage1`, OT3-500).** Six steps, OSG stats on (one file per peer):
ringMargin 0 vs 7168 on one peer, 2 and 4 regions (the 4-region one with the ring trim, 60 bots),
a border step (`kind: border`, 2 regions, bots on Seyda Neen's -2,-9 | -1,-9: no actor batch from a
non-holder, at least one blow routed to the canonical peer, none lost) and the OT3-209 phased step
(100 bots, 2 synthetic phases per spread20 cell). Every gate holds per region (the worst region is
the one reported). The region cuts are placeholders: set `STAGE1_REGIONS2` / `STAGE1_REGIONS4` to
`[[simPeer.regions]]` TOML cut from the Stage-0 heat map. `PIN_CORES=2,3,4,5,6` sets
`[simPeer] cpuCores`. Memory cap 6g per container. Run it on an idle box (load under 8).

### Against a real peer (`--attach`)

Run the world server alone from the tier2 image (`dist/server.mjs` passed as the command: the
image itself only starts the gateway, OT3-299) and attach. In `<datadir>/config.toml` raise
what a fleet from one IP trips: `[server] maxPlayers = 256`;
`[limits] maxConnsPerIp = 1000`, `loginPerMinPerIp = 100000`; `[metrics] enabled = true`,
`token = "cap-scrape"`. (No `[server] password`: it is only the peer's credential, generated on
first start. With `--network host` the bots are loopback, so password login needs no harness
auth; through `-p` port publishing it needs `[login] allowHarnessAuth = true`.)

```sh
docker run -d --name omw-cap --network host \
  -v "$PWD/play/mwdata:/data/gamedata:ro" -v <datadir>:/data openmw-mp:tier2 \
  node --max-old-space-size=512 dist/server.mjs --data /data --port 18737
A="--attach 18737 --metrics-token cap-scrape --container omw-cap \
  --content builtin.omwscripts,morrowind.esm,tribunal.esm,bloodmoon.esm,mp.omwscripts"
npx tsx bots/soak.ts $A --cellkeys spread20 --layout spread --bots 100 --minutes 10 --prefix sp_ --json cap.jsonl  # spread
npx tsx bots/soak.ts $A --cellkeys balmora --layout cluster --bots 50 --minutes 10 --prefix hub_ --json cap.jsonl  # hub
npx tsx bots/soak.ts $A --onecell --cellkey -3,-2 --bots 32 --minutes 5 --prefix one_                            # one cell
npx tsx bots/soak.ts $A --ramp --cellkey -3,-2 --steps 25,50,75,100 --step-minutes 3 --prefix ramp_             # ramp
npx tsx bots/soak.ts $A --mixed 0.5 --bots 100 --minutes 10 --prefix mix_ --json cap.jsonl                      # mixed
npx tsx bots/soak.ts $A --mixed 0.5 --bots 40 --minutes 5 --quests --quest-npc <index>:<file> --prefix q_       # quests
```

- `--content` must equal the server log's `content.authoritative` list, in order, or every bot
  is refused `BAD_CONTENT`.
- NEVER pass `--server-password` against a real peer: it stands up a fake system peer, and one
  with the wrong content list gets the real peer `simpeer.disabled`.
- Use a fresh `--prefix` per run (bot names are accounts; a reused name supersedes).
- Each step prints `[step]`, a `[peer]` line (worst region frame p99, sim/real, held cells, peer
  and node RSS/CPU, loop p99, bytes/session) and, with `--mixed`, one `[group]` line per group.
  `--json` appends the full row. For per-frame Script/Mechanics/Physics/World timings set
  `[simPeer] osgStatsFile` on the server for the run.

### Shapes

| shape | flags | what it stresses |
| --- | --- | --- |
| spread | `--cellkeys spread20` (or `--cells N` synthetic) | many anchors, one peer region loading many 3x3 grids |
| hub | `--cellkeys balmora` or `--onecell` | O(N^2) pose fan-out, one dense cell on the peer |
| ramp | `--ramp --steps a,b,c` | the N where the one-cell gate fails |
| mixed | `--mixed F` | both at once in one process; F of the fleet in Balmora |

`--layout` (cluster: within 1800 of the cell centre, spread: within 3800) applies to
`--onecell`, `--cellkeys` and `--mixed`; on synthetic `--cells` keys it is refused.
`--join-batch N` (default 8) registers bots N at a time; bot numbering does not change.

### Quest isolation (`--quests`, off by default)

Bot i is on quest `soakq_a|b|c` (i mod 3) with its own final stage (10, 20, 30... per quest)
and its own value (1000+i) for one NPC local. Five times a second one bot takes a turn:
`DialogueLock want=true` on the `--quest-npc` ref in its cell; if granted it sends its journal
stages ascending plus one stale lower stage, `GlobalVarUpdate <quest>_stage = <its stage>` (a
story global: same name for every bot on that quest), `MemberVarUpdate soakq_state` on the NPC,
then releases the lock. At the end of the run every bot that completed a cycle logs in again
and reads JournalSync, GlobalVarSync and its quest cell's `WorldCellState.memberVars`. A value
that belongs to another bot's character, or any foreign soak quest state relayed live, is a
`QUEST LEAK` and fails the run; a lost or wrong own value fails it as a read-back mismatch.
World globals are shared by design and are not checked.

NPC hits are NOT simulated: while a peer holds the cell a human `CombatHit` on an actor is
refused server-side (#362), and the honest path (the input tier's `use` bit swinging the avatar
on the peer) needs the bot to drive its avatar through `PlayerInput`, which the soak does not do.

### Isolation (`--isolation`, off by default, OT3-278)

Cohorts at different stages of the same quests share cells and act (journal, story global, quest
effects on phase-relevant refs); any state crossing between characters fails the run. Standalone
uses a built-in synthetic table; `--attach` needs `--iso-tables <the server's phase tables>` and
optionally `--admin-token` (`auto` on a fresh data dir: it creates the first-run owner). Details, gate invocations and limits: server/README.md "Isolation
soak". Library and in-process runner: `bots/isolation.ts` (`runIsoSoak`), tested by
`test/isolationsoak.test.ts`.

## Quests in a crowd (`questcrowd.ts`, OT3-3050)

The bots of `soak.ts` and `swarm.ts` report quest stages; they finish no quest. `questcrowd.ts` lets the quest model
(`questmodel.ts`) play plans of every faction and the first ten of the main quest, first alone and then while 100 and 200 bots of
`swarm.ts` are in the towns and where those plans lead, script classes on. Four rivals take the same quests: they hold the same
speaker in talk, have them gone from their own world, or kill them.

```
bash tools/build-tables.sh <Data Files> /tmp/tables
../ci/capped.sh 6 -- npx tsx bots/questcrowd.ts --data-dir <Data Files> --tables /tmp/tables --out /tmp/questcrowd
```

One line counts for each size and mode: `QUESTCROWD PASS|FAIL|NOT A RESULT`. The head of the file says what makes it fail and what
it does not prove: the simulator is a stand-in, so no walk, no real fight, no script of the game and no container is in it.

## One quest, one room, the same minutes (`questrooms.ts`, OT3-3403)

Here everybody plays the SAME quest: `--players` characters come to its first speaker within `--spread` seconds and go on to its end, two of every eight
as friends in a party. A fight lasts about `--fight` seconds and whoever strikes meanwhile has a share in it. It prints for each quest who ended it, which
steps had to be tried again, for how long, and who never got there. `--late` lets the friends come only after their leader has finished; `--target needed`
sets `[rules] partyTarget`.

```
bash tools/build-tables.sh <Data Files> /tmp/tables
../ci/capped.sh 4 -- npx tsx bots/questrooms.ts --data-dir <Data Files> --tables /tmp/tables --plans '^(a1_1_findspymaster|fg_orcbounty)$' --players 40
```

Build the tables from the same commit: with older ones it reports faults that are mended. A plan asks for its kill at one step only, and quests are played
one after another by the same characters, so a quest that another one shuts reads as "never": play it alone before you believe it. No walk, no escort, no
collision and no script of the game is in it (the simulator is a stand-in).

## Both in short pieces (`crowd-pieces.sh`, OT3-3050, OT3-3403)

The two above take an hour and more in one go. `crowd-pieces.sh` cuts them into pieces of some minutes, each a run of its own, and keeps one table. A piece
whose row is there is not played again. Besides the plain runs it plays two friends in one party (`--modes party`: what the server credits to the friend is
theirs), the party switches of `[rules]` (`story`, `all`), and 24 and 40 people on whom the same quest sets the same man in the same second (finding 2580).

```
export OMW_MWDATA=<Data Files>
bash bots/crowd-pieces.sh list
../ci/capped.sh 4 -- bash bots/crowd-pieces.sh run crowd-200-live-1of12 /tmp/pieces
bash bots/crowd-pieces.sh table /tmp/pieces
```

# Test companions

`soak.ts` proves the server survives load. `companion-bots.ts` gives you players to
*interact with*: they accept friend requests, party invites and world invites,
and answer chat.

```bash
npx tsx bots/companion-bots.ts --port 9000 --data /path/to/shared-dir --names Ashka,Drels,Vera
```

`--data` is the server's SHARED dir. The bots write the same two rows the SSO
callback writes (an account + a login ticket), so the server's SSO-only posture
is unchanged — no password path is opened.

## When the server runs in a container

A macOS bind mount does not share SQLite's WAL shared-memory, and the world
caches accounts in memory at boot. So mint inside the container and restart it
once, then pass the tickets in:

```bash
docker exec omw-mp node -e '...mint accounts + tickets...' > /tmp/tickets.txt
docker restart omw-mp          # drops the cached account rows
npx tsx bots/companion-bots.ts --port 9000 --names Ashka,Drels,Vera --tickets "$(cat /tmp/tickets.txt)"
```

Bots need a COMPLETED character with an appearance: the shared world refuses
anyone still in creation, which is the right rule for players and just means a
bot has to arrive pre-made.

## Sweep

`sweep.ts` plays as a real client and asserts every social feature end to end
against a running server with bots present:

```bash
npx tsx bots/sweep.ts --port 9000 --ticket <t> --ticket2 <t> --bot Ashka
```

It is idempotent — a rerun finds you already friends / already partied and
passes — except quest ids, which are fresh per run because a repeat of an index
already recorded is non-monotonic and stored without relaying (M6).

`--ticket2` is a second real player, needed because the server relays a journal
entry to everyone EXCEPT its author.
