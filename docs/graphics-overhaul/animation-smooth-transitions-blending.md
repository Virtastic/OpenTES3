# Animation blending: actors snap between poses; OpenMW's blend rules ship but are off (OT3-1065, pass 58)

**Priority: P2** (AB1), **P3** (AB2). Look track, next tier after the top 10. The parts below "What we have now" are read from the
engine code, `openmw/files/settings-default.cfg` and `fsroot/resources/vfs/`.

## Where this stands (OT3-2570, 2026-12-22)

**The switch is in: `?animblend=1`, off on every tier,** on the live `[fx] off` list. Page and server only, no engine rebake. **Never seen in the game yet**; scenario s2570 films
the same movements without and with it. On for everybody is the maintainer's question (row 72), after seeing the films. **Not for Christmas** (pass 330): the two engine fixes of OT3-2571 are not written, so the switch stays off.

What is below was measured outside the game: the engine's own blend code and loader, built natively, on all 162 retail animation files (people, beast races, creatures, first-person
hands, werewolf).

- **It eases what it should.** 2,120 changes of movement: the worst bone turns 69 degrees in one frame today, 9.6 with easing (means). No broken pose, and after the easing every
  bone is exactly where it is today. The sphere centurion still jumps (137 degrees, 156 today). 4,000 weapon and movement changes every 1 to 12 frames: also no broken pose.
- **What counts stays the same** (read): text keys, the moment a blow lands, its strength, speed, and what is sent to others come from the animation's time, never from the bones. At the
  hit the weapon hand is at the same place on and off (0.00 units). A friend's figure is eased on the watcher's screen only. The sim peer is told `false` in its own settings.
- **The exception: the player's own arrows and thrown weapons** leave from the drawn hand. The aim is the same; the starting point moves by 0 to 2 units for a bow or crossbow at 30 to
  60 frames a second in third person (up to 12 for the bow in first person), and for a knife thrown at once by 13 to 44 at 60 and about 62 at 30, mostly forward or back. The frame rate
  alone already moves that point by 60 to 70 today.
- **Cost, natively, 30 people:** about 8 microseconds a person while easing, 5 at rest, 22 on the frame of a change, 12 kB a person. **Not measured in a browser**, where a weak processor may
  take several times that: s989 at a crowd with `MEASURE_TIER=low`, once plain and once with `MEASURE_AB_QUERY=animblend=1`.
- **Before it is on for everybody, two engine fixes** (OT3-2571): the blend controllers of an old skeleton are never let go, so each change between first and third person, or into a werewolf,
  keeps the old skeleton in memory until that person is gone (upstream has the same); and a 0-second rule for the release of a shot, so that thrown weapons start where they do today.

## What we have now

- `[Game] smooth animation transitions = false` (`openmw/files/settings-default.cfg:314`, the upstream default; the
  page's settings block in `play/index.html` does not set it). So every animation change (idle to walk, walk to run,
  draw weapon, attack wind-up to recoil, hit stagger, the turn of a remote player's puppet) is a hard cut from one
  keyframe pose to the next: the vanilla 2002 look, most visible on the many NPCs of a town and on other players'
  puppets, whose state changes arrive in bursts over the network.
- The engine code is there and compiled: `mwrender/animation.cpp:760` loads blend rules per KF source when the setting
  is on, `:1229` wraps each bone's controller in `NifAnimBlendController` / `BoneAnimBlendController`.
- The rules file ships already: `fsroot/resources/vfs/animations/animation-config.yaml` (69 lines, upstream's global
  config: 0.25 s sine blends between most groups, faster ones for attacks and hits) is in `openmw.data`.
- Archive check: no note covers animation (`actors-npc-draws-skinning.md` is draw counts and skinning cost only).

## AB1 (P2): turn smooth animation transitions on in the browser client

- **How:** one line in the page's generated `settings.cfg` (`[Game] smooth animation transitions = true`), behind
  `?animblend=0` for a before/after. The sim peer keeps `false` (it draws nothing; blending only changes bone
  transforms, not text keys).
- **To check before shipping (the MP risk):** that blending never moves the accum root (the root bone's travel that
  gives an actor's speed): upstream excludes it, confirm in `NifAnimBlendController` that the client's own movement and
  the speed-envelope check see the same velocity on and off. Hit and release timing come from text keys and do not
  change. A two-client run (s990-style) with the player walking, running, drawing and attacking: the server's
  speed-envelope refusals (observe mode) must be equal on and off.
- **Speed check, answered by reading the code (pass 59): blending does not change movement speed.**
  - Root motion is read from the raw track, not the blend. In `Animation::resetActiveGroups`
    (`openmw/apps/openmw/mwrender/animation.cpp`, the `useSmoothAnims` block) the blend controller is only what is
    attached to the bone as its update callback; `mAccumCtrl = it->second` keeps the original
    `KeyframeController`. `Animation::updatePosition` (`mAccumCtrl->getTranslation(newtime) - ...(oldtime)`) and so
    `runAnimation`'s returned movement never pass through `NifAnimBlendController`/`BoneAnimBlendController`.
  - The visual root cannot drift either: `ResetAccumRootCallback` is added to `mAccumRoot` after the blend callback
    ("make sure reset is last") and zeroes the accumulated axes (x, y) every frame, blended or not. Only z (not
    accumulated) is blended, which is pose, not travel.
  - Speed scaling is from text keys: `CharacterController` sets `mMovementAnimSpeed` from `getVelocity` /
    `calcAnimVelocity` (key positions on the raw nonaccum track), and the OT3-1082 puppet gait
    (`mwmp/puppetgait.hpp`) uses the same values. None of these read a blended transform.
  - So the position the client declares (physics fed by `runAnimation`'s movement) is the same on and off; the
    speed-envelope check sees no difference. One remaining visual-only effect: the legs ease into a run over the
    blend window while the body already moves at full speed (the same travel as today, so no gameplay change). The
    s990-style two-client refusal count stays the proof run when AB1 is implemented, but it is no longer a blocker
    to filing it.
- **Cost:** a page edit, no rebake (the yaml and code are already in `openmw.data`). CPU: one extra matrix lerp per
  animated bone during a blend (0.25 s windows); 20 visible actors x ~50 bones is under 0.1 ms on the A750 laptop
  (estimate, measure with s989 `MEASURE_AB_QUERY=animblend=0`).
- **Look:** still Morrowind: the same animations, eased into each other. It is the setting most OpenMW players turn on.

## AB2 (P3): blend the network puppets' state changes

Remote puppets change animation group when a pose message lands, so even with AB1 a late packet shows a cut followed
by a catch-up. Once AB1 is on, read the puppet update in the client mp Lua (`openmw/files/data/scripts/mp/`) for a
group change applied twice in one blend window (a flicker between walk and run at the threshold) and add hysteresis
there. Client-Lua edit, engine rebake. Do after AB1 has a before/after.

## Not recommended here

`turn to movement direction` and `smooth movement` (`settings-default.cfg:349-352`) change how actors move, not only
how they look: on the sim peer and the speed envelope that is gameplay, not graphics. `weapon sheathing` / `shield
sheathing` need modded meshes. Leave all four off.
