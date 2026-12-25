# 904: a friend who talked to your opponent, or to the quest NPC you were walking, stopped it on the spot

- **Where:** `server/src/core/quests.ts` (the conversation lock and `expireIdleDialogue`),
  `server/src/core/worldstate.ts` (`npcBusyFor`).
- **What:** the simulator holds an NPC still while somebody talks to it. One that fights or follows another
  player is the exception: it is talked to walking, so a third person cannot freeze a fight (OT3-278, OT3-790).
  That rule was asked about the shared NPC only, and skipped for a copy.
- **Result:** townspeople, guards and quest givers are fought as a private copy (`phase/fork.ts`). A party
  member who activated that opponent got the conversation, as in the original, and the opponent stood still
  and took the blows until the window closed, for up to `[sharing] dialogueParkSeconds` (120 s). In the same
  way a quest NPC that one member walks (`phase/escort.ts`) stopped when another member talked to it.
- **How to reproduce:** two players in a party. One strikes a townsperson; the other activates that
  townsperson and leaves the window open.
- **Who:** parties. **Severity:** medium (a fight won for nothing, by accident or on purpose; an escort that
  stops for no visible reason).
- **Root cause:** the lock passed `undefined` for every conversation with a copy, although the server knows
  whom a copy fights (`foe`) and follows (`follow`).
- **Fix (OT3-2215):** the rule is asked about the copy itself. Its opponent is refused as in the original, a
  friend talks to it while it goes on, and a hold given before the fight began ends when it begins.
- **Checked beside it, no defect:** an NPC that fights you cannot be talked to, pickpocketed or robbed while
  knocked out. The simulator's fight is mirrored on the browser's NPC (`MP_ActorAI`), so the engine's own
  test (`Npc::activate`) refuses it (read, not played).
- **Not covered:** a copy that fights another NPC, not a player, is still held for a talk, as the shared one is.
- **Proof:** `server/test/privatefighttalk904.test.ts` (three tests, all seen failing before). Not played.
  Needs a server rebuild.
