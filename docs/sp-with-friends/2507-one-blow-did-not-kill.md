# 2507: whoever kills a peaceful person with one blow needed a second

- **Where:** the simulator: `openmw/files/data/scripts/mp/combat.lua` (`onForkHit`), `mwclass/npc.cpp` and `creature.cpp` (`onHit`). OT3-3227.
- **What the player sees:** a blow strong enough to kill a townsperson leaves them standing with 1 health, and they fight back or call the guards. In the original they fall.
- **How to reproduce:** a strong character, a shopkeeper with 50 health, one blow. Seen in s2022 on 60271e3a: 1 of 52 after one blow.
- **Who:** every strong character who strikes a person who was at peace. Bandits and most creatures are fought in the shared world, where one blow killed. **Severity:** low.
- **Cause:** the first blow at a peaceful person is withheld and a private copy of them is made. The copy stood up with the blow taken off its health, and never below 1, so that it did not stand up dead.
- **Fix:** the copy still stands up with 1 health, and a quarter second later it is given back what the person had and takes the blow at once, through the engine's own way: armour, blood, the fall, the murder. Should the copy not stand within ten seconds, or the simulator start again in between, the blow is lost and 1 health is what is left, as before. What an enchanted blade carries lands before it. The copy has been told by then that the player struck first, so the same blow is no second assault, and it sets OnPCHitMe once. The mark travels on the blow itself, so another swing in between counts for itself.
- **Armour counts now for such a blow:** it is weighed against the person's health before armour, as every first blow is, and lands after armour. Somebody well armoured may live with some health left, as in the original.
- **Quests and bounty:** nothing of its own. The person falls as they did at the second blow: in the player's own world, with the same witnesses, the same murder and the same quest steps.
- **When no copy is made:** a full place drops the blow and says so, as before. Where the server makes no copies, the person takes the blow themselves, as before; whoever swung is told of it once, not twice.
- **Proof:** Lua runner, "OT3-3227" (the real `combat.lua` and `variants.lua` together, `companion.lua` at finding 1616's bench), `server/test/oneblow3227.test.ts` (both `onHit`, cut out of the engine). Not run yet. **Not played: unproven.**
- **What stays:** a first blow that does not kill is taken off the health the copy stands up with; since finding 2786 after armour.
- **Needs:** a peer rebuild (C++ and Lua of the simulator); the engine image has the same files.
