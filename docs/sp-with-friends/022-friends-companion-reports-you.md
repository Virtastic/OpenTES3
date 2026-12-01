# 022: A friend's companion is a witness against you: it reports your crime and turns on you

| | |
|---|---|
| Category | crime and witnesses; followers; parties |
| Severity | medium: in single player your companion never reports you. With friends, your party member's companion (a hired guard, a quest escort that follows, a recruited NPC) stood beside you as an ordinary townsperson: an assault or a murder in front of it was seen and reported (a bounty), and it was among the witnesses that respond to the crime (with a high Fight or Alarm, a fight with you). The party then has to fight its own companion, and on a unique quest companion that can end the quest for its leader |
| Who | every party where one member has a follower and another commits an assault or a murder near it (peer-side crimes) |
| Status | fixed. Peer side b07924353 (on OpenTES3 as 0937d2ea3, live in release 3c). Client side (theft and pickpocket) 1cada8bc1 (branch ot3-fan-sp1063i), unbaked: engine rebake (C++, client Lua) |
| Ticket | OT3-1063 (queue item: deeper "friendly" rules with friends, after finding 018) |

## Where

- `openmw/apps/openmw/mwmechanics/mechanicsmanagerimp.cpp` `commitCrime` and `reportCrime`. Both build
  `playerFollowers` with `getActorsSidingWith(player, ...)` and pass it to `canReportCrime`, whose
  "Player's followers should not attack player, or try to arrest him" rule exempts an actor with a Follow
  package that is in that set.
- On the sim peer the criminal is an avatar (commitCrime accepts avatars since the MP gate there). Its own
  followers are exempt. The followers of the OTHER avatars of its party were not: they follow another avatar.

## What

1. A and B are in a party. B has a companion (follows B's avatar on the peer).
2. A assaults or murders an NPC within the alarm radius of B's companion.
3. B's companion is a witness: `canReportCrime` passes it (Follow package, but not in A's followers). The crime
   is seen and reported (A's bounty), and in `reportCrime`'s second loop the companion is one of the
   neighbours told about the crime (disposition drop toward A, combat from its Fight term).

## Root cause

Vanilla has one player, so "the player's followers" were all the followers there were. Finding 018 made a
party member's blow on a companion a friendly hit (`mwmp/friendlyfire.hpp` `friendlyBy`), but the witness
test still knew only the criminal's own followers.

## Fix (b07924353)

- `addPartyFollowers(criminal, neighbors, out)` (anonymous namespace in `mechanicsmanagerimp.cpp`): when the
  criminal is an avatar in a party, every neighbour with a Follow package that sides with an avatar of the same
  party (`getActorsSidingWith(actor)`, the parties of the avatars in it, `friendlyBy(false, party, ...) ==
  Party`: the same rule as finding 018) is added to `out`.
- `commitCrime` and `reportCrime` build `notWitnesses = playerFollowers` plus those, and every `canReportCrime`
  call uses it. `startCombat`'s allies (`&playerFollowers`) stay the criminal's own followers, so a victim never
  counts a friend's companion as the criminal's ally.
- A companion that is itself the victim (a friend's 4th blow, finding 018) is exempt as a witness, as the
  leader's own companion is in vanilla: it fights back through the `OT_Assault` fallback (`startCombat`), with
  no bounty.

## Proof

- `server/test/friendlyfire.test.ts` case "finding 022" (4/0 in the file): the helper and its rule, both crime
  functions using `notWitnesses` for every witness test, and never for `startCombat`. It fails on the old code
  (no `addPartyFollowers`).
- C++ not compiled here: the coordinator's bake is the first full compile. Engine rebake and peer image.
- A harness run would be: s1334's setup (A and B in a party, B's companion), A strikes a peaceful NPC beside the
  companion; expect no reported assault from the companion (the victim's own report stands), and the companion
  not in combat with A.

## The client half: theft and pickpocket (1cada8bc1)

Theft and pickpocket are judged on the thief's own client (`commitCrime` with `getPlayer()`). There B's
companion is a copy that follows B's puppet (`actors.lua` MP_ActorAI resolves the follow target locally), so it
was a witness to A's theft: a bounty for A, and the companion among the witnesses. The client had no party table
in the engine (PvpPairs `pt` goes to the sim peers only) and no puppet-to-player map.

- **Party table on the client:** `global.lua` MP_PartyState hands the engine the client's own party
  (`forkrule.partyTableOf`: the online members' player ids, keyed as PvpPairs `pt` is) through
  `mp.setPlayerParties`. Only on a client; the peer keeps PvpPairs `pt`.
- **Our own id:** `mp.setLocalPlayer(net.playerId)` on Joined and on every PartyState (`MWMP::localPlayer`).
  A session reset forgets both.
- **Whose puppet:** `puppet.lua` passes its `playerId` to `mp.setPlayerPuppet` (`MWMP::playerOfPuppet`).
- **Engine:** `addPartyFollowers` resolves each body with `playerOfBody`: `getPlayer()` gives `localPlayer`, an
  avatar gives `avatarPlayer`, and a player puppet gives `playerOfPuppet`. On the peer nothing changes
  (`localPlayer` stays 0, as the dummy's id was).

### Proof

- `server/test/friendlyfire.test.ts` 5/0: the new case (resolver, registry, bindings) fails on the old code.
- Lua runner 3920/0: `partyTableOf`, the PartyState handler on a client (its party and id) and on the peer
  (nothing), the reset and join wiring, and puppet.lua's id. They fail on the old code.
- C++ not compiled here: the coordinator's bake is the first full compile. Engine rebake (C++, client Lua).
- A harness run would be: A and B in a party, B's companion following B; A steals an owned item in front of the
  companion only (no other witness). Expect no bounty for A and the companion not in combat with A. The same
  with a stranger's NPC beside it: a bounty, as in vanilla.
