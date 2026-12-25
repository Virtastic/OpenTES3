# Peer cluster runbook (OT3-501, Stage 2: several local sim peers in one world)

What it is: `[simPeer.cluster]` runs N headless engines ("slots" `c0 .. c{N-1}`) inside the one
world process's container instead of one. Each slot owns 4x4-cell patches of the map ("clusters",
plus the interiors behind their doors) by load; a cluster moves between slots by a live handover,
and a dead slot's clusters fail over. Code: `server/src/peers/cluster.ts`, `server.ts simPeerPass`,
peer Lua `actors.lua` (SimPrepare / SimFreeze) and `avatars.lua` (avatar handover).

Why: one peer holds about 72 cells at real time; 30 spread-out players need about 162
(`docs/CAPACITY-2026-11-16.md`). Three slots were projected at 60-75 cells each.

**Status on 2026-11-16: reviewed and unit-tested with fake peers; never run against a real
engine.** It is off by default and stays off until the soak in section 2 passes. Remote peers
(Stage 3, `[[simPeer.remotePeers]]`) are not covered here.

---

## 1. What must be true before turning it on

1. The engine and peer images are baked from a head that contains the OT3-501 review commits
   (client Lua changed: `avatars.lua`, `avatar.lua`). `grep -c reseed play/openmw.data` must not
   be 0 on the engine image the peer was built with.
2. The soak in section 2 passed on an idle machine.
3. The maintainer said yes to the deploy that carries the config change (section 3 changes a live
   config and restarts the world container; AGENTS.md "Deploying v2").

## 2. The soak that validates it

One step, 30 bots on 20 separate cells (the case one peer cannot hold), three slots, each pinned
to its own core. About 7 minutes. Idle machine: no sweep, no bake (`free -g`, load under 3).

```sh
cd server
MWDATA_DIR=$PWD/../play/mwdata PIN_CORES=2,3,4 OSG_STATS=1 \
  bots/run-playtest-soak.sh --image openmw-mp:tier2 --out <dir> \
    --profile playtest --capacity --only spread30 --cluster 3
```

The script takes `/tmp/omw-build.lock` itself and refuses to start while a bake or sweep holds it
(do not wrap it in `flock`: the lock is not re-entrant).

- `--cluster N[:S]` writes `[simPeer.cluster] enabled = true, peers = N, spares = S (default 0),
  rebalanceSec = 60, imbalance = 2, moveCooldownSec = 300` after the playtest keys; `PIN_CORES`
  becomes `[simPeer] cpuCores`. The playtest profile keeps the admission valve
  (`admitHeldCellsPerPeer = 72`, `admitMinSimReal = 0.9`). Add `PHASE_TABLES=<dir>` when the image
  has no tables. `--dry-run` prints the plan and touches neither docker nor the lock.
- The script waits for **every** slot's peer (`omwmp_peer_up{region="cN"} 1`) before a bot
  attaches. Without that all 30 bots land on `c0` (the only slot live for the first ~11 s) and the
  step measures one overloaded engine.
- Second run, same images, for the failover half of the gate:
  `bots/run-playtest-soak.sh --image openmw-mp:tier2 --out <dir2> --stage2` (4 slots + 1 spare,
  60 spread bots, then a `kill -9` of one peer at 150 s).

**Pass** (read `<dir>/01_spread30/`: `metrics.after.txt`, `server.log`, the verdict line):

