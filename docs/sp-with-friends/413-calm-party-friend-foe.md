# 413: Calm or Demoralize on the creature fighting a party friend was refused

- **Where:** sim peer, `openmw/files/data/scripts/mp/combat.lua` `combat.mindRefusal`.
- **What:** a party member's Calm Creature/Humanoid or Demoralize cast at the actor attacking a
  friend never landed: the gate refused any mind effect on a shared actor whose foe was another
  player (`fights another player`), friend or stranger alike.
- **Reproduce:** A and B in one party; a creature fights B; A casts Calm Creature at it. Vanilla:
  it stops attacking (calming a companion's attacker). Here: refused, B keeps fighting.
- **Who:** every party with a caster. **Severity:** medium (a core support spell is dead in co-op).
- **Root cause:** the conservative rule from the mind-spell gate did not look at parties.
- **Fix:** Calm and Demoralize land when the foe is in the caster's party (the peer's `mpStory`
  parties table, as `friendlyLeaders` reads it). Rally, Frenzy and Command, and a stranger's
  fight, stay refused.
- **Proof:** Lua runner, `combat fix: mind spells on a SHARED actor` block, four `413:` checks
  (the two lands failed first). Needs an engine and peer rebake. Plane OT3-1811.
