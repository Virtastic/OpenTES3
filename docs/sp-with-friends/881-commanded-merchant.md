# 881: a player could lead a creature merchant away from everybody with one spell

- **Where:** `openmw/files/data/scripts/mp/combat.lua` (`mindRefusal`).
- **What:** Command Humanoid and Frenzy Humanoid never land on a shared NPC (OT3-169). The creature versions did. To
  the engine Creeper, the mudcrab merchant, Yagrum Bagarn, Krazzt (the Puzzle Canal pilgrimage), the kwama queens and
  Vivec are creatures.
  - A **commanded** one follows the caster. Following also makes him forget his own spot, so when the spell ended he
    stayed where he had been left: for every player, and after a restart.
  - A **frenzied** one has a Fight of 80 or more while the spell lasts, which is the mark of a hostile creature. The
    next blow killed the shared one, not the attacker's private copy: Creeper and the mudcrab merchant were then gone
    for everybody for 12 to 72 game hours, a quest creature for 2.
- **Who:** anybody who wants a merchant or a quest creature after such a player. **Severity:** high when it happens.
- **Live:** no Command or Frenzy cast in the log. Found by reading the code against the list of peaceful creatures
  in the retail data.
- **Decision:** OT3-418 refuses frenzy and command, "creature variants too", on a shared actor outside the caster's
  fork. The code kept that only for guards and for creatures fighting somebody else.
- **Fix:** Command and Frenzy Creature do not land on a peaceful creature the game placed (its own Fight under 80, not
  the one a spell gave it). That is the line OT3-270 already draws for a blow. A hostile creature, one from a levelled
  list (nearly all wild ones), the caster's own copy and a copy only the caster's quest shows are commanded as before.
  For the first two that is still softer than the decision's words: they come back by themselves and nobody needs one.
- **The price:** the placed guars, scribs, kwama workers and ranched netches (about 80 in all) cannot be commanded
  either.
- **Proof:** Lua runner "881": 3 of 8 checks failed before, all pass after. Not played in a game. Client Lua: peer
  rebuild, and an engine rebake so both carry the same scripts. OT3-2134.
- **Not repaired:** a creature that was led away before this fix stays where it is.

**Game proof:** s2149, written and not run (it needs the sim peer): a real Command Creature must reach Creeper
on the peer, be refused, and leave him at his spot while the caster walks off.
