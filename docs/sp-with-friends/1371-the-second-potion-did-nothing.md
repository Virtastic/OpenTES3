# 1371: the second of two identical potions did nothing in the fight, ended with the first, and was gone after a login

- **Where:** `openmw/files/data/scripts/mp/global.lua` (`MP_AvatarActiveSpells`), `identity.lua` (`restoreActives`,
  `recheckRestored`), `shared.lua` (`stacksOnBody`).
- **What:** in the original two identical potions (or ingredients) are two effects side by side
  (`spellcasting.cpp`, `Flag_Stackable`); only a spell or an item cast again replaces itself. On the body that fights, and on the
  copies others see, a repeated record never stacked (#359, meant for a repeated spell):
  - Five sujammas gave +250 Strength on the player's sheet and +50 in the fight. The same for Shield, Resist, Fortify Attack.
  - When the first ran out, its end took the only copy off: the second went on as an icon while the body had nothing (a
    second Levitate, Water Breathing or Invisibility potion too).
  - A login or reload gave back one of them.
- **Reproduce:** Lua runner, "finding 1371".
- **Who:** every player who drinks for a fight. **Severity:** high.
- **Fix:** potions and ingredients stack. The one that is over is the one with the least time left, and none is taken when
  the body's own copy ran out first. When a body is handed its effects again (a door, a restart), the old ones go first.
- **Kept:** the same spell sent many times still counts once (#359). The server's budget of effects per 10 s covers potions,
  as it covers different spells: it has no count of how many bottles were drunk.
- **Proof:** Lua runner "finding 1371": 5 of the 6 checks on the body failed before, all pass now; the two login checks
  were written with the fix. Not played (`s2157`, unrun). Engine rebake and peer rebuild. OT3-2478.
