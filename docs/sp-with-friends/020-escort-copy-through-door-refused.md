# 020: An escort's copy just through a door is "streamed in another cell": talking to it or hitting it is refused

| | |
|---|---|
| Category | anti-cheat false positive; escorts and phases; doors |
| Severity | low-medium: a refusal (always, not by `[limits] reachCheck`) and a moderation note (`ref_cell`) against an honest player, after every door an escort's copy takes, until the room's first sample of the copy (which waits for the re-home and the room's tag set) |
| Who | every player escorting a quest NPC that forked for them (a second character on the same escort, or a dialogue-recruited phase-relevant NPC: Rigmor Halfhand, s722) while anyone stays where the escort set out |
| Status | fixed, unbaked: 93eb4d162 (branch ot3-fan-sp1063g), peer image (server) |
| Ticket | OT3-1063 (queue item 2 of this pass: escort copies carried through doors, the follow-up to finding 014) |

## Where

- `server/src/core/worldstate.ts` `variantHolderEvent`, case `ActorCellChange` (OT3-271): the holder's report that
  an escort's copy walked its player through a door. variants.lua `broadcast` sends it as the original's ref plus
  `vphase`.
- The reach bookkeeping, `actorRefs` (#364), keyed by ref key. Its readers:
  - `refClaim`: DialogueLock, ScriptActivate and MemberVarUpdate are refused as "actor streamed in another cell";
  - `actorStreamedElsewhere`: combat.ts drops the blow as "target actor is in another cell".

## What

1. A escorts a quest NPC that forked for A: A's copy follows A, and the original stays at its post for everyone
   else. B stays outside.
2. A goes through a door, and the copy comes with A. The holder says so (ActorCellChange, original + vphase).
3. Finding 014 (ffa9d5179) moves a follower's reach entry on that event, but a copy's report takes the variant path
   and returns before that code. The copy streams under the original's key, and the original is still streamed on
   the street (B is there). So the room has no entry until its first sample of the copy. That sample waits for the
   server's re-home (VariantRehome) and the room's tag set.
4. In that window, A talks to the copy (or a quest script local on it runs) and is refused, with a `ref_cell`
   moderation note on A's account. A blow on it is dropped.

## Root cause

Finding 014 fixed the ordinary actor path and missed the variant path, which handles the same event for a copy.

## Fix

The variant's ActorCellChange records the copy in the room at once (`actorRefMoved(from, to, key, keepFrom)`),
only when someone stands there, as in 014. The street's entry is **kept**: it is the original's, still standing
there in everyone else's world. Dropping it would refuse B's talk with the original until its next sample.

## Proof

- `server/test/followerreach.test.ts` 3/0. The new case:
  - a copy through the door is found in the room (no "in another cell" for a talk or a blow);
  - the original keeps its street entry, and B's talk with it on the street is fine.

  It fails on the old code.
- phasevariants 9/0, escort 12/0; tsc clean.

## Checked, nothing found

- The client side of the carry (actors.lua `followVariant`) handles a copy correctly:
  - the copy is a `followersOf` entry keyed by its own object id (`v:<id>`), and the original keeps its own;
  - global.lua's MP_PlayerCellChange carries it with the avatar;
  - variants.lua reports the crossing once and re-files it under the new cell until VariantRehome;
  - `actors.refollow` re-aims it at a replaced avatar body;
  - `playerOfHand` and `combat.friendlyLeaders` (finding 018) find its leader through the same list.
- A forked escort never enters `followedBy` (escort.ts owns it), so the stored-follow move that 014's path makes
  for an original has no counterpart to miss.
