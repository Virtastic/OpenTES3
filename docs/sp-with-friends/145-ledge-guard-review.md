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
  300 u; the physics would hurt them. The probe used to start 200 u above the last ground, so in a multi-storey interior an upper floor less than 200 u overhead read as ground (a "step up"), and the next sample past that floor's edge saw a false drop from it and cut the leg. **Fixed in a follow-up:** the probe now starts at the walker's own height band, 96 u above the last ground (scaled with a sample's length on coarse legs), raised only by the leg's own climb in that sample, at most a 45 degree slope. A ceiling lower than 96 u is one no walker passes under anyway. Host checks: the gallery case and a stair climb, 22/0, and 2 of the new checks fail on the old header.
- **Scenario:** s1563 (unrun) walks an escort over Balmora's Odai bridge and up the west bank's stairs. It fails if the escort stands still for 30 s away from its destination, never crosses, or never climbs.
- **Proof:** `server/test/ledgeguard.test.ts` 5/0 (3 new pins), 1/4 on a5075a1f7's engine code.
  tsc clean, Lua runner 4291/0. Engine and peer rebuild needed; unbaked.
- **s1563's first run (hotfix 10 images 4af9ae17, both tries failed): not the guard.** The escort
  "stood still 30 s" at (-19041,-12957,276) on the bridge deck, and at (-18659,-13501,183) on the
  east bank on the retry. The peer log shows why: the scenario snapped A 200 u to the side of the
  guide's heading, which at the Odai is the river. A sank to the bed (`avatar #2 follow-teleport to
  (-19071,-13148,-150)`, then `avatar #2 submerged ... at (-19071,-13148,-150)`; try 2:
  `(-18903,-13644,-99)`), and the guide reported its charge at 467 u (402 u on try 2), 3D, every 5 s
  while it stood. That is AiEscort's out-of-range branch: once the charge falls behind, it waits in
  `idle3` until the charge comes within 250 u + half extent, as vanilla does. The peer printed no
  `escort stall on peer` line, and that line fires only while the charge is in range and `pathTo`
  returns false (a cut leg would produce it). A waited for the guide to move 460 u, and the guide
  waited for A: a deadlock in the scenario. Vanilla's `pathTo` would have stood the same. **Fix
  (scenario only):** A now snaps onto the guide's own track one sample behind it, which is ground
  the guide walked, never off a bridge's side. Unrun.
- **Still open (not seen in a run):** a partial plan whose extension the guard cuts the same way on
  every replan leaves the walker at the edge for as long as its target stays unreachable. That is
  the intended result at Akulakhan, but it has no give-up. If a run shows an escort or traveller
  logging `escort stall on peer` with a cut leg near a river or cliff, add a bounded fallback then.
- **Observability for the missing give-up (81c714abb):** a peer walker that has stood more than 20 s
  at a leg the guard cut now says `[mp] cliff stand on peer: <id> stood N s at (x,y,z), target D u,
  drop H u, package P`, at most once a minute per walker (`LedgeGuard::StandWatch`; the drop comes
  from one extra 8192 u ray, only at a cut, -1 = no ground). The server counts each line as
  `opentes3_cliff_stands_total{package}` and logs `peer.cliff_stand`. Behaviour is unchanged. A
  live non-zero counter outside Akulakhan is the signal to add a bounded fallback.
- **s1570 (written, unrun):** an AiTravel along Ebonheart's south brink (LAND 1,-13: plateau z 1264,
  the sea cliff below) in two legs must arrive, never stall 30 s, never drop below z 1000, and
  never trip the stand line: the guard must not strand ordinary travel along a cliff.

## Proof 16cdd7c5: s1570's stop was the castle gate, not the guard

Both tries stood at 10222,-100713,1380 (vilamon, then pilus amatius), 1305 u short of START. The
peer's log of the whole walk (the SIMPEER LOG tail from 18:18:22, the order at 18:18:40) has no
'[mp] cliff yield on peer' and no 'cliff stand on peer' line, so 67a6681cf's give-up never had a cut
to give up on. The spot is Castle Ebonheart's gate: ex_imp_kdoorframe_01 (10218,-100634) holding
ex_imp_loaddoor_03 (10151,-100634) at the end of ex_imp_bridge_01; the plateau the legs used is
walled and reached only through that load door, which AiTravel never crosses (vanilla too).
Scenario, not product: s1570's legs now run on the causeway east of the gate (the road both walkers
climbed and followed at z 1332, over the bridge), and `server/test/s1570plan.test.ts` keeps every
destination there (fails on the old plateau legs). No rebuild for this.
