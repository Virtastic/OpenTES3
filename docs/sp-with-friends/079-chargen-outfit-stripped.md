# 079: Chargen's boot outfit stripped from viewers and logged as equipment_not_held

- **Where:** `server/src/core/playerstate.ts` `applyEquipment` (OT3-278 wire F4 check); client `identity.lua` (inventory gated by `baselineReady`, equipment not).
- **What:** a new character in chargen wears the starting clothes and dagger. The client sends that equipment at once but holds its first PlayerInventory until chargen completes. When the character already had a stored pack (a reload mid-chargen, a server-written take), it lacked the outfit: after the 3 s grace the slots were stripped from what was stored and relayed (a friend saw the newcomer without clothes) and `state.equipment_not_held` was logged on an honest player.
- **Evidence:** live world log 12-01 to 12-03, 7 warns on 4 new characters, items always `common_shirt_01, common_pants_01, common_shoes_01, chargen dagger` (once `pick_apprentice_01`), all while `inChargen` was true (character.created ~20 s later).
- **Who:** every new character with a stored pack during chargen; the viewers who saw them.
- **Severity:** low (observe noise, a cosmetic moment for viewers).
- **Root cause:** the check assumes a stored pack is a declared one; in chargen the client has declared nothing this session.
- **Fix:** until the session's first declaration, a chargen claim (`inChargen` or `chargenDoneAt` set) is worn as claimed and marked `deferred`; the first PlayerInventory re-judges it with the usual grace. Outside chargen nothing changes.
- **Proof:** `server/test/chargenequip.test.ts` (the chargen case fails on the old code; the outside-chargen case still strips); equipheld/boundequip pass. Peer (tier2) rebuild only. OT3-1518.
