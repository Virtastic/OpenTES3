# 2658: attacked by whoever saw the simulator's idle body

- **Where:** `openmw/apps/openmw/mwmechanics/actors.cpp` (`Actors::update`, the choice of a new enemy), with `openmw/files/data/scripts/mp/companion.lua` (the fight on the idle body, handed on).
- **Seen:** not in a run; read.
- **What the original does:** whoever is hostile begins a fight when the player is near enough, in sight and noticed. Sneaking, invisibility, chameleon, a calm and a good standing help.
- **What happens here:** the simulator has a player of its own, an idle body. It is stood outdoors beside whoever came first after a start and stays there for as long as that simulator runs. The choice of a new
  enemy takes it like any player. It never sneaks, is never hidden, and nobody knows it. For scripts that say "StartCombat Player" the companion script turns a fight with that body on the nearest player within
  8,192 units; it did the same with these fights.
  - Around that one spot a beast or a bandit that sees the idle body falls upon the nearest player, however well hidden or liked, behind a hill or a wall, more than a whole cell away.
  - With no player near, the fight is dropped and begun again every second.
- **Who:** everybody who is about that spot, alone too; elsewhere nobody. After a restart the spot is another. Live has it. **Severity:** medium.
- **Fix (OT3-3610):** on the simulator the idle body is left out of the choice. Players' bodies are judged as before, with their own sneaking and standing. A script's "StartCombat Player" is still handed on.
- **Proof:** `server/test/idlebodyfight2658.test.ts`: the wiring read. **Written, not run.** Not played.
- **Needs:** a new simulator (C++); no change on the page.
