# 145: the cliff guard of finding 144 ended walks at the brink, cost rays every tick, and missed two straight moves

- **Where:** `openmw/apps/openmw/mwmechanics/aipackage.cpp` (`AiPackage::pathTo`),
  `aipackage.hpp` (`mLegCut`), `aicombat.cpp` (`AiCombatStorage::updateMovement`, the side-step
  dodge). OT3-1611 (review of a5075a1f7, before it bakes).
- **What (found by reading the unbaked fix, not in a run):**
  1. **The edge was reported as an arrival.** Once a walker reached the end of a cut leg its path
     was empty and constructed, so `checkPathCompleted()` made `pathTo` return true. That finishes
     an AiTravel, an AiEscort (`GetAIPackageDone` goes to 1, quest scripts move on) or an AiPursue
     at the cliff, not at the destination. Before 144 the actor kept walking to the destination,
     so this was a new regression for every walking NPC whose straight leg was cut.
  2. **Rays every reaction tick.** The straight fallback (one point, source `"straight"`) was
     clamped again on every reaction tick (4 a second), up to 64 rays each time, for every walker
     on it, and not only when a plan was made. The web build sits on that fallback while its navmesh
     tiles build (OT3-761), which is when a crowded cell such as Balmora or Vivec loads: 30 walkers
     gave about 7,700 rays a second until their tiles were built.
  3. **Unguarded straight moves.** (a) When the destination is in sight, `pathTo` replaces the plan
     with one straight leg to it. "In sight" is a ray at eye height, and a player across a chasm is
     in sight, so this leg was as dangerous as the ones 144 guarded. (b) AiCombat's side-step dodge
     (melee, bipedal, 0.1 to 0.2 s sideways) has no cliff check at all. Backing up has one (vanilla
     OpenMW).
- **Who:** every walking NPC or creature in a straight-leg case, on the peer and in the browser's
  single-player game. pathTo is the same code in both. In multiplayer the clients do not run AI
  for the peer's puppets, so the cost is the peer's for the shared world and the browser's alone
  in single player.
- **Severity:** medium (1 would end escort and travel packages early near cliffs; 2 is a load
  spike while cells load on the peer).
- **Fix:** `mLegCut` records that this plan's leg was cut. Reaching the end of a cut leg is not
  an arrival: the walker stops, faces its destination, `pathTo` returns false, and it plans again on
  the next reaction tick. The guard runs only when the path was just rebuilt, or the first time a
  partial plan is extended, so it runs once per plan. The in-sight straight leg counts as a
  straight leg. The dodge uses the back-up cliff probe (a down ray beside the actor, 96 u below its
  feet). It tries the other side when the chosen side is a drop, and it skips the dodge when both
  sides are. Flyers and swimmers are not affected.
- **Checked and left alone:** stairs and ramps (sampled every 64 u, so a step down is far under
  300 u), Vivec's and Ebonheart's bridges over water (water is a floor), thin plank bridges (their
  collision is solid), the Ghostfence and Mournhold (walkable ground or navmesh). Cliff racers
  and other flyers are skipped. Vanilla NPCs do not deliberately walk off drops deeper than
  300 u; the physics would hurt them. One residual risk: the probe starts 200 u above the last
  ground, so in a multi-storey interior a straight leg passing under an upper floor that is less
  than 200 u up can read that floor as ground and cut the leg when it ends. That happens only on a
  fallback or partial leg, and the actor then replans. It is not fixed.
- **Proof:** `server/test/ledgeguard.test.ts` 5/0 (3 new pins), 1/4 on a5075a1f7's engine code.
  tsc clean, Lua runner 4291/0. Engine and peer rebuild needed; unbaked.
