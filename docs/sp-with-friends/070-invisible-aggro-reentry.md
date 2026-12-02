# 070: An enemy you aggro, leave and come back to is invisible (player report, live hotfix 3)

| | |
|---|---|
| Category | combat, cell loading, rendering |
| Severity | high if real: an enemy you cannot see can still hit you; every player in a dungeon meets it |
| Who | reported by a player on play.opentes3.com, hotfix 3 (engine 2f28e4c288b1, head 4eddfded5) |
| Status | NOT REPRODUCED on the WebGL2 test engine (5 runs, 27 checks, every variant asked for). Open: the WebGPU run below |
| Ticket | OT3-1453 (OT3-1063) |

## The report

"If they go into a cell or somewhere that will load and they aggro an enemy and then leave and come back the
enemy is invisible."

## How it was hunted: s1481

`wasm-build/mp-scenarios/s1481-aggro-leave-return-visible.mjs` covers every variant of the report. Each check
reads, on every client in the cell: the enemy's probe row (it is in the engine's active actors, so enabled and in
the scene), that it is not in `actorProbeOff` (disabled), not "far", and that the holder's newest pose for that
body (`__omwActorTap`) is fresh and within 400 u of where the client draws it. Since the last change it also faces
the enemy and saves a frame (`wasm-build/harness-out/s1481/`) with the centre's colour statistics.

| part (`S1481_ONLY`) | variant | result on morrowind:hf3fde568 / openmw-mp:hf3fde568 |
|---|---|---|
| cave | Addamasartus, tanisie verethi (Fight 90): hitn: pull, door out, straight back in | visible |
| cave | the same, back after the peer's "aggro reset" window | visible |
| cave | a friend (B) inside the whole time; A pulls, leaves, comes back | visible to A and B (and to B while A was out) |
| cave | mulvisie othril killed, A leaves and comes back | the body lies (dead row); the other slaver still stands |
| chase | a real fight: A stands 300 u off until she strikes (hit on peer, A 155 -> 149), runs for the door with her on its heels, back at once / after 30 s; alone and with B inside | visible to A and B, 4 times |
| crab | Seyda Neen's placed mudcrab (exterior): pulled (aggro target pid=A), A snaps to -1,-9 and back at once, then after its "aggro reset ... healed=1" | visible, at the holder's pose |
| spawn | a levelled mudcrab spawn (net id 5, a runtime actor every client builds from the server's net object): pulled by net id, out of the cell and back at once / after 30 s | visible, the nearest row is that net id |
| fork | a private fight (OT3-269/644): C strikes Thavere Vedrano in the lighthouse until `phase.fork`, door out and back at once, then out until the fork is dropped, back; D (base) in the room, then C alone | visible to C (her copy, hp 60) and D (the original, hp 63) every time |

Runs (one lane, no retry, pinned worktree at f3fde568): logs in `~/opentes3-work/invisaggro/s1481-run{1,2,3,4,6,7}.out`
(run 5 is void: a killed earlier run kept writing into it). Runs 6-7 checked the frames: the camera is third person,
so the player's own body stands in the middle of each frame and the enemy beside or behind it; the frames are for
a side-by-side look between renderers, not an automatic verdict.

So none of the "ghosting" mechanisms suspected hides the enemy on the WebGL2 engine:
- the private-fight fork (finding 069, forkCorpses, OT3-269/644): the attacker keeps seeing a copy, the friend the
  original, across a door, a quick return and the fork's end;
- the aggro / threat / leash and its reset-heal (OT3-1077): reset seen, the crab stands where the holder has it;
- far-disable / ObjectEnabled (OT3-792): no ObjectEnabled is involved in any variant, nothing is disabled;
- out-of-phase hiding, OT3-1378 away copies, OT3-1446 relocated copies: none of the enemies moved cell or was
  tagged; the home check never fired on them.

## What is different on live: the renderer

Since 2026-12-01 21:20 UTC the live engine is an `OMW_WEBGPU=1` bake and the server's `[renderer]` makes WebGPU the
default for Chrome desktop and Edge (memory: release 2026-12-01, "WebGPU live"). hotfix 3's engine 2f28e4c288b1 is
one (`opentes3:prod` preloads the WGSL shaders); the harness engine `morrowind:hf3fde568` is not (TEST_HOOKS=1,
WebGL2 only). Most players therefore draw with WebGPU, and every run above drew with WebGL2.

s1481's checks before this change were the ENGINE's word (the body is in the scene, enabled, posed): a renderer
that does not draw a body the engine holds passes all of them. That fits the report exactly: the enemy is there
(it fights), only not drawn. The engine side that hides an actor is `Actors::updateVisibility` / the out-of-range
gate in `mwmechanics/actors.cpp` (`setNodeMask(0)`), measured from the player as well as the anchors, so a body
beside the player is never hidden by it; the probe's `far` agrees.

Prime suspects on the WebGPU side (OT3-1029, all live with the WebGPU engine):
- round 11-13's KEPT DRAWS (`wg_keep.hpp`, `Scene::drawKept`): a leaf drawn again from its record when its chain,
  textures and geometry stamp did not change. A cell unload frees an actor's drawables and the reload builds new
  ones; records are keyed by chain structure, camera and order in the frame and pin what they compare by address.
  An enemy in combat has its weapon drawn (a new attached part) and animates (skinned geometry re-uploaded).
- the arena's geometry re-uploads for animated meshes (round 11's note: "geometry re-uploads into scattered arena
  ranges").

## The run that decides it (needs a bake: coordinator)

1. Bake an `OMW_WEBGPU=1 TEST_HOOKS=1` engine from f3fde568 or later (as `morrowind:webgpu-<tag>`).
2. `HARNESS_RENDERER=both SCENARIOS=s1481 HARNESS_LANES=1 HARNESS_RETRY=0 ENGINE_TAG=morrowind:webgpu-<tag> ...
   bash ci/jenkins/run-harness.sh` and compare `harness-out/s1481/*-webgl2-*` with `*-webgpu-*` frame for frame
   (`S1481_ONLY=chase,cave` keeps it short).
3. If the WebGPU frames lose the enemy: once more with `HARNESS_WGKEEP=0` (every draw in full) to split kept draws
   from the rest.
4. Ask the reporter for their browser and the renderer line (`?renderer=webgl2` as a workaround to try).

## Fix

None yet: no root cause is proven. Nothing is changed in the game code. A fix waits for the WebGPU run (or for a
reproduction from the reporter's own renderer).

## Side observation

In the chase part, after A's first flight and return, tanisie verethi stood 118-150 u from A and did not strike
again for 40 s (twice), while she struck B's avatar when B was in the room. Not the reported bug; noted for the
aggro work (OT3-1077).
