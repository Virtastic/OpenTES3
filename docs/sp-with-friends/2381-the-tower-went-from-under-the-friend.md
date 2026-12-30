# 2381: the owner signed out, the tower went from under the friend, and the fall could kill them

- **Where:** server `src/server.ts` (`losesGround`, `deliverShift`), `src/core/playerstate.ts` (`hp.fall`), `src/net/connection.ts` (arrival), `src/plugins/builtin/strongholds.ts` (`builtUp`).
- **What the player sees:** you look at the view from a friend's tower. The friend signs out, leaves the party, teleports or walks two cells away: the tower is gone, you fall and take the full damage. The same at the
  first step out of the upper door when the owner has left while you were inside, and when you sign in again where their roof was.
- **Measured** (rays through the retail meshes, with and without the things that quests switch): 2154 units below the upper door of Tel Uvirith's tower; 1038 below the roof hatch at Indarys Manor, 1004 at Rethan Manor;
  over 800 at a quarter of the places one can stand on in Raven Rock. By the game's own formula, with full fatigue, 2154 units take 110 health at Acrobatics 5, 85 at 30 and 39 at 80; 1000 units take 38, 28 and 11.
- **Cause:** the building belongs to the owner's world, and the friend sees that only while they follow. In the original game this cannot happen: the building scripts change nothing while the player is in the cell.
- **Who:** guests at a stronghold or at Raven Rock. **Severity:** high: killed by somebody else's log-out.
- **Fix (OT3-3376):** the first fall within ten seconds after something other than a person has gone from under a player with a change of worlds, or after an arrival at a stronghold's site or at Raven Rock by anything but walking,
  costs no health and does not knock them down. The next one hurts again. Who loses the connection in the air and is back within a minute has that one fall left.
- **Not changed:** they still drop to the ground, and the buildings still go at once. Holding the building until the friend has left was the other way; it needs a world that belongs to nobody present.
- **The leader's next stage** takes a scaffold away without a change of worlds: finding [2555](2555-the-next-stage-took-the-scaffold.md).
- **Not reached:** while no simulator holds the place, the page takes a fall off the bars itself and the rule does nothing.
- **Played:** s2233, red on 65b8c54f without the mend, PASS on the release head 36aaf16f6 (24 December, 16:09 UTC): the owner signs out, the friend falls 1,037 units from the vanished roof
  and loses nothing, and a later fall costs what the measured one did (28 of 155). An owner who walks away is not played.
