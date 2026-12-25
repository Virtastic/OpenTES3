# 683: a quest NPC walked by a party member was lost near the leader

- **Where:** `server/src/phase/escort.ts` (`start`, `gather`, `rekey`, `arrivedWithoutThem`), `server/src/server.ts`.
- **What:** an NPC a quest makes follow or escort a player is a private copy, filed under that player's phase key. In a
  party everybody near the anchor (usually the leader) stands in the anchor's world, and that world did not hold the
  copy.
  - Brannoc fetches a pilgrim while the others shop. He meets the leader: the pilgrim is gone from his screen and stands
    frozen on the sim peer, until Brannoc walks more than a cell away from the leader. The same when he walks the NPC
    through a door to where the leader waits.
  - The leader once killed somebody in this town: Brannoc cannot start the walk at all beside them (`escort_capped`,
    `not_admitted`), as in finding 680.
  - The quest puts the NPC somewhere at the end: Brannoc's copy stands there, but a friend who was only along (a guest,
    finding 496) still held the walk, so the copy went on after them. When that friend is the leader, that is the copy
    everybody sees.
- **Live:** not looked for.
- **Reproduce:** `server/test/groupescort683.test.ts` (three friends).
- **Who:** any party in which somebody other than the leader does an escort. **Severity:** high.
- **Fix:** the anchor takes the walk's fact while a member who walks it stands in their world, marked as a guest
  (496), and loses it when they part. The start and the copy's key go by the world a member stands in. An anchor who
  only lends their world never leads the NPC on, and does not keep an abandoned one waiting; a friend who set out with
  him still takes over when the quest holder drops or dies (findings 210, 296: the first version of this fix,
  8fbe6980e, broke that for a friend without the quest, and the unit tests could not show it). When the owner's quest
  is done, the NPC stands for the guests where it stands for the owner, until they leave the place.
- **Not covered:** the anchor has a story of their own about that NPC (moved, dead, or a walk of their own): the
  member's copy is still not in the anchor's world. Since
  [747](747-friends-own-companion-beside-the-leader.md) it stays with the member, out of sight, and is back when they part.
- **Proof:** eight tests on the wired server, each failed before its change. `escort` and `phasefork` pass. Server rebuild
  only. How the browsers of the leader and the friends show the NPC arriving (`ObjectRelocate`, then the stream) was only
  read. s1630 and s1682 cover the take-over on a real peer; not run since. OT3-2016.
- **Follow-up (2026-12-22):** a walk started within seconds of the leader leaving still took them in (the party counts
  as together for a moment), and nothing let them out when the party parted: the NPC was gone from the leader's own
  world until the walk ended. Only who stands beside the NPC walks it now, and a leader taken in for their world alone
  is let out as in `gather`. The first test above failed on a loaded machine for this reason. A fifth test starts the
  walk at once; it fails before.
