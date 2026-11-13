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
