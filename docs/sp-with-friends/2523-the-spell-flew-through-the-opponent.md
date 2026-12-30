# 2523: in a duel with somebody who is not in your party, your spells flew through them

- **Where:** `openmw/files/data/scripts/mp/ghosts.lua` (`bodyKey`), against `mwphysics/projectileconvexcallback.hpp` (`phasesCollide`) and
  `mwmechanics/spellcasting.cpp` (`explodeSpell`, `phasesMeet`).
- **What the player would see:** a spell cast at a target goes through the opponent, and an area spell that bursts beside them does nothing to them. Spells by touch, blows
  and arrows land. Two in one party who duel see nothing of it.
- **Why:** players do not stop players (`[rules] playerCollision`, off). For that a page gave the body of everybody outside the party a tag of its own, and two bodies
  with different tags never meet. A player's spell is decided on the caster's page, so it did not meet them either. Finding [977](977-a-friend-stopped-your-spell.md) told the
  page whom its player may hurt and let the spell stop for them, but the tag came first.
- **Who:** everybody who duels, wears the flag or fights in the Arena with somebody outside the party, unless world pvp or `playerCollision` is on. **Severity:** medium.
- **How it was found:** by reading (the first lead of OT3-3408). Not seen in play, and no log was searched for it. The build 8093645c has the tag.
- **Mend (January):** whoever the server says we may hurt is not tagged, for as long as it says so. It is looked at with the other bodies, about twice a second. They still do
  not stand in our way: since finding [688](688-friend-in-the-doorway-blocks.md) that is a rule about movement alone.
- **Left as it is:** the other strangers keep the tag. So a spell that heals, cast from afar, still flies past a stranger (by touch it should arrive). To take the tag off everybody would mend that, but then an area
  spell in a full town sends one refused hit for each bystander, and there is a limit on how many hits a page may send; the blast would have to leave them out first, and so would
  the search for whom a touch spell meets. That belongs to the wider hunt of OT3-3408.
- **Proof:** the Lua runner ("finding 2523"); not run yet. Not played: a duel between two strangers, a fire spell at a target and one with an area beside them.
- **Needs:** an engine bake (client Lua). **Ticket:** OT3-3408.
