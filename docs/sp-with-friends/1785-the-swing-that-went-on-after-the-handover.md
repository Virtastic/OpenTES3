# 1785: an enemy caught mid-swing at the handover went on striking on your screen alone

- **Where:** `openmw/apps/openmw/mwmp/luabindings.cpp` (`puppetControls`), `openmw/apps/openmw/mwmechanics/character.cpp` (`handleTextKey`). **Ticket:** OT3-3060.
- **Who:** whoever is being attacked when the simulator comes back after an outage, or when its first pose of a cell reaches a page that was already
  running the actors itself. Any enemy, not only draugr. The build of 2026-12-09 has the same code.
- **How it should be:** from the first pose on, a creature on the page is a copy. The simulator gives its blows, the page shows them.
- **What went wrong:** the page's own AI had told the enemy to attack. The copy's AI is switched off, so nothing takes that order back, and the engine
  hands it on from frame to frame (`updateLuaControls`: the flag goes to the controls, the controls set the flag). The pose stream wrote every other
  control and not this one. The attack is then made ready by the enemy itself, and so its "hit", "shoot release" and "release" keys are real on
  this page: a second blow, a second arrow. A creature with random attacks starts the next swing by itself.
- **What the player had of it:** as in finding 1784: health taken by the page until the simulator's next report, armour skill, a knockdown on this page only.
- **Fix:** the pose stream clears the attack with the other controls, and no blow, shot or spell of a copy is real, whatever it had begun before.
  A player's body on the simulator is not a copy (`avatar.lua`), and strikes as before.
- **Proof:** Lua runner: the two engine lines played as a model, which went on for good before the fix, and checks on the source. The syntax gate passes in both
  modes. Read, not seen in a game.
- **Seen in a game:** s1885 prints `VERDICT 1784` at the first ice troll: the blows of the simulator beside what the page took off by itself (mirror `blows`).
  It covers 1784. The handover of this finding is not played.
- **Needs:** engine rebake.

## Every text key, and whether a copy can do it for real

| key | does | for a copy |
|---|---|---|
| `sound`, `soundgen` | plays a sound | yes, and meant to |
| `equip attach`, `unequip detach`, `shoot attach`, `shoot follow attach` | shows or hides a weapon, shield or arrow | looks only |
| `hit`, `chop hit`, `slash hit`, `thrust hit` | the blow | only one begun before the handover: this finding |
| `start` of an attack without a hit key | the blow | yes, until finding 1784. Also when the copy showed a spell with an attack gesture (538) |
| `shoot release` | the arrow | only one begun before the handover: this finding |
| `spellcast` release | the spell | only one begun before the handover: this finding |
| `containeropen: loot` | opens the container's window | no: only the page's own click plays that group, and only on containers |

A block has no key: it is judged inside the blow (`Creature::hit`, `Npc::hit`), and a copy deals none. A script's `Cast` at a copy goes to the simulator as an order (OT3-291).
