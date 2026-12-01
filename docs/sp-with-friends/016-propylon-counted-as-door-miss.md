# 016: Every Propylon trip is counted as a door-link miss

| | |
|---|---|
| Category | anti-cheat false positive; travel (Propylon Chambers) |
| Severity | low today, high if the check is enforced: honest trips are counted in `omwmp_refused_total{check="door_link"}` and in the account's last 20 refusals that staff read; the check moves to enforce only after a playtest shows zero false refusals (DECISIONS OT3-421), so these counts block that decision or mislead it |
| Who | everyone who uses a Propylon Index |
| Status | fixed, unbaked: 146c77acc (branch ot3-fan-sp1063e), peer image (server) |
| Ticket | OT3-1063 (the travel hunt) |

## Where

- `server/src/net/connection.ts` `observeDoorLink` (OT3-388, observe mode). A load-type cell change to a cell the
  origin has no door to (door-links.json) is counted. It is not counted when something explains it: a cast, a
  conversation, a respawn, a join, chargen, or a server move.
- The retail Propylon scripts `warp_andra`, `warp_beran`, `warp_falas`, `warp_falen`, `warp_hlor`, `warp_indo`,
  `warp_maran`, `warp_roth`, `warp_telas` and `warp_valen` do `Player->PositionCell` to another fortress's chamber.
  In the table built from the retail ESMs, each chamber links only to its own fortress's exterior.

## What

The player activates a Propylon with the index and lands in the next chamber. None of the explanations apply, so
the server logs `door_link observed` with `{from: "andasreth, propylon chamber", to: "berandas, propylon chamber"}`.
That happens on every trip, for every player.

## Root cause

The engine already names the script that moved the player (OT3-349: `PlayerCellChange.script`, from
`noteSelfMove` on Position and PositionCell). The same-cell jump check uses it, but the door-link check never read
it.

## Fix

`observeDoorLink` takes the cell change's `script`. A script that the content tables list as moving refs
(`scriptMoveListed`, factored out of `scriptJumpExplains`) explains the change. With no table, any name explains
it, as in the same-cell check. An empty name explains nothing.

## Proof

- `server/test/doorlinks.test.ts` 5/0. A scripted warp between unlinked cells is not counted (fails on the old
  code). The same change with an empty script name still counts.
- redteam-client and enchantcastjump pass, tsc clean.

## Checked in the same hunt, nothing found

- Silt strider, boat and guild guide: the destinations are in the table's `travel` set, and the open conversation
  explains the jump. A party member who follows the leader's trip carries a `serverMove`.
- A follower is carried through a door and on travel by the peer's `MP_PlayerCellChange`, which applies the
  engine's own rules (combat, `stayoutside`, 800 u). The reach-check half of that is finding 014.
- Rented rooms: the bed's `rent_*` global and the room door's lock are per character (the phase scanner's
  lock-owned rule and the pub_* `ownLocalScripts`). A friend who did not pay finds the room locked and the bed
  owned, as in vanilla.