| what | where | want |
|---|---|---|
| every slot at real time | `omwmp_peer_sim_real_ratio{region="c0|c1|c2"}` | each >= 0.95 (one peer read 0.61 here) |
| the load is spread | `omwmp_peer_held_cells{region}` | no slot over ~75; the three sum to about 162 plus border overlap |
| one holder per cell | `server.log` | no `actor.dropped` storms, no `simpeer.cells_unsimulated` after the start, no `authority.silent_peer` |
| handovers work | `omwmp_cluster_handovers_total{result}`, `omwmp_cluster_handover_gap_seconds` | `ok` or `timeout_load` only; gap p99 < 1 s; no `aborted` |
| avatars follow | `omwmp_avatar_peer_handovers_total`, log `region.avatar_handover` | grows with border crossings; bots' health does not jump at a crossing |
| no engine fault | `simpeer.crashed`, `simpeer.output` at warn | none; no Lua error naming `MP_SimPrepare`, `MP_SimFreeze`, `reseed` |
| memory | `docker-stats.txt`, peer RSS | under the 6 GB cap; note the per-slot RSS for section 3 |
| the valve | `omwmp_sim_busy_refused_total` | 0 while slots are under 72 cells |

`timeout_load` is expected for many handovers: the peer reports a cell loaded only once one of
its actors is active, so a cluster with an actor-less cell (sea, wilderness) waits out
`loadTimeoutMs` (4 s) by design. It is not a failure; `timeout_snapshot` on most handovers is
(the old peer is not answering SimFreeze).

For the `--stage2` run: after the kill, `cluster.moved why=failover` (or `simpeer.spare_promoted`)
within `failoverGraceSec` + one pass, every cell held again (`omwmp_peer_held_cells` sums back),
no `cells_unsimulated` line left standing.

**If it fails:** the cluster stays off. File what the log shows on OT3-501; section 6 lists what
the unit tests could not see.

## 3. Turning it on (the 8-vCPU VPS)

The VPS is shared (v1 and other tenants) and the world container already runs Node (gateway +
world) and one engine. Plan the cores and memory first:

- **Peers: 3, spares: 0 to start.** 3 slots x ~72 cells covers the 162-cell spread case. A spare
  is one more idle engine (~0.45 GB) that saves an ~11 s cold start after a crash; add
  `spares = 1` once the soak numbers say memory allows.
- **Cores: one per peer, none shared with Node.** `cpuCores = [5, 6, 7]` (with a spare:
  `[4, 5, 6, 7]`). The supervisor gives each started peer the first listed core no running peer
  uses (`taskset -c`); a peer with no free core runs unpinned. Pinning keeps the three engines
  off each other; it does not reserve the cores from the box's other tenants. Before choosing,
  check on the box (read only): `nproc`, `docker inspect opentes3-mp --format
  '{{.HostConfig.CpusetCpus}}'` (empty = all cores visible), and what v1 is pinned to.
- **Memory: ~0.45 GB per idle peer, 0.5-0.9 GB loaded** (the single peer was 877 MB at 162
  cells; a slot at <= 72 cells should sit near 0.6 GB). Budget `0.3 GB (Node) + peers x 0.9 GB
  + spares x 0.5 GB` = about 3 GB for 3 + 0. Check the container limit
  (`docker inspect opentes3-mp --format '{{.HostConfig.Memory}}'`, 0 = none) and the box's free
  memory (`free -g`); raise the limit in `/opt/opentes3-mp/docker-compose.prod.yml` if it is lower.

Config (`/opt/opentes3-mp/data/config.toml`, owner-only, edit through `sudo -n`):

```toml
[server]
maxPlayers = 256                # decided 2026-12-22, with or without the cluster

[simPeer]
admitHeldCellsPerPeer = 72      # keep the valve: per SLOT now (3 slots = 216 cells)
admitMinSimReal = 0.9
cpuCores = [5, 6, 7]            # one core per slot

[simPeer.cluster]
enabled = true
peers = 3
spares = 0
rebalanceSec = 60               # the soak's values: slower and calmer than the defaults
imbalance = 2
moveCooldownSec = 300
```

