# 810: NPCs can hit a player whose page is still loading the next room

- **Where:** `server/src/core/busy.ts` (the arrival grace), the sim peer (the body waits at the door).
- **What:** a page stands still while it loads a room. Until it is done the player's body stays at the door on the sim
  peer, and an NPC there can go on hitting it. The single-player game stops the clock during a load, so there nobody
  can. The server already protects the player from other players in that time, on purpose not from NPCs
  (DECISIONS-V2 OT3-535, decision 4: a menu must not make anyone invulnerable).
- **Live** (log read on 2026-12-22, 2026-12-13 17:34 on, 44 sessions, 298 moves between rooms or far places, 252 of
  them through a door or into or out of a room):
  - One player was hit during a load, 0.2 s before arriving.
  - Three more were hit 2.5 to 3.2 s after arriving, in the new room.
  - Nobody died within 20 s before or after an arrival; the closest death came 24 s after one.
  - An NPC picked the player as its target in the 20 s before the arrival in 5 of the 298 moves.
  - The page's longest standstill, in the 5 s reports after such a move: half stay under 0.07 s, one in ten is over
    0.7 s, 47 of 730 are over 1 s and 10 are over 3 s (longest 35 s).
- **Limits of the count:** the log has no line for the start of a load. A blow in a load is seen only when the load
  began at a door (the page announces only those); Recall, a strider and a script's move are not covered. A player who
  attacked in the 10 s before the door would be missed too, but the log has no such case. From the release that
  carries finding 922 the engine writes one `[cell] load` line for each load, so the time itself can be read then.
- **Who:** a player who flees through a door, mostly on a slow computer or line. **Severity:** low so far.

## Options

1. **Leave it.** One blow in 252 moves, no death. Nothing can be abused.
2. **No NPC damage from the door until the arrival, at most 5 s.** Simple, but the page says when a load begins, so a
   changed client could say it before every blow. This is what decision 4 rules out.
3. **Hold the blows and settle them at the arrival.** From the door the peer notes what NPCs do to the body. If the
   player arrives in another room within 10 s, the blows are dropped, as if the clock had stood still. If not, they
   all count. A false claim gains nothing. It needs work on the peer (health, death and effects on hold), a peer
   rebuild and a test of a death on hold.
4. **Move the body ahead.** The page names the door's far side at once and the peer puts the body there. The blows
   behind stop, but the body then stands in the new room before its player can see it.

**Recommendation:** option 1 for this release. Read the `[cell] load` lines after a week of play; if more than one
load in a hundred costs health, or anybody dies in one, build option 3. Not 2 and not 4.

- **Status:** measured, nothing changed. The rule is the maintainer's to change. OT3-2206.
