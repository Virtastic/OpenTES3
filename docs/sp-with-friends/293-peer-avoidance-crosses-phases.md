# 293: peer walkers steer round actors of another phase (OT3-1741)

- **Where:** sim peer, `Actors::predictAndAvoidCollisions` (mwmechanics/actors.cpp), switched on by finding 292.
- **What:** the steering looked at every actor the peer holds. The peer holds every active phase side by
  side (OT3-207), and a variant copy of a forked NPC (OT3-562) stands where its original stands. A walker
  swerved round actors its own players cannot see: another phase's avatar, guard or copy. Two phase twins
  walking the same road pushed each other off it.
- **Who:** anyone whose quests fork an NPC that walks (escorts, travellers), or whose friend is in another phase
  on the same road.
- **Severity:** medium. The walker swerves round nothing on screen, and twins can stall each other.
- **Root cause:** physics already lets actors in different phases pass each other (phasefilter.hpp
  `phasesCollide`), but the avoidance code had no phase check. It also had no early room check. Different
  held interiors are rejected only later, by getLOS (OT3-875), after the collision maths has already run.
- **Fix:** `considerOther` returns at once unless `MWMP::phasesMeet` and `MWMP::roomsMeet` both hold. It runs
  after the cheap distance check. Both checks are inert off the peer.
- **Test:** server/test/peeravoid.test.ts "finding 293" (failed first).
- **Proof:** unproven. Needs a peer (tier2) rebuild. The browser engine shares the source, but the setting is
  off there.

## The rest of the 292 audit (no defect)

- **Exact spots (AiTravel/AiEscort to a marker, `GetDistance < N` triggers):** `timeToCheck` is capped by
  `getTimeToDestination`, so steering fades out as the walker reaches its point. A finished package leaves
  an idle NPC, which is never steered. `Position`/`PositionCell` teleport and are unaffected.
- **Guards on a post, shopkeepers:** an NPC with no package, or with a stationary AiWander (distance 0), is
  neither steered nor gives way (`shouldGiveWay` needs `!isStationary()`). Only wanderers with a wander area
  side-step, and never backwards (`y >= 0`), so they cannot be pushed off their area. Dialogue conditions on a
  post hold.
- **Tight interiors:** only wanderers and moving walkers take part, as in desktop OpenMW with the option on.
- **Cost (OT3-656):** asleep actors are skipped. With more than 32 actors the peer checks only the
  AvoidanceGrid neighbours, within 200 u. The ray cast (getLOS) and the awareness check run only for a
  predicted collision. The new phase and room checks (a map lookup and a cell compare) run after the
  distance cut.
