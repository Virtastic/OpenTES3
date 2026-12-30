# 2689: somebody killed while drawing back for a blow gets up again on a friend's screen

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`actorPose`), as the simulator runs it.
- **What:** the simulator tells the pages with each pose whether somebody is striking. The engine takes that mark off when a body is raised, not when it dies: the AI that sets it no longer runs for the dead. So
  whoever is killed while drawing back, or in the middle of a cast, lies there with the mark for as long as the body lies.
- **What it does:** a page takes a blow that begins on a body that lies dead there for a sign of life, and stands it up (OT3-781, there for a death the page got wrong). It waits 1.5 seconds after a death. Whoever
  saw the blow begin before the death is safe: it does not begin again.
- **Not safe:** a friend who was too far off to be sent the poses of the fight, heard of the death, and walks up later. The first pose they get says "striking", and the enemy stands on their screen alone, killed long ago.
- **In the original:** the dead lie.
- **Who:** friends who spread out, when one of them kills an enemy in the middle of its blow. **Severity:** medium. In the live game too.
- **What it is not:** the enemy that stands there deals no blows, for a copy only shows what the simulator says, and there it lies dead. But the friend cannot open the body while it stands. The others can. It lies down
  again when the friend's page is sent the deaths of the place anew: at the next cell border, or when they come back.
- **What it costs, for those with a script of their own (read, live release):** when a page stands a body up, that body's script begins anew there. Nothing is given twice and nothing is
  taken away: that they died is told once, by the server; the counts of the dead are the server's; a stage does not go back; a talk with somebody dead in one's own story is refused. One count is lost: the spriggans of
  Raven Rock's grove die three times each, and their script keeps the number. Back at 0, `CO_10` 30 does not come when the last one falls. After 15 seconds in the grove the server raises that spriggan
  again (finding [1464](1464-dead-since-the-classes-were-off.md)), and she has to be killed once more, all three times. This can also happen to whoever plays alone, leaves the grove in the middle of the fight and comes back.
- **Not in the saves:** the engine writes no such mark, and a simulator that starts lays the dead of the record down anew. A restart of the server ends it for the old bodies.
- **Fix:** half a second after the fall the mark and the kind of blow no longer go out for a dead body. The weapon stays drawn, as before.
- **Why not at once:** the pose of the fall reaches a page a frame or more before the word of the death. The mark going out there means "the blow is let go": everybody near by would hear the swish and see the arm start,
  at each kill in the middle of a blow. After half a second every copy lies, and a page asks no sooner than 1.5 seconds after a death.
- **What to know:** the mend of finding [2688](2688-the-bite-from-across-the-border.md) rests on this one. Without it the next message brings back the blow that was taken out of a waiting one.
- **Proof:** the Lua runner (`wasm-build/lua-tests/run.lua`), with the simulator's pose and the page's copy together: killed while drawing back and seen from near by, no blow is let go; whoever walks up ten seconds later
  finds the body lying; the living strike as before. Written, not run. Found by reading; not seen in a game, not played.
- **Needs:** a peer image (the simulator reads this script from it). **Ticket:** OT3-3677.
