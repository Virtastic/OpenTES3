# 2559: a companion told to wait was killed, and all he carried was gone

- **Where:** `server/src/phase/followerpack.ts` (`resting`, `bury`), `server/src/server.ts` (`onVariantDeath`).
- **What the player sees:** you tell Calvus or the bear of Solstheim to wait, away from where you found him, and he is killed there. On his body is what he had at the start. Your sword, your potions and what a friend had put in are nowhere.
- **Cause:** finding [743](743-companion-body-cannot-be-searched.md) lays a companion's pack on his body when he dies while he follows somebody. One who waits follows nobody. His body was then the cell's, with his own gear only, because everybody finds the same on it. The pack stayed on the character's record, and nothing opens it once he is dead.
- **Checked and mended with it:** a companion who was sent home, one who falls in the world of a friend who leads, and a friend's hireling when you have had the same one yourself. In each his pack lies on his body, for his player, once.
- **Who:** whoever has a companion who shares his pack, alone or with friends. **Severity:** medium (loss for good), rare. Read in the code, seen by nobody.
- **Fix (OT3-3492):** when he dies and walks with nobody, the pack goes to his body by the rules of 743 and [2558](2558-a-friends-thing-on-the-dead-companion.md): his player finds all of it, a friend his own gear and what they had laid in themselves. Whoever was not there has him alive, and his pack with him. The body is there after a reload, like any companion's (1142).
- **Going back to the Christmas images:** they do not know the pack kept behind a body (`was`) and throw it away as the friend leaves the body.
  `server/tools/before-rollback.mjs` puts it where they keep such a pack (OT3-3653, `docs/OPS-RECOVERY.md` section 9;
  `beforerollback2559.test.ts` runs 40fbfa0f6 on what this build wrote, with the tool and without; written, not run).
- **Left:** a companion killed on the build before this one; what was in his pack is on the record and stays out of reach.
- **Proof:** `server/test/companionquestthing.test.ts` (four cases on a real server: waiting or at home, at once or after a reload; four of the rule alone), not run yet, not played. No switch: nothing but a loss is taken away. **Needs:** server only (peer image).
