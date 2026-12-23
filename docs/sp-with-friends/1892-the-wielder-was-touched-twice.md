# 1892: a weapon that touches its wielder at every strike did it twice

- **Where:** `openmw/apps/openmw/mwmechanics/spellcasting.cpp` `CastSpell::cast(item)`, on the page.
- **What:** some weapons do something to whoever swings them: the Staff of the Silver Dawn blinds (5 to 75), King's Oath burns, the Crosier of
  St. Llothis hurts, blinds and eats armour, a cursed jinksword paralyses, Bluebrand, Stormforge, the Aegis jinkblade, the Flying Viper and
  the Wind of Ahaz help. 21 such enchantments in the three files, 17 of them on a weapon that is swung.
  - The page's own swing at a body that the simulator moves is only for show since finding 412: no charge, no skill. It still put these
    effects on the player, by its own roll, so also for a blow that missed where it counts.
  - The simulator's blow put them on the avatar, and it reports them back to the page.
  - So a hit gave two of each on both bodies: twice the burn, a blindness of 100 where it should be 50, twice the attack bonus.
- **Who:** whoever wields one of them, alone or with friends. **Severity:** medium for them.
- **Fix (OT3-2985):** the page's strike at such a body leaves the wielder alone; what the simulator's blow does comes back up to a second later, as
  everything else that is laid on a player does (finding 1893: it flashes and sounds then). A swing at something the page itself moves,
  and single player, are as before.
- **Proof:** Lua runner, one check on the source (run against the code from before: fails); syntax check gcc and clang, all ok. That both instances run side by side is
  read in `ActiveSpells::addToSpells` and `MP_AvatarActiveSpells` (the mirror is added stackable). Not played.
- **Needs:** engine rebake. The live build 8093645c has the fault.
