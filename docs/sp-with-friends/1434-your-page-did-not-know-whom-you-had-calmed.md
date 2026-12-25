# 1434: Your own page did not know whom your story had calmed, nor your vampire clan

- **Where:** `openmw/apps/openmw/mwmechanics/combat.cpp` (`getFightTerm`, `isAggressive`), `mwmp/puppets.cpp` (`setAvatarCalms`),
  `openmw/files/data/scripts/mp/avatars.lua` (`MP_AvatarCalms`), `server/src/server.ts` (`pushCalms`).
- **What:** finding 620's calms and OT3-1454's clan are laid on the character's body on the simulator. On the character's own page the player is
  no such body, so the record's Fight 90 still ruled there. The simulator let them pass; the page called the same people enemies.
- **What the player notices:** "You can't rest here; enemies are near" beside people who are calm, and until finding 1433's fix "in combat".
- **Also:** the server told the simulator of a new calm at its next 2 s beat. A player who went through Carecalmo's door sooner met him hostile.
  It is told at once now, before the next message of that player.
- **Who:** every character with a story calm or a clan; party members share calms as before. **Severity:** medium.
- **Fix:** the page is told its own character's calms, and the two checks count them, and the clan, for the player on a page. Single player is
  unchanged.
- **Proof:** `server/test/farcalm.test.ts` (the page's row, a stranger's page nothing, Carecalmo before his cell), `pagefight1433.test.ts` (the
  engine's lines) and the Lua runner's "finding 1434" check; they fail without the fix. Not seen in a browser.
- **Needs:** engine, peer and server rebuild. **Ticket:** OT3-2677.
