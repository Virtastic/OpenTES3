# 2535: nobody could walk into a shot indoors, and a shot went along when its shooter changed rooms

- **Where:** `openmw/apps/openmw/mwphysics/actorconvexcallback.*`, `projectile.*`, `mtphysics.cpp` (`changeRoom`), `physicssystem.cpp` (`updatePtr`). **Ticket:** OT3-3497.
- **What was wrong:** the simulator holds many rooms in one collision world, and a shot in the air is judged by the room and the phases of its shooter's body (OT3-208, OT3-874). Two gaps, both found by reading:
  1. When somebody's own step touches a shot, the shot's own body was asked, and nobody ever gives that one a room or phases. Indoors nobody could walk into a shot; out of doors somebody in another
     character's story was hit by an arrow that flies through them.
  2. A player who goes through a door while both places are held keeps the body, which takes the new room. The shots still in the air went along: through the walls and people of the place they were shot in,
     and into whatever has the same coordinates in the new one.
- **Who:** the simulator only; a page and the single-player game have one room. **Severity:** medium by the ticket; how often it happens in play is not known. The live release has both.
- **Mend:** whoever steps into a shot meets it as it meets them: by its shooter's room and phases. When a body changes rooms its shots stay behind, with the room and the phases it had, as when a shooter leaves
  the world (finding 2524). If the shooter comes back while the shot flies, it knows the body again. Whoever had just been hit and changes rooms stays hit. From one outdoor cell into the next nothing changes.
- **Changes who is hit:** indoors a shot now also hits whoever walks into it, as in the original game. So it wants a fight with bows and spells on the simulator, indoors and out, before it ships.
- **Proof:** `server/test/shooterleaves3496.test.ts` (the real files against stand-ins for Bullet); written, not compiled, not run. Not played.
- **Needs:** a peer build and an engine bake.
