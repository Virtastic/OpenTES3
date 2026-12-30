# 2524: a shot whose shooter had left the world still went by the shooter's body

- **Where:** `openmw/apps/openmw/mwphysics/projectile.cpp`, `mtphysics.cpp` (`removeCollisionObject`), `movementsolver.cpp`.
- **What was wrong:** a shot in the air is judged by the room and the phases of its shooter's body: which walls and which people are there for it. It kept
  the address of that body and asked it at every step, also after the body had been taken out of the world and freed. In the same way a shot that had just hit
  somebody asked that body who it was, after it could have gone.
- **What a player could see:** a last arrow that flies through a wall or stops in the open.
- **Who:** the simulator and every page, alone too. **Severity:** high, rare. **How it was found:** by reading. Not seen in play.
- **Mend (January):** in the original game an arrow flies on when its archer is gone, and so it does here. When a body leaves the world, its shots take over the room and the phases it had, and
  ask it nothing any more. A shot whose target has left before the hit is dealt with has hit nobody, as if it had met the ground. While the shooter is there, nothing changes: the shot follows
  the shooter's phases as before. When a shooter's body is made again in the same room, the shot knows it and goes past it. Spells of a caster who has died still end, by the rule that was there.
- **Threads:** shots are moved on the physics thread, bodies are freed on whichever thread lets go of them last. Every way out goes through `removeCollisionObject`, which holds the
  collision world for itself; a step holds the same lock. The shooter's body is looked up in the step and no longer taken along from the start of the frame.
- **Left as it is:** the lists of whom a shot may hit and whom it passes are compared, never followed, and made anew for every frame.
- **Proof:** `server/test/shooterleaves3496.test.ts` compiles the real files against stand-ins for Bullet and the actors; not run yet. Not played.
- **Needs:** an engine bake and a peer build. **Ticket:** OT3-3496.
