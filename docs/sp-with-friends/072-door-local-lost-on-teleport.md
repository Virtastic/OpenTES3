# 072: a scripted door's local written as it teleports was dropped (OT3-1504)

- **Where:** `server/src/core/quests.ts` memberVar (the reach check), `worldstate.ts` refClaim.
- **What:** some door scripts set their own local and `Activate` on the same frame. Examples are
  CavernIncarnateDoor (state 10 -> 0, then through), chapeldoorScript and helsdoorScript (done = 1),
  and CharGenDoorExitCaptain. The client's member watch reads the change one poll after the
  teleport and names the door's cell. The server has already moved the player and refuses the
  write: `quest.dropped MemberVarUpdate why="cell out of reach"`.
- **Evidence (live, 2026-12-03):** three drops at 23:26:54, 23:27:13 and 23:43:32 UTC. Each one
  came 4-93 ms after a cell change through the census office's scripted doors (two new
  characters, both still in character creation).
- **Who is affected / severity (medium):** every character who uses such a door. The worst case
  is the Cavern of the Incarnate. The door's filed value stays `state 10`. On the next replay of
  that cell's locals (a relog), the 5 s countdown runs again: DisablePlayerControls, then
  Activate, and the player is pulled back inside. In the chapel and Helseth doors, `done`
  is lost, which does no harm (kept, it did: [2280](2280-a-door-that-opened-once-was-dead-at-the-next-login.md)). Chargen drops were only warn noise, because nothing a character
  writes in chargen is filed.
- **Fix (unbaked, peer):** for 5 s after a cell change, a write that names the cell just left
  (`prevCellKey`, `cellChangedAt`) is still accepted. refClaim takes a `seeFrom` cell for that
  check. A write that names a cell the player never stood in is still refused. Writes from a
  character in creation are dropped at debug before the reach check.
- **Proof:** `server/test/membervarleft.test.ts` fails on the old code (`{"state":10}` is kept);
  it passes on the new code. tsc shows no new errors.
- **Side lead (not resolved):** a live `item.unexplained_increase` for `bookskill_unarmored1`
  (Seyda Neen lighthouse, 23:29:49). It is a content ref picked up beside the brandy, which was
  credited. The engine already has both `pollBookReads` and `pollWindowPickups` (checked in
  openmw.data/openmw.wasm, aff207e17a53). The logs do not show how this take went unasked. It is
  a single case and is not filed.
