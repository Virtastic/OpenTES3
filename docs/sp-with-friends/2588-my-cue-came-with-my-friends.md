# 2588: my friend's cue was mine too, and I missed it

- **Where:** "A Star is Born" (MS_Performers, Mournhold), the play "The Horror of Castle Xyr". Party credit (`server/src/core/quests.ts`,
  unchanged); the quest tables, `OWN_CUE_STAGES` in `server/tools/scan-quests.mjs`. The game's own script: playScript, on the mark on the stage.
- **What:** two friends have both agreed to stand in for Tarvus (10). One of them tells Meryn they are ready and is sent on the stage (30). Party
  credit gave 30 to the friend beside them. The mark's script runs in each player's own game: whoever has 30 and is not on the mark within
  fifteen seconds has missed the cue (150), and from then on Meryn says there will be no show. Nobody had told the friend to go anywhere.
- **How to reproduce:** both take the part. A speaks to Meryn again with the script in the pack; B stands by and waits. After fifteen seconds B's
  journal says the cue was missed.
- **Who:** friends in one party who both took the part. Not a player alone, not strangers. **Severity:** medium: B loses the play and up to
  2000 gold, for good. A's own play is not touched by it: B's 150 was never credited to A, who still has the pay (120) to choose.
- **Fix (OT3-3510):** 30 is each player's own, like the other stages that start something only the player's own game plays. B stays at 10 (or 20),
  keeps the script of the play and goes to Meryn when ready. The assassin who dies in A's play is still alive for B (finding
  [1005](1005-the-giver-asks-that-they-live.md)). Two who are both on the stage share his death as before.
- **Not a second fault, followed through the code:** how far a play has come (playScript's own `control`, `disabled`, `questionAsked`, and Meryn's
  `mistakes`) is kept with the character whose page plays it, told to no other player, handed out at a cell entry or a login from the character's own
  record only, and named by no credited stage: A's place in the play cannot reach B's page, in this code or in the Christmas release.
- **Whoever has 150 already:** the play is over for them, as for a player alone who misses the cue. Not taken back: the journal cannot tell the two apart.
- **Proof:** `server/test/ownturnonstage2588.test.ts` (party credit, and the retail tables). Written, **not run**. Played by nobody: unproven.
- **Needs:** the server image with new quest tables. No engine image.
- **Found by:** [the list of exact stages](../quest-audit/exact-stages.md) (OT3-3506).
