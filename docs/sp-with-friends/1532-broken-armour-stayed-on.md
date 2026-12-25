# 1532: armour or a shield worn out in a fight stayed on the player, broken

- **Where:** `openmw/files/data/scripts/mp/global.lua` (`MP_SelfItemStates`), `player.lua` (`MP_SelfItemStatesApplied`),
  `reconcile.lua` (`wornBroken`).
- **What:** in the original a piece that breaks comes off: the armour slot is empty, you see it on yourself, and you mend it or
  put on another. Online the blows land on the simulator's body. It takes the broken piece off itself and reports the
  condition, 0. The player's page wrote the 0 and left the piece on.
- **What followed:** the player and the friends beside them still saw the cuirass or shield; a constant enchantment on it went on
  working on the player's own sheet; and the page's next word about what it wears put the broken piece back on the
  simulator's body. A broken shield went on taking the left hand.
- **Weapons:** the same for a weapon worn out by the simulator's reckoning of the strikes.
- **Reproduce:** Lua runner "finding 1532". In the game: let something beat on a nearly worn-out cuirass until it breaks.
- **Who:** everybody who fights in armour, alone too; friends see it. **Severity:** medium.
- **Fix (OT3-2812):** after a report is written, the page looks at what is worn. Armour and weapons at 0 come off, all in one go.
  A torch (its light is kept in the same figure) and a record without any health stay.
- **On the live server (8093645c):** yes, by its source: `MP_SelfItemStates` there writes the figures and nothing else.
- **Proof:** the two runner checks fail with the files from before the fix and pass with it; a control shows a piece with one point
  left stays on. Engine rebake (client Lua). No game has run.
