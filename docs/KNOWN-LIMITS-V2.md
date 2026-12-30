# Known limits and 2.0 decisions (movement, transport, group content, quest scanner)

Decided 2026-11-13 under the maintainer's delegation (see `docs/DECISIONS-V2.md` on branch
`ot3-d1-decide`). Each section says what ships, what is deliberately not done, and where to look.

## OT3-401 Movement is client-declared; no fly or fall check

What ships: the client owns its position (`[limits] clientAuthority`, default true). The server
bounds every move with one generous envelope (12000 u/s horizontal, 25000 u/s vertical, a post-stall
burst judged against the pose before the stall), counts `omwmp_implausible_moves_total`, reach-checks
interactions against content ref positions, and corrects a refused move.

Why there is no peer-vs-client divergence check: under clientAuthority the avatar is *placed on the
client's poses* (`handleMove` forwards each accepted pose to the peer) and the server ignores the
peer's own pose stream (`handleAvatarMoveBatch` returns early). The peer's body therefore stands
where the client said it stands, so comparing the two measures nothing, and a fly hack moves both.
A divergence check only has meaning with `clientAuthority = false` (the peer replays inputs); in
that mode the peer's pose is already canonical and the client is reconciled to it, so a diverging
client is corrected, not merely observed.

Decision (OT3-421): observe during the playtest, no snapping. What exists to review: the
implausible-move counter and the `move` anomaly, `/flags`, the `positionClaimCheck` and `reachCheck`
counters. Not built, and needs engine/peer work: a peer ground ray for fall-damage estimates (fall
damage is the client's `hp.fall` claim, a loss only, so a forged claim only hurts the cheater) and
fly detection (airborne with no Levitate/Jump/Slowfall effect for N seconds). Revisit when a
playtest shows a real fly or no-fall cheater.

## OT3-402 WebSocket over TCP; melee has no latency compensation

What ships: one WebSocket per player (`net/ws.ts`). TCP loss stalls every stream on that socket
together (poses, NPCs, events) until the retransmit; lossy frames (poses) merge on backpressure
(`net/connection.ts`), so a stall ends with the newest state, not a replay. Nagle is already off
(the `ws` library sets TCP_NODELAY on every socket). Compression is only for frames over 512 bytes.

Melee: a hit resolves on the holder's current state, with no rewind. With about 100 ms of playout
delay plus the round trip, a swing at a moving NPC lands where the NPC is on the holder's peer, not
where the attacker saw it. A player on 150 ms RTT misses more than in single player.

Decision: accept TCP for the beta and 2.0; do not rewrite the transport. Measure first: `net/netdelay.ts`
(env-driven delay/loss shaper for the harness) reproduces loss and latency; the heartbeat ping already measures RTT per socket
(`socketRttMs`, `net/ws.ts`) and `omwmp_pong_timeout_drops_total` counts sockets lost to silence. Re-evaluate WebTransport datagrams for poses only
when concurrent players pass about 500 or the playtest shows stalls on ordinary links. Latency
compensation for melee (rewinding NPC position by the attacker's RTT) is a peer C++ change and is
not scheduled. For testers: PLAYTEST.md lists it under known limits.

## OT3-403 Group content: three plugins off by default, no group scaling

What ships: `bounty-board` (chat only, no board panel), `festivals` (chat plus one gift) and
`world-events` (one event, in memory) are in the plugin list, each with `enabled = false` in its
own table of `config.default.toml`. Parties exist for travel and kill credit only.

Decision for 2.0: leave all three OFF by default and unfinished; they are not part of the 2.0
promise. An operator may enable ONE world event in ONE region deliberately for a playtest
(`[worldEvents] enabled = true`); it spawns hostile creatures next to players and pays gold, so
staff must be watching. No group scaling in 2.0: levelled spawns follow OT3-419 (party anchor's
level, personal loot copies), which is where group scaling lands first. Bounty board panel,
event scaling by party size and a first group dungeon (OT3-73) are phase 4.

## OT3-663 Levelled spawns: whose level a list rolls at

A levelled creature list rolls once, on the sim peer, when the peer loads the list's cell
(`creaturelevlist.cpp`, `actors.cpp nearestAvatarLevel`). It is not rolled again for the next
visitor: only a reload after the creature died and the corpse delay passed re-rolls it, or a peer
restart. The peer loads the 3x3 around every player, so most cells load as a neighbour of the cell
a player stands in. The level used:

| when the cell loads | level |
|---|---|
| a player's body is already in the cell: the cell they teleport, travel, recall, respawn, log in or step through a door into | the **lowest** level among the bodies in it (OT3-97, OT3-598); in practice the first to arrive |
| nobody is in it: a neighbour cell of a walking player, the ring around an arrival | the **nearest** avatar the peer is simulating, at any distance; for a group walking together, whoever is nearer each list, not the lowest |
| a ring cell that loads before the arrival cell (the ring loads in order of distance from the peer's own dummy) | the arriving player is not counted; the nearest **other** player anywhere, or with nobody else the dummy's level 1 |
| the cells around `startCell` at peer boot | the dummy's level 1 |

So "a L2 and a L20 in one cell get L2 spawns" holds for the cell a player arrives in, and a
veteran walking in afterwards changes nothing (s199). It does not hold for the cells a mixed group
walks into, and an area keeps the level of whoever loaded it first. Levelled item lists (container,
corpse and merchant loot, OT3-599) use the same lookup from the holder's cell. Rows 2 to 4 are
read from the code, not yet seen in a run (s199 prints row 3 without asserting it). Nothing here
is fixed in the images baked from fa334381; the fix and the product call (lowest in the ring, or
OT3-419's party anchor) are OT3-663, open.

## OT3-359 Quest scanner blind spots

`server/tools/scan-quests.mjs` builds the phase tables (which quest effects change which refs for
whom). Anything it cannot attribute is treated as shared: one player's quest changes the world for
all. The blind spots:

| blind spot | effect in play |
|---|---|
| unresolved StartScript targets and effect targets (not placed, spawned, typos) | the effect is not tabled; shared |
| unattributed effects (no stage or journal gate; most are gated by globals) | accepted at any stage by the S7 check; shared |
| commands with no table entry: Rotate, SetAngle, PlayGroup, ModRegion, SetScale, SetWind | the change lands in the shared world (Akula's doors, region weather) |
| runtime refs: PlaceAtPC / PlaceAtMe, levelled lists | no table can name them; shared unless forked (OT3-416) |
| dialogue gates other than Journal (Dead, Item, Rank, globals) | effects behind them are unattributed |
| tables built from the files given on the command line only | any mod's quests are untabled and shared unless the server's real load order is scanned |
| faction tagging: only quests with a faction giver/rank are tagged `faction` | the rest are `side`; a faction quest tagged `side` is eligible to anyone |

The scanner now REPORTS these as counts: `phase-scan-report.json` has a `blindSpots` object
(statements per uncaptured command, quests tagged faction vs total, unresolved by reason,
unattributed and how many are globals-gated, StartScript unresolved) and prints one `Blind spots:`
line at the end of a scan. Run it against the server's real load order to get the counts for mods.
Runtime census (`phase.effect_unexpected`, `world_unattributed` by script id) is the metric side of
the same ticket and is separate work; extending capture to Rotate/SetAngle needs a new effect kind
in the tables and the peer.

## OT3-557 In-memory state a restart or a crash loses

The restart-state audit (OT3-546, OT3-555, OT3-556) moved what a deploy used to lose onto disk or
into a file the next boot reads once. A **graceful** restart (SIGTERM, `/restart`, every deploy)
keeps resume tickets, downs, departures, refusals and staff flags, and (OT3-557) the dropped-talk
notes that admit a conversation's replayed ActorDisposition (`dropped-talks.json`; after a crash `PlayerDoc.lastTalk`, finding 2530). A merchant purse
op is journalled with the character like a container take (`persist/atomic.ts`), so its Ack never
runs ahead of world.db. What is still memory only, and why that is accepted:

| state | lost on | effect | why accepted |
|---|---|---|---|
| resume tickets, downs, departures, refusals | crash only (the files are written at close) | resume falls back to a fresh sign-in; a down comes back as one plain respawn; a redeclare of a dropped or stored item across the crash is not counted (traded items are: the departures of the last hour's trades are rebuilt from trades.db, OT3-673); staff lose the recent refusals | a crash is not player-triggerable; nothing here holds items or gold |
| world facts from one-shots (ObjectLock/Trap/Enabled, ModRegion, shared NPC member vars) | crash inside the 45 s cell sweep | a door relocks, a trap or disabled ref comes back, region weather reverts | crash only; no item or gold moves (every item and purse move is journalled, and since finding 2590 an actor that walks into another room with a pack or an owner is written with both rooms or neither; before that a pack animal and its load could be lost or doubled, by an item move in one of the two rooms or by the last player leaving one of them) |
| bounty-board progress, world events | any restart | the board's progress and a running world event reset | both plugins are off by default (ponytails) |
| social lastSummonAt, PvP flag cooldown, helper/inspect/report rate windows | any restart | the window starts over | a player cannot cause a restart, so it is no exploit |
| itemsource credits (observe only) | any restart | a gain straddling the restart counts as unexplained | metric noise; observe mode decides nothing |
| trade ids | any restart | ids restart at 1 per process, so trades.db `doc.id` repeats across restarts | live trades are found by player, never by id; the ledger's rowid is unique |

## OT3-130: a roll the sim peer never answers is credited from the first player (accepted 2026-11-18)

Levelled lists and Random rolls run per engine, so the item ledger takes counts from the holder or the
sim peer, never from a client. One exception remains: when the peer never answers a roll (it is down or
does not hold the cell), the first player's own roll is credited. It is bounded to that one roll, logged,
and rare; accepted for the beta (coordinator decision, product calls delegated by the maintainer).

## OT3-2634: a friend's hireling who dies gives each friend beside it its gear (finding 1425)

Friends who lead out the same NPC one after the other, and lose it each time, all find its gear each time. It is worth 33 gold at most (Mitanne
Limax's clothes; the slaves 23 or less): only the 155 followers no quest names are concerned, by their retail records.

## OT3-1063: where enemies and townspeople differ from the original on purpose (written down 2026-12-23)

This is how it is built. The maintainer has not been asked about each; every one is a question of balance or taste, so none was changed.

| behaviour | original | here |
|---|---|---|
| whom an enemy attacks | the nearest of its enemies | who has done it the most harm (threat table, `[aggro]`, OT3-1077): it changes over at 110 % close by and 130 % from afar. Guards, people on a chase and those who fight somebody with a bounty go by the nearest |
| an enemy whose players have all gone (farther than 4,096 u, another room, dead, unseen for 10 s) | keeps its wounds and its anger | calms down and is whole again (`resetHeal = true`) |
| somebody who strolls past and greets you | stops and turns to you | speaks and walks on: they are the same person for everybody. Whoever stands still turns to you, on your page only |
| outdoors with players in about 15 places and more | every walker plans over the navmesh | beyond the players' circles they walk by the path grid or straight on (finding 1750). Twice the tiles (4,096 of 1,024 polygons) would be possible, for about 14 MB more for each body size, computed |

## OT3-2308: endings that ask for a pack without the dead person's quest item (written down 2026-12-23)

Whoever kills somebody with a quest item has that item in the pack at once, or after the grace of a shared body (OT3-337, OT3-338); in the
original it lies on the body until somebody takes it. It is bound (OT3-410): the server refuses to let it go on the ground or into a
merchant's stock. It can be laid into any chest that is no merchant's, which is the character's own copy (OT3-367, `trade-put.test.ts`). So
the endings below stay open. Read in the game's lines and in our code; not played in a browser.

| ending | what the line asks | what the player does here |
|---|---|---|
| `fg_debtorc` 200 | Nar gro-Shagramph dead, no juicedaw ring in the pack | lay the ring into a chest, then speak to Lorbumol; with the ring he asks for it and handing it over writes 100 |
| `ms_apologies` 110 | Trebonius dead, his potion not in the pack | lay the potion into a chest, or drink it; with it the talk writes 100 and pays |
| `b4_killwarlovers` 42 | the heart given last, after robe and axe | lay the heart into a chest until the axe is given: the line about the heart comes before the one about the axe |
| `b4_killwarlovers` 43 | the axe given last | nothing: robe, heart and axe given as the lines offer them end here, in the original too |
