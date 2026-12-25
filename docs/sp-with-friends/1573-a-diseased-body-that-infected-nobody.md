# 1573: with script classes on, opening the body of a diseased creature infected nobody

- **Where:** `server/tools/scan-quests.mjs` (`classifyScripts`). **Ticket:** OT3-2883.
- **Who:** everybody who loots, once `[sharing] scriptClasses` is on. Live has it off. **Severity:** low.
- **What:** ash slaves, ash ghouls, ascended sleepers, diseased kwama, scribs, kagouti and their like do not have their disease in their record: a script on
  them adds it when the cell is entered. In the original the player can catch it from a blow, and again when opening the body.
- **Root cause:** those 13 scripts read nothing of the player's, so they were classed as the simulator's alone. Blows are judged there and still infect. The
  opening of a body is rolled on the player's page (`actionopen.cpp`), whose copy of the creature was healthy. With the switch off both sides ran them.
- **Fix:** a script that does nothing but give its own creature spells runs on both sides (`both`, reason `own-spells`). The page gives no order for a script
  of that class, so nothing is given twice.
- **Not changed:** `fireRegenScript` (ice trolls) also adds a spell, but reads who was hit by fire; the page needs nothing of it.
- **Proof:** `ownspells1573.test.ts`; on the retail files exactly the 13 scripts change class. Not played.
- **Needs:** the peer image (phase tables).
