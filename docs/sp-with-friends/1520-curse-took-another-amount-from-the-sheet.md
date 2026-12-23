# 1520: a curse took one amount from the player's sheet and another from the body that fights

- **Where:** `openmw/apps/openmw/mwmechanics/spelleffects.cpp` (the roll of an effect's size).
- **What:** the curses that damage an attribute last a second and have a range: the dread curses 5 to 12, Hex, Woe, Clench,
  Fuddle, Stumble and Gripes 1 to 20. The engine rolls anew in every frame and adds the parts up, so the body on the
  simulator lost about the middle, 10. The player's own engine is told one of those rolls and applies that for the whole
  second: anything from 1 to 20. The sheet said Strength -2 and the body struck with -10, or the other way round.
- **How long:** until the damage was healed with something at least as strong as the larger of the two, or the next login.
  A shrine or a service heals the body by what the *sheet* had lost, so the rest stayed on the body under a sheet with
  nothing to cure.
- **Reproduce:** let a caster hit you with Woe a few times; compare the sheet with the damage on the simulator's body.
- **Who:** anybody cursed by an NPC or a creature; a friend's Restore Attribute or Restore Skill spell with a range too.
  **Severity:** medium.
- **Fix (OT3-2706):** Damage Attribute, Damage Skill, Restore Attribute and Restore Skill keep their first roll for as long as
  they last, on a player (`mwmp/steadyroll.hpp` `keepsRoll`). What the relay tells is then what the body takes. Nobody else's
  rolls change, nor do single player's. Drains were in order: they are applied once.
- **Not the same as desktop OpenMW:** a curse of 1 to 20 takes any amount of the range instead of about the middle, which is
  what the player's sheet already showed.
- **Left as it is:** the relay looks once a second, so a curse of exactly one second can fall between two looks (about one in
  forty at 30 frames a second, by reading): then the body has the damage and the sheet does not.
- **Proof:** `server/test/curseroll1520.test.ts` compiles the rule and plays a second of a curse on both sides; it failed with
  a roll in every frame. Syntax gate ok. Engine rebake and peer rebuild. No game has run.
