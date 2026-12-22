# OT3-1202 (BL1): the blood of a blow lands on the body, not on the box

Status: **bug fix, diff ready, not applied.** Pass 168 (2026-12-04). Diff:
`~/opentes3-work/gfx-diffs-combined/fix-OT3-1202.diff` (base `f4b6d68af`, `git apply --check` clean;
combat.cpp +27/-14, new `mwmp/hitcontact.hpp`, new host test `mwmp/test/hitcontact_test.cpp`).
Needs an engine rebake **and** a peer rebuild (same code; the peer's point is what OT3-1220b relays).

## The bug
`getHitContact` (`combat.cpp` ~939-945) puts the melee contact point at `halfExtents.y()` from the victim
toward the attacker whatever the angle, plus up to +/-50% of the width sideways and 20%-100% of the height.
`halfExtents.y()` is the *long* axis of a guar, kagouti, nix-hound or alit, so a flank blow sprays 1-2 m
out in the air; the 100%-height top floats over a low back. `projectileHit` uses the bullet contact on the
actor's collision box: the box corners and the box top give the same floating blood for arrows.
Since OT3-1220/1220b the peer's point is relayed to every watcher, so one engine fix corrects both.

## The fix (no ray)
`MWMP::HitContact` (pure float math, no osg):
- `bodyContact(feet, yaw, half, toAttacker, side, height)`: models the body as an ellipse of the half
  extents turned by the victim's yaw, puts the point on that ellipse in the attacker's direction at
  `inset` 0.85 (on the hide, not the hull), side spread across the blow, then clamps back inside the
  ellipse. Height spread changes from 20-100% to 25-85% (`deviate(0.55, 0.3)`).
- `pullOntoBody(point, feet, yaw, half)`: used in `projectileHit` on the physics point; outside the
  ellipse it is pulled in radially, above 85% height it is lowered; inside points are unchanged.
  `projectileHit`'s `hitPosition` (blood, onHit, on-strike enchantment area) all use the corrected point.

Why not a ray against the mesh: a ray costs a physics query per landed hit on both the client and the
peer, the actor's physics shape *is* the box (a ray would hit the same face), and a mesh ray needs the
render node (absent on the headless peer). The ellipse is free, deterministic per random draw, and works
for creatures with no physics shape (the extents fall back to the engine's default box).

## Proof
- Host test (`c++ -std=c++17 -I.. hitcontact_test.cpp`): 45 checks, 0 failed. With `-DOLD_FORMULA`
  (the current combat.cpp formula) 37 of 45 fail (flank point 110 u out on a 40 u-wide guar, etc.).
- `syn.sh` on combat.cpp with `EXTRA="-I sdlstub -I emstub"`: rc=0.
- After the bake: the OT3-1220 two-client outline (look-OT3-1220-plan.md) with a guar struck from the
  flank; the spray should sit on the hide in both WebGL2 and WebGPU.

## Risk
Cosmetic for melee. For arrows the moved point also feeds `onHit` and the on-strike enchantment's area
centre (moves by at most the box-to-ellipse gap, tens of units). No network or save format change.
Unblocks BL6 (OT3-1233): its ray down starts from this point.
