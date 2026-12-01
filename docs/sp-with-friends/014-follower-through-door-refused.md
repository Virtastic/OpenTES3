# 014: A follower just through a door is "streamed in another cell": talking to it or hitting it is refused

| | |
|---|---|
| Category | anti-cheat false positive; followers; doors |
| Severity | low-medium: a refusal (always, not by `[limits] reachCheck`) and a moderation note (`ref_cell`) against an honest player, for about a second after every door a follower takes, longer while the peer loads the new cell |
| Who | every player with a follower (a companion, an escort) who has a friend left behind in the cell they came from |
| Status | fixed, unbaked: ffa9d5179 (branch ot3-fan-sp1063e), peer image (server) |
| Ticket | OT3-1063 (the anti-cheat audit, item 3 of the previous pass) |

## Where

- `server/src/core/worldstate.ts` `actorRefs` (#364): the cells each actor was streamed in, sampled from one
  `ActorMoveBatch` in twenty (about one a second) and kept `ACTOR_REF_TTL_MS` (ten minutes). An entry left early
  only when its whole cell emptied (`onCellVacated`).
- Readers: `refClaim` (OT3-566: `DialogueLock`, `ScriptActivate`, `MemberVarUpdate` claims; "actor streamed in
  another cell", verdict `elsewhere`, refused always and noted for moderation) and `actorStreamedElsewhere`
  (combat.ts: "target actor is in another cell", the blow dropped).

## What

1. A and B stand outside Arrille's Tradehouse. A's follower (a companion, an escort) is with A.
2. A goes in; the follower comes through the door with A (the peer teleports it). B stays outside, so the street
   never empties.
3. Until the peer's first sampled batch for the tradehouse, the server knows the follower only on the street. A
   talks to it (companion share, "wait here"), or a fight starts and A's blow lands on it: refused as "streamed
   in another cell", and A's account gets a `ref_cell` moderation note.

The street's entry then lived on for ten minutes. It no longer refused once the tradehouse had a sample (a cell
the claimant sees wins), but `actorStreamedIn('street')` stayed true for an NPC that was not there.

## How to reproduce

Two players and a follower, one player goes through a door with the follower, the other stays. Talk to the
follower at once inside: `quest.ref_not_in_cell ... why: "actor streamed in another cell"` in the server log.
`server/test/followerreach.test.ts` drives the same sequence on the wire.

## Root cause

The holder already says when an actor leaves a cell (`ActorCellChange`, actors.lua "ACTORS THAT LEFT THIS CELL",
OT3-590's teleport grace included), and the server relays it to both cells and hands the actor off, but the
reach bookkeeping never heard it: it learned only from the sampled stream.

## Fix

`actorRefMoved` on the holder's `ActorCellChange` (authChecked for the cell it left): the entry leaves the old
cell at once and is recorded in the destination when someone stands there (a follower follows a player). A
destination nobody stands in records nothing (the key would never be cleared; an actor streamed nowhere is never
refused). The sampling and the TTL are unchanged.

## Proof

`server/test/followerreach.test.ts` 2/0; both fail on the old code (the blow read "in another cell"; the street
kept the follower). actor, regionhandoff, trust-audit and curecauses pass, tsc clean.

## The rest of the audit (checked, nothing found)

- The source check (who may author an event) is covered: actor events go through `authCheck` (holder and epoch),
  human claims through the phase and dialogue-lock checks.
- The reach check's other sources (a placed or moved object's pose, the content position) have no time window.
