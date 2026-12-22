# 496: a friend who only walked along with an escort lost the quest giver for good

- **Where:** server `src/phase/escort.ts`, `src/core/worldstate.ts` (`variantDeath`), `src/persist/playerstore.ts`.
- **What:** every party member beside the escort when it starts is a member of it, whether or not their own
  journal has the quest. When it ended, the NPC's fact was written for all of them: `moved` to the destination,
  or `dead`. For a friend who had not taken the quest, the giver was then gone from the road in their own world.
  - Where another NPC orders the follow, their own start could never work: `mv_slavemule` orders Rabinna in Hla
    Oad, she is `moved` to Ebonheart for them, and `EscortForks.start` answers `refused` every time.
  - If the NPC died, its OnDeath also ran on the friend's engine and the kill counted for them. Some of those
    scripts write a stage without checking the journal (`mv_poorpilgrim` 120): a quest failed before it began.
- **Reproduce:** `server/test/escort.test.ts` "finding 496" (three tests).
- **Who:** parties. 73 escort refs in the retail data, 24 of them in the Legion and side quest presets.
  **Severity:** high for the friend (the quest is lost), nothing for the quest holder.
- **Fix:** such a member is a *guest*, marked in their record when the escort starts (`PlayerDoc.escortGuests`).
  While it runs nothing changes: one copy, one phase. When it is over and the guest is no longer in or beside
  that cell, the fact is dropped and the NPC is at home again for them. It is not dropped at once: a party can
  be lined up on the guest's world (the anchor), and the quest holder still needs the NPC there for the last
  line. A guest sees the NPC die but runs no OnDeath (`mute`), gets no tally and no credit. A guest who takes
  the quest beside the NPC keeps it where it stands. A guest's own later kill is not undone. The mark survives
  a relog and a restart.
- **Proof:** the three escort tests failed first; `phasefork.test.ts` "finding 496 wired" plays the death on the
  real server with two clients (mute, tally, record, release). Not yet seen on a real peer.
  Needs a server rebuild (peer image), no engine rebake. OT3-1866.
- **Limits:** a character who lost a giver this way before the fix has no mark and stays as they are (staff can
  reset the ref). While a friend's escort still runs, a guest who goes back to the giver's place does not find the
  NPC there until it ends.
