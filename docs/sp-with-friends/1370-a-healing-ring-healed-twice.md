# 1370: a ring, amulet or scroll of healing healed twice, and nobody else saw what an enchanted item does to you

- **Where:** `openmw/files/data/scripts/mp/avatars.lua` (`magicRecordOf`, `withoutBarCarried`, `visibleEffectIndexes`,
  `effectFxOf`).
- **What:** the player's running effects are repeated on their body in the shared world and on the copies others see. The
  engine names an effect by its source: a spell, a potion, or the ITEM (ring, amulet, scroll, robe, blade), or the
  ingredient. The lookup knew spells, enchantments and potions, not items or ingredients. So for a cast from an item:
  - Restore Health and Restore Magicka were not left out of the repeat (backlog 248 does that for spells and potions): the
    bar carried the heal and the body healed again. Fargoth's ring, the first item most players own, healed double.
  - Invisibility, Chameleon, Levitate, Light, Slowfall, Water Walking and the glow of a shield did not show on any other
    player's screen: an invisible friend stood there solid, a flying one was dragged along the ground.
- **Reproduce:** Lua runner, "finding 1370". In the game: two players, one uses an Amulet of Shadows or a scroll with Levitate.
- **Retail data:** 34 cast-when-used items and 6 scrolls restore health; 9 items give Invisibility, 14 Chameleon, 11
  Levitate, 7 Light, 22 Shield.
- **Who:** everyone, from the first hour. **Severity:** medium.
- **Fix:** the lookup follows an item to its enchantment, and reads an ingredient's own list.
- **Kept:** an eaten ingredient's effect that is not a restore is rolled again on the shared body (the engine computes it
  at the meal); it ends when the player's own ends. Corrected by finding 1521: the second roll mostly failed.
- **Proof:** Lua runner "finding 1370": the three heals failed before and pass now, the visibility check passes. Not
  played (`s2157` is written and unrun). Engine rebake and peer rebuild (the same scripts run on both). OT3-2477.
