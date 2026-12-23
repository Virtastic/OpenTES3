# To build: row 7 of the January plan, people ease from one movement into the next (pass 358)

OT3-1065, notes only, 2026-12-23. Read on `7b60cefda`. Tickets OT3-2570 (the switch, built, off) and OT3-2571 (the two faults below, **not written**: the one commit that carries that number, `3831a43b4`, is about the dancers of Suran). Measurements: [`animation-smooth-transitions-blending.md`](animation-smooth-transitions-blending.md).

## 1. What has to be written: two small things in the engine

**Fault 1: an old skeleton is never let go.** `Animation` keeps two maps from bone to blend controller, `mAnimBlendControllers` and `mBoneAnimBlendControllers` (`openmw/apps/openmw/mwrender/animation.hpp:209`). Their keys hold the bones of the old skeleton. Nothing empties them, so each change between first and third person, or into a werewolf, keeps one more skeleton until that person is gone.
- **Mend:** in `Animation::setObjectRoot` (`animation.cpp:1847`), beside `mActiveControllers.clear()`, clear both maps. Nothing else reads them: `handleBlendTransform` (`:1322`) makes a controller anew when it finds none.
- Upstream has the same fault, so the lines can go there as well.

**Fault 2: a knife thrown at once leaves from another place.** The projectile starts at the drawn hand (`weaponanimation.cpp`, `releaseArrow`, `launchPos`). While the hand is still being eased it is 13 to 44 units away from today's place at 60 frames a second, about 62 at 30.
- **Mend:** one rule at the end of `openmw/files/data/animations/animation-config.yaml`; the last rule that fits wins:
  ```
  # The release of a shot is not eased: the projectile leaves from the drawn hand
  - from: "*"
    to: "*:shoot max attack"
    easing: "linear"
    duration: 0
  ```
- The release is played from the key `shoot max attack` (`mwmechanics/character.cpp`, state `AttackRelease`). Today the rule `*:*start` to `*:*attack` fits it, with 0.05 s. The rule touches bows, crossbows and thrown weapons only. Drawing the bow (`shoot start`, 0.1 s) stays eased.

**Shaders:** none, no variant, no budget. **Data:** the yaml, baked into `openmw.data`. **Needs:** an engine bake. Peer: it reads the same file but is told `false` in `server/src/core/gamedata.ts:313`; keep that line, or arrows on the simulator would move too.
**Effort:** half a day for both with tests (estimate; the plan said two days).

## 2. The switch

`animblend: tiers: ''` in `omwOutdoorLooks()` (`play/index.html`, about line 3604) becomes `'mid high'`, then `'low mid high'` after low's frame time. It writes `[Game] smooth animation transitions = true`. `?animblend=0|1` and `[fx] off` work already. **The mend goes into the January bake with the switch still off;** turning it on is a page change of its own.

## 3. Tests that are red before

- New `server/test/animblend2571.test.ts`; it skips without `openmw/`:
  1. **The rule.** Read the yaml, apply it like `AnimBlendRules::findBlendingRule` (from the last rule upwards, `*` at either end): `throwweapon: shoot start` to `throwweapon: shoot max attack` must give 0 (today 0.05). And what must stay: `weapononehand: chop start` to `chop max attack` 0.05, idle to `idlesneak` 0.4, bow idle to `shoot start` 0.1.
  2. **The maps.** Both `clear()` calls stand inside `setObjectRoot`, before the new root is made. This is only a look at the text. The real proof is the run below.
- When the switch goes on: `LOOKS.animblend.tiers` in `outdoorlooks.test.ts`, and the first test in `motionplan.test.ts`, which pins that nobody has it without asking.

## 4. The run that decides

- **s2570** (`MEASURE_ON=1`, `wasm-build/motion-looks.mjs`): the same movements filmed without and with it, a friend, one's own hands, one's own figure.
- **The two pictures:** the rows of stills `friend`, moment 4000 (draws the sword), off and on: the arm jumps in one still today and travels over two or three with it. No if a foot slides or an elbow bends the wrong way.
- **Memory:** in the same boot change between first and third person 40 times, with a wait after it; the engine's heap may not grow by more than for the first change. Without the mend it grows each time.
- **Cost:** s989 at a crowd with `MEASURE_TIER=low`, once plain and once with `MEASURE_AB_QUERY=animblend=1`.

| number | today | to reach |
|---|---|---|
| worst bone in one frame at a change of movement (native, 2,120 changes, mean) | 69 degrees | 9.6 |
| start of a knife thrown at once, against today | 0 | 0 (13 to 62 units without the rule) |
| weapon hand at the moment a blow lands | 0.00 units | 0.00 |
| main thread, 30 people, native | - | 5 µs a person at rest, 8 easing, 22 at the change; **30 people at rest: 0.15 ms. In a browser on a weak processor several times that** |

- **Must not change:** when a blow lands, its strength, walking speed, what is sent to others: all come from the time of the animation, never from the bones (read). Low's frame time: on only if the median is within the scatter.
- **What goes out for it on low, if it costs more:** people's shadows in rooms (`indoorshadow=0`), 0.2 to 0.4 ms of main thread (estimate).
- **Smallest version worth shipping alone:** both mends with the switch on for mid and high.

## 5. The WebGPU rebuild

Steps 1 and 2 do not touch people. For step 3 there is one wish, no design yet: **the final bone matrices must stand after the update and before the cull.** Both blend controllers are update callbacks, so that holds today; do not move the easing into a cull callback.
