# 005: Telekinesis on a dropped or spawned item is refused as unreachable, and the player is flagged

| | |
|---|---|
| Category | anti-cheat side effects on honest players; magic (Telekinesis) |
| Severity | medium: the item stays on the floor, and the honest player gets an `object_reach` moderation note |
| Who | anyone, solo or with friends, who lifts a loose object (one dropped by a player, spawned by a script, or moved) from beyond 512 u with Telekinesis |
| Status | fixed (unbaked, peer) |
| Ticket | OT3-1063 |

## Where

`server/src/core/worldstate.ts`, the #364 rule in the object-op gate. A loose object the server
knows the position of (`doc.placed` or `doc.moved`) must lie within `OBJECT_REACH` (512 u) of the
player's last pose for an `ObjectTakeRequest`, `ObjectDelete`, `ObjectMove` or `ObjectLock`.
Otherwise the op is refused, and `moderationNote(account, 'object_reach')` is noted.

Content refs that never moved already have a graded rule (OT3-278 wire F3): up to `REACH_NEAR`
(800) is free, up to `REACH_FAR` (3000) is counted as Telekinesis's and let through, and only
beyond that is it refused. The loose-object rule had no such grading.

## What

OpenMW adds Telekinesis's magnitude in feet (22.1 units each) to the activation distance
(iMaxActivateDist 192). The spells and scrolls players use (10 to 50 ft) reach 400 to 1300 u, and a
100 ft custom spell about 2400 u. Two cases failed:
- Taking a loose item past 512 u: an item a friend dropped, loot a script placed, or a quest item
  spawned with PlaceItem. The take was refused and the player flagged.
- Casting Open (`ObjectLock`) at a placed or moved door or chest from range: refused the same way.

## How to reproduce

1. A friend drops an item (or a script places one) on a ledge you cannot climb, 1000 u away.
2. Cast Telekinesis (or read the scroll) and activate the item.
3. Before the fix: `object.out_of_reach`, the take fails (`unreachable`), and `object_reach` is
   noted on your account.

## Fix

A `ObjectTakeRequest` or `ObjectLock` on a loose object between 512 u and
`LOOSE_TELEKINESIS_REACH` (2500 u) is let through. It is counted as metric `reach`/`observed` and
logged as `object.telekinetic_reach` (info), with no moderation note. Past 2500 u it is refused as
before. `ObjectDelete` and `ObjectMove` keep the 512 u hand's reach, because Telekinesis does
neither.

## Proof

- `server/test/redteam-client.test.ts`: a take of a spawned object 1500 u away is accepted, with
  no `object_reach` anomaly. The test fails with the old 512 u reach (checked by setting the
  constant back). The #364 test (3000 u refused and flagged, a 4000 u move refused) still passes.
  So do `worldstate`, `scriptorders` and `scripteffect`.
- **To prove in a run:** a friend drops an item 1000 u away and the other takes it with
  Telekinesis.

Needs a **peer (tier2) rebuild** (server TS).