**100 players (OT3-697): 5 slots + 1 spare.** The block is in `deploy/config.playtest.example.toml`
under `[simPeer]`, commented out, with its arithmetic: each slot ~0.95 core at the 72-cell budget,
Node 0.1-0.3 and Caddy ~0.2 of the ~6.5 vCPU OpenTES3 gets, so 5 slots leave about one core of
headroom (6 would leave none); `cpuCores = [2, 3, 4, 5, 6, 7]` (one per slot and one for the
spare); `maxPlayers = 100`; the valve unchanged (72 cells per slot = 360 cells, about 40 separate
areas); ~5.5 GB worst case (5 x 0.9 + 0.5 spare + ~0.5 Node). It does not help one crowded town:
a 4x4 patch is never split, and ~100 avatars in one place cost one slot ~1 core on their own.
Soak it first at that size: `SOAK_MEM=8g PIN_CORES=2,3,4,5,6,7 bots/run-playtest-soak.sh ...
--profile full --capacity --only cap100_mixed,cap100_hub --cluster 5:1` (default config, no valve;
the 6 GB default cap is too tight for six engines), then section 2's spread30 with `--cluster 5:1`.

Rules the config loader enforces: not together with `[[simPeer.regions]]`; `peers` 2..64;
unknown keys are refused at boot. `[server] measuredCapacityPerRegion`, when set, is multiplied
by the slot count to give the effective `maxPlayers`; leave it unset until a soak measured it.

Apply: it is read at boot only, so it takes a restart of the world container, and that goes
through the normal deploy path with the maintainer's go-ahead. `deploy/deploy-compose.sh` runs
the config check: `simpeer.cluster` is an **ERROR under `--config-profile playtest`** (the deploy
stops) and a WARN under `production`, so deploy with `--config-profile production` and read the
warning. Always `--dry-run` first.

After the start, expect in the log, in order: `simpeer.spawned key=c0 cpu=5`, `simpeer.ready`,
then `c1`, `c2` one at a time (~11 s each; one cold start at a time). Until `c1` is up every
cluster goes to `c0`; the valve caps it at 72 cells and later entries into new areas wait in the
client's SERVER_FULL redial until the next slot is live. That is the intended start-up behaviour.

## 4. What to watch

Dashboard (`/admin` overview): `peers` has one row per slot (`c0`..) then the spares, each with
its connected engine, held cells, frame p50/p99, sim/real and actor count; `cluster.slots` shows
live / clusters / score per slot and the handover in flight; each player's row names the slot
that simulates them.

Metrics and log lines:

| signal | healthy | act when |
|---|---|---|
| `omwmp_peer_up{region}` | 1 for every slot | a slot at 0 for more than a minute: read `simpeer.crashed` (`fatal` / `lastOutput`) |
| `omwmp_peer_sim_real_ratio{region}` | >= 0.95 each | one slot low for minutes while others idle: the rebalance is not keeping up (lower `rebalanceSec`, or it is one hub cluster, which cannot be split). Placement and relief (section 6, OT3-705) balance by CELLS against `admitHeldCellsPerPeer`; a slot low with fewer cells than the others is the score-based rebalance's job (`rebalanceSec`) |
| `omwmp_peer_held_cells{region}` | under ~72 each | all slots near 72: the world is full; `omwmp_sim_busy_refused_total` will climb (lower `/live maxPlayers`, or add a slot at the next restart) |
| `omwmp_cluster_handovers_total{result}` | `ok`, `timeout_load` | `timeout_snapshot` or `aborted` repeating |
| `omwmp_cluster_handover_gap_seconds` | p99 < 1 s | over 2 s: players at that border see actors stall |
| `omwmp_cluster_moves_total{why="failover"}` | 0 | any: a slot died; find its `simpeer.crashed` |
| `omwmp_avatar_peer_handovers_total` | grows slowly | a player reports health/magicka jumping when walking: check `region.avatar_handover` around that time |
| `simpeer.cells_unsimulated` | only for seconds after a slot dies | standing: a slot is down and nothing took its cells |
| `simpeer.crashed` on different keys right after `cluster.moved why=failover` | never | a cluster that kills whichever engine takes it (a bad cell): turn the cluster off (section 5) and keep the log |
| `simpeer.crash_loop` | never | one slot died five times while starting. With another slot up, it alone is retried every 5 minutes and its cells go to the others (finding 617): read its `simpeer.crashed` lines |
| `simpeer.disabled` | never | no healthy slot is left, or a peer was refused for its content or engine: every slot is stopped and recovery probes one peer at a time. The world is unsimulated until it recovers. Treat as an outage; `server/README.md` "When the sim peer dies" |
| `sim.busy_refused` | rare | frequent with sim/real at 1.0: the 72 budget is too tight for this box |

