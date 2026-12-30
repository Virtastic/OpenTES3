# 2596: a friend credited with a kill, who then killed the same creature, had two on their count and was not paid

- **Where:** `tallyKill` in `server/src/core/worldstate.ts`; the count comes from `creditFell` in `server/src/core/quests.ts`
  (finding [1800](1800-counted-dead-with-the-stage.md)).
- **Seen:** not in a run; found by reading (OT3-3557).
- **What:** since 1800 a friend who is credited with a stage that rests on a kill gets the count of the dead with it, but not the death: in their
  own world the creature still stands. If they met it there and killed it, it counted once more. Finding
  [642](642-friends-kill-counts-twice.md) stops a second count only for somebody who is already dead in the character's own world.
- **What the player sees:** FG_CorprusStalker: one of two kills the corprus stalker, both hear the report (89 or 90). The other one goes back to
  the shop alone and the creature attacks. After that Hrundi has no line for them: both of his paying lines ask for exactly one dead.
- **Way round:** sign out and in again. The repair at sign-in ([942](942-characters-stuck-before-the-fixes.md)) sets the count back to one.
- **Who:** friends in a party, one of them not at the kill. **Severity:** medium (no pay and no end of the quest until the next sign-in).
- **Live and Christmas:** Christmas has it. Live (8093645c) has no 1800: no count comes with the stage, and the friend's own kill makes one.
- **Fix:** somebody who can die only once (`killedOnce` of the content table: stands once in the world, nothing brings it back, something asks for
  exactly one death) and is on the character's count already is not counted again, with or without the death in their own world. Their page is told
  the unchanged count, as in 642. The friend's world stays as it is: the creature is not taken away from them.
- **The other stages that carry a count** (23 in 17 quests, read against the dialogue of the three masters): exactly one is asked of the corprus
  stalker, of Teres Arothan (FG_DissaplaMine 55) and of the five of town_balmora 30. All seven are in `killedOnce`, so the rule holds for them too. The
  rats of EB_Pest (30, two of them) are asked for by "two or more" from there on. All the others are asked for by "one or more".
- **Left as it is:** a character who has two already keeps it until the next sign-in.
- **Proof:** `phasefork.test.ts` and `fell1800.test.ts`, the cases "2596". Not run, not played. Server image only (no new tables, no engine).
