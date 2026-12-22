# 1289: two friends shot Falco for Carnius, and for the one who had not loosed the arrow he stood at his post again

- **Where:** `server/tools/scan-quests.mjs` `killStages` (story-kills.json).
- **What:** Carnius wants Falco dead by a poisoned arrow (CO_12a). Falco's own script waits for the poison and the blindness, sets his
  health to 0 and writes CO_12a 40. The scanner knew a death by `OnDeath` and `GetDeadCount`, not this one, so the server did not know that
  CO_12a asks for it. The friend on the same job was taken for a bystander: credited with 40, but Falco lived in their world.
- **How to reproduce:** two friends at CO_12a 30, both for Carnius. One shoots. The other leaves and comes back: Falco is at his desk, and
  Carnius says "With Falco out of the way ..." to both.
- **Who:** two friends on Carnius's side. Falco's own man keeps him, as before and as wanted.
- **Severity:** medium: the quest goes on, the story does not fit.
- **Fix (OT3-2621):** a script's `sethealth 0` on its own actor counts as the death for the stages written after it in the same branch.
  Falco's is the only such script in the retail files.
- **Proof:** `questaudit-sides.test.ts` "finding 1289" (failed before). The arrow itself needs finding 1374. Not played.
- **Ships with:** a peer image build (tables). No engine rebake.