Staff tools that work per slot: the dashboard's rolling peer restart restarts the slots one at a
time (each slot's clusters fail over, or its spare takes it, while it is down). `[simPeer]
slowRestart` judges each slot separately.

## 5. Turning it off

It is a config switch, read at boot:

```toml
[simPeer.cluster]
enabled = false
```

(or delete the table) and restart the world container through the deploy path, with the
maintainer's go-ahead. Remove or shorten `cpuCores` to one core if you want the single peer
pinned. Nothing in the saved data depends on the cluster: cluster ownership, handovers and the
avatar bookkeeping are in memory only; cell docs, player docs and the world doc are the same with
one peer or many. The single `world` peer then claims every held cell from the cells' last stored
snapshots, as after any restart.

There is no live toggle. If a slot misbehaves and a restart must wait: the dashboard's rolling
peer restart replaces every engine without restarting the world.

## 6. What changed in the 2026-11-16 review, and what is still unknown

**OT3-705 (2026-11-17), placement by cells.** The scale100 spread100 soak (`--cluster 5:1`, 72-cell
budgets) left `c1` and `c2` at 99 held cells (sim/real 0.43 / 0.42) while `c0` 15, `c3` 9 and
`c4` 30: all 100 bots joined within 2.7 s, before any rebalance, and the first assignment went by a
score that did not see them (held cells start 1.5 s after a join, `JOIN_SETTLE_MS`; each new
cluster added 1 to its slot's score, not its 9 cells) and followed neighbour affinity onto the
loaded slots. The rebalance then moved one cluster per `rebalanceSec` (60 s): five in ten minutes.
Now (`peers/cluster.ts` RULES):
- load is CELLS, the valve's unit, without lag: held cells + every player's 3x3 footprint +
  cells reserved by a placement in the last 30 s;
- a placement (every entry the valve admits, every player each pass) assigns its whole footprint
  together, to the slot that has the rest of it if that has room, else to the slot with the most
  headroom; a burst spreads because each placement is counted at once;
- relief: a slot over `admitHeldCellsPerPeer` gives a cluster (cold first, then nobody in it) to
  the emptiest slot that stays under the budget, in the next pass, one handover at a time, each
  cluster then cooled for `moveCooldownSec`;
- with a cluster the valve queues an entry only when EVERY slot is busy.
Replayed over the soak's own placements (`cluster.test.ts`): 45-54 cells per slot, nobody queued;
at a 40-cell budget, 3 of 100 queued and every refusal came with all five slots busy.

**Measured after that fix (2026-11-17, OT3-308):** spread100 on `--cluster 5:1` with 6.5 cores held 1.000 / 1.000 /
0.998 / 0.997 / 1.000 over the five slots. So N engines in one container run for ten minutes at real time
(point 1 below, for bots). What is still missing before the switch, and the quest soak: `CAPACITY-2026-11-16.md`
section 7.

Fixed, each with a test that fails on the head before it (`server/test/cluster.test.ts`,
`regionhandoff.test.ts`, `soak-profiles.test.ts`, the Lua runner):

- A new cluster could land on a slot the admission valve calls busy while another had room.
- Held cells nobody stands in (a neighbour's ring) were flipped to another slot with no load
  wait and no fresh snapshot; a grant was followed in the same step by a second move chosen on
  the scores from before it.
- An interior always became a cluster of its own on the least-loaded slot (the door was learned
  after the first ownership read), so every door crossed a peer boundary.
- A peer's own avatar standing in another slot's cell was granted it when dormant, or inherited
  it when the owner left, ahead of the map.
- A slot that streamed no actor frames (empty cells, or still loading) was weighed 4x as "slow"
  and clusters were moved off it.
- A revive or respawn stood the avatar up on the cell's peer only; every other peer kept a corpse
  of the player and would have reported them dead on becoming canonical.
- The new canonical peer of a player (border crossing, handover, failover) kept its join-time
  body: bars, inventory, skills, level, phase tag. It now gets the character marked `handover`
  and seeds bars and damage again; mid-session changes reach every peer near the player.
- The cluster soak attached its bots before the second slot existed.

**Still unknown until it runs against a real engine** (unit tests use fake peers that load
nothing):

1. **N engines in one container.** They share one `--user-data` and config dir. OpenMW turns
   navmesh-cache writes off for every process after the first on the same `navmesh.db` (its own
   guard; `server.ts` quotes the log line), so slots after `c0` cannot extend the cache and pay
   navmesh generation in CPU for cells the cache lacks: watch their frame p99 after cell loads.
   `openmw.log` is written by all of them (the server's `simpeer.output` lines are per slot and
   are the ones to read); the OSG stats file is already per slot. Anything else shared there has
   never been observed or ruled out.
2. **Cold-load stalls.** A slot granted a cluster (failover, a spare promoted into a dead slot,
   a first assignment) holds it before it has loaded it. How long actors stand still, and whether
   75 s of silence ever trips the silent-peer restart on a big failover, is unmeasured.
3. **The Lua halves**: `MP_SimPrepare` / `reportLoaded` / `MP_SimFreeze` and the `handover`
   reseed are covered by the Lua runner with stubs only.
4. **A body on every peer.** Each engine keeps an avatar of every player, parked in cells it has
   not loaded. Cost per slot and the behaviour of an avatar teleported into an unloaded cell at a
   handover are engine questions.
5. **Active spell effects: handed over since finding 865, not run.** Every slot hears the player's own effects as they
   begin and end. What others put on a player (a friend's Shield, an enemy's Drain) is told to each slot that starts
   to drive the body, with the time it has run. A body parked in a cell the slot has not loaded takes them once the
   cell is loaded. s2015 reads the engine's own list after a restart; a crossing needs a harness with two slots.
6. **Hit credit across a boundary: closed by finding 860, not run.** The server keeps who struck an NPC, and the
   kill counts them on whichever slot it dies.
7. **World-class scripts run on every slot.** The new-game scripts run once (tested); global
   scripts in the world's list run on each engine, and a world global written by two engines is
   settled by per-name sequence (last accepted wins). No case is known to diverge; none was run.
8. **Start-up skew** (section 3) and the rebalance pace (one cluster per `rebalanceSec`) under
   real joins. (Relief by cells acts every pass since OT3-705; the score rebalance is unchanged.)
9. **`timeout_load` share** (section 2) and the real handover gap.
10. **CPU pinning on the shared VPS**: `taskset` inside the container and the box's other
    tenants on the same cores.

## 7. 2026-12-22: what is missing before it can be switched on, and the stages (OT3-2054)

Nothing here is switched on. Turning the cluster on, a restart of the live world, and any new server or
cost are the maintainer's decisions.

### Who owns what with several slots

| fact | owner | state |
|---|---|---|
| an NPC, creature, door or container of a cell | the slot that holds the cell's 4x4 patch | one holder per cell, tested with fake peers |
| a player's body | the slot that holds the cell the player stands in; the other slots' reports about that body are ignored | tested with fake peers |
| journal, topics, factions, loot, kills | the server, per character | not touched by the number of peers |
| a script variable | the server; the last accepted write wins | since finding 616 a write by one slot's script reaches the others |
| a global script that a quest starts | every slot runs it | see "world scripts" |

### Missing, by area

| area | state |
|---|---|
| **Borders: companions and fights** | Fixed in code (finding 615), never run on a real engine: whom an NPC follows or fights goes with it |
| **Borders: spell effects on a player** | Fixed in code (finding 865), never run on a real engine: section 6 point 5 |
| **Borders: who hit an NPC** | Fixed in code (finding 860), never run on a real engine |
| **Borders: a guard's arrest** | Fixed in code (finding 863), never run on a real engine: a chase to arrest is repeated to the new slot like a fight |
| **Borders: private copies** | Fixed in code (finding 864), never run on a real engine: place, fight, mood and effects of a quest fight's copy go with it |
| **Borders: conversations** | Fixed in code (finding 866), never run on a real engine: an NPC somebody talks to stays parked. Open: a private copy that is not stood up yet |
| **Borders: NPC against NPC** | Open, by reading only: a fight between two NPCs is not repeated to the new slot. They fight on if they notice each other again |
| **Borders: a spell or arrow in the air** | By reading only: the real one flies in the engine that fired it. If that engine dies it is a miss. What it does to somebody who crosses meanwhile was not looked at |
| **Borders: doors, locks, the dead** | No defect: a slot asks for the cell's record when it is granted the cell (`actors.lua`), and that answer carries the private quest copies |
| **Parties split over slots** | Works by design: members in one patch share a slot, members in different patches do not need to. Companions follow since finding 615. Not run |
| **World scripts** | Low risk in the retail game. Of 116 global scripts, 114 belong to a character and are not run by the peer when script classes are on; the other two are new-game scripts and run once (tested). A script started on one slot is stored but not told to slots already running; they get it at their next restart. With script classes off this matters more: turn them on first |
| **Restart of one slot** | A dead slot's cells go to the others after 5 s from a snapshot at most 5 s old. Since finding 617 a slot that cannot start no longer stops the healthy ones, and since finding 867 one that had been running is started again after 1 s, not 15. A slot that hangs is noticed after 75 to 135 s, and its NPCs stand still that long. The pause a player sees is unmeasured |
| **Cost of the other slots' players** | Every slot moves a body for every player and reports on all of them; the server throws away the reports about players another slot owns. Estimated 3 to 4 ms of a 50 ms frame for each 100 such players, not measured. It matters at 200, not at 100 |
| **A crowd in one place** | The cluster does not help. A 4x4 patch is never split |
| **Real engines, real browsers** | Bots only, once, on 2026-11-17. No browser has played on a cluster and no harness scenario starts more than one peer |

### Stages

| stage | what | brings | needs |
|---|---|---|---|
| 0 | Done in code on 2026-12-22 (findings 860 to 867). Nothing of it has run on a real engine: s2013, s2014 and s2015 do, with one simulator | a crossing nobody notices | the peer image, those three scenarios, then stage 1 |
| 1 | The bot runs of `CAPACITY-2026-11-16.md` section 8, then `--stage2` (a slot killed on purpose) | the numbers for every stage below | an idle laptop, one peer image |
| 2 | A browser run with 3 slots: walk a companion over a border, fight over it, cross under a Shield, kill a slot with a player in it, and the journey scenarios | proof that players do not see it | a harness switch for `[simPeer.cluster]` (does not exist) |
| 3 | Live, 3 slots and no spare, `maxPlayers` unchanged | about 24 separate areas at full speed instead of 8 | the maintainer's yes, about 3 GB for the container, one core a slot |
| 4 | Live, 5 slots and 1 spare | 100 players over about 40 areas | the maintainer's yes, about 5.5 GB, nearly all of the 6.5 cores |
| 5 | 6 to 8 slots | 200 players spread out, if stage 1 says so | a larger box or a second one: a cost, the maintainer's decision |

Going back is one config key and a restart (section 5). Nothing saved depends on the cluster.
