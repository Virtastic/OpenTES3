# 018: A friend's stray blow on your companion is an assault: it fights them, forks, and can die for the whole party

| | |
|---|---|
| Category | combat; followers and companions; crime |
| Severity | high: a single stray blow can lose a quest companion permanently, for every party member, through a fight its leader never started. It also gives the friend a bounty (an assault) |
| Who | every party in which one player has a follower (a companion, an escort, a hireling) and another player fights beside it |
| Status | fixed (14bac4e45, on OpenTES3 as 9b113f50f), plus the run's fix 14451e8a0 (on OpenTES3 as 1052f30ef): s1334 PASSES with the fixed peer scripts mounted. Both are in release 3c (7328aee8), live |
| Ticket | OT3-1063 (queue item 1 of this pass: "Attacked and FriendHit are shared; can a friend's hits on YOUR follower turn it on you?") |

## The question, and what was really there

- **The premise was checked and is false.** A friend's blows never added to your follower's friendly-hit count:
  - the engine (`mwmechanics/combat.cpp` `friendlyHit`) counted only blows from an attacker the target sides with,
    that is, its leader;
  - `companion.lua` counted per attacker, and only the leader's blows.
- **What did happen is worse.** A friend's blow was never friendly at all. On the sim peer, B (A's party member)
  swings at the mudcrab A's companion is fighting and catches the companion once:
  1. `companion.lua`'s fork verdict (`forkrule.decide`): the companion follows A, not B, so a peaceful unique content
     actor is a **fork**. A copy of A's companion fights B in a phase B and A share (fork.ts sharers: the party in
     the cell). When it dies, it is `dead` for everyone in the fork: A's quest companion is lost.
  2. Where nothing forks (a Respawn-flagged hireling, a runtime follower), `Npc::onHit` ->
     `MechanicsManager::actorAttacked`: `commitCrime(OT_Assault)` puts a bounty on B, and the companion **and every
     follower beside it** start combat with B.
- A harmful spell had a gap of its own. `combat.forkGate` never looked at followers, so even A's own Fire Bite on A's
  own companion forked it. OT3-551 covered melee only.
- **The decision:** a defect for friends. Vanilla forgives a follower its leader's first three blows. In a party,
  the friends fight beside the companion as the leader does, and the server already rules out friendly fire between
  party members (pvp.ts "party").

## Root cause

The peer had no notion of parties. Friendly fire was defined only as "the follower sides with the attacker".

## Fix

- **Server:** `PvpPairs` carries `pt = {playerId: partyId}` for every in-world party member (`pvp-pairs.ts`
  `partyTable`, pushed with every table).
- **Peer Lua:** `avatars.lua` `applyPvpPairs` keeps the party ids. They go to the `mpStory` storage section for the
  Lua, and through `mp.setPlayerParties` to the engine (`MWMP::partyOfPlayer`). Ids are keyed with `%.0f`.
- **Engine:** `friendlyHit` also accepts an avatar whose party is the party of an avatar the target sides with
  (`mwmp/friendlyfire.hpp` `friendlyBy`). The blow is counted **per attacker** (`CreatureStats::friendlyHitBy`,
  cleared by `resetFriendlyHits`), never on the leader's counter. Consequences:
  - a friend can never make the companion turn on its leader;
  - the friend's own 4th blow turns it on the friend, as the leader's 4th does in vanilla;
    (superseded by finding 525: a friend's blows never turn it, the 4th and later are withheld)
  - while the companion is already fighting, every such blow is forgiven, as in vanilla.
- **Melee verdict:** `companion.lua` uses the same rule (`forkrule.friendlyBy`, per-attacker count), so blows 1 to 3
  neither fork nor fight, and the 4th forks as any assault.
- **Spell verdict:** `combat.friendlyLeaders` finds the caster's or the caster's party's leadership of the victim in
  `actors.followersOf`. A harmful spell is then a friendly hit (1 to 3 land natively, through the engine's
  `friendlyHit`), the leader's own spell included.

## Proof

- `server/test/friendlyfire.test.ts` 3/0: the rule compiled with the host c++, plus the wiring in combat.cpp,
  CreatureStats, the registry and the binding. It fails on the old code (no header).
- `server/test/pvp-pairs.test.ts` 13/0: `partyTable`, and `pt` on every push. pvppush and downed-peer pass, tsc
  clean.
- Lua runner 3892/0:
  - `friendlyBy`: the leader, a party member, an outsider, nobody;
  - the companion and peer wiring;
  - B's spells on A's companion forgiven three times, then forking;
  - the leader's own spell, an outsider's, and the spell after the party disbands.
- The C++ was not compiled in this lane (no docker). The coordinator's bake is its first full compile.
- **To prove in a run:** a two-player party with a companion following A. B swings at the companion three times: no
  fork, no fight, no bounty. B's 4th blow turns it on B. A's own first blow afterwards is still forgiven. Written as
  **s1334** (b67ed1d14, branch ot3-fan-sp1063g), not run yet: the coordinator runs it after the bake of 14bac4e45.

## Not changed

- Attacked stays shared (vanilla sets it for any attacker). FriendHit (the dialogue filter) still reads the
  leader's counter, as in vanilla.
- A follower of a player in no party, struck by a stranger, is an assault and a fight, as in vanilla.

## Release-3b proof run (2026-12-01, branch ot3-fan-fix3-crime)

s1334 first failed on release 3b's images: B's first blow forked A's companion.

- The PvpPairs `pt` table reached the peer intact: a debug run on 68b76f61 showed it stored in mpStory 'parties'
  every 2 s (raw `{2=1,3=1}`).
- **Root cause:** companion.lua read it with `section:get`, which in this engine returns a stored table as a
  read-only **userdata**. The `type(parties)=='table'` check in `forkrule.friendlyBy` took the parties for absent, so
  B's blow was no friendly hit. The spell path (`combat.friendlyLeaders`) had the same bug: it called `pairs()` on
  that userdata.
- **Fix 14451e8a0 (on OpenTES3 as 1052f30ef):** `forkrule.partiesFrom(section)` reads a plain copy (`getCopy`,
  falling back to `get`), used by the melee and the spell verdicts; `friendlyBy` also indexes a userdata table.
  Lua runner 3911/0 (the new checks fail on the old code).
- s1334 **PASS** on the h68b76f61 images with these peer scripts mounted (`HARNESS_MOUNT_SCRIPTS=1`): B's blows 1-3
  forgiven, B's 4th forks against B, A's own blow forgiven. Peer Lua: in release 3c (the engine bake carries
  the same files).
