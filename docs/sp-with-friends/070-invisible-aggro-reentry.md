# 070: An enemy you aggro, leave and come back to is invisible (player report, live hotfix 3)

| | |
|---|---|
| Category | combat, cell loading, rendering |
| Severity | high if real: an enemy you cannot see can still hit you; every player in a dungeon meets it |
| Who | reported by a player on play.opentes3.com, hotfix 3 (engine 2f28e4c288b1, head 4eddfded5) |
| Status | NOT REPRODUCED (WebGL2 and WebGPU, h2dd6c723). One ghost/variant gap fixed (OT3-1453, below); the extended s1481 is ready to run |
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

## The ghost and variant pass (OT3-1453, 2026-12-02)

The maintainer's reading: our ghosting does not track the enemy across a load screen. Every path was traced in code,
with the harness off (the OT3-407 gate held the machine):

| path | what happens | verdict |
|---|---|---|
| A strikes an NPC with Fight < 80: fork (fork.ts), copy in phase K | A's own copy of the original is puppeted by the copy's poses, which ride the [K] batch under the original's ref; the original is tagged "every phase but K" | fine while A is in the cell |
| A takes the door mid-fight | `sweepVariants` (2 s pass) retires the copy as soon as nobody of K is in or beside the cell; `forks.sweep` drops the fork: A's `forked` fact is cleared; `ghosts.releaseRef` ends the fight engagement after LINGER_MS; `calmVariantFight` owes A the calm (payCalm on A's next cell state) | **the gap is here** (below) |
| A comes back after the drop | base phase again; WorldCellState carries nothing for a ref A holds no fact on | A's engine keeps the body as the copy's fight left it |
| A comes back while the copy lives (a party member of K kept it) | interest regroups A into K on the move and on the peer's re-tag; OT3-829 holds A's actor frames until the peer acks K (or 2 s) | fine in code; never run before: s1481 6c |
| D (base) watches A's fight | D gets PlayerGhost A + GhostActor (a client-local copy at Chameleon 75); D's own solid copy is untouched; on A's door the recompute ends both (GhostActorEnd, fade, remove) | fine in code; now checked by s1481 (D's ghostDump) |
| a hostile (Fight >= 80) enemy | no fork, no ghost (engageGhost needs a variant or a phased, streamed ref) | ghosting not involved |
| the same, in a PHASED cell (live dungeons hold other players' kill facts; the harness cave holds none) | the returning player is regrouped by key; tagged and untagged batches reach them after a leave and a return, alone or with a friend inside | fine (server/test/phasereturn1453.test.ts) |

**The gap.** When a fork is dropped, facts.ts `factDelta` gives the member's screen the OT3-816 restore
(`ObjectEnabled enabled + revive`: "their engine may show it disabled, dead or not at all"). `pushFactDelta` sends it
only to sessions that SHOW the cell. Since the copy is retired 2 s after its fighter's door, the normal end of every
private fight is exactly the case where nobody receives it: the member is behind the load screen, and their next
WorldCellState says nothing about a ref they hold no fact on. Their engine keeps the body as the fight left it; a body
left disabled then ignores every pose for good (OT3-1165: a disabled body is never puppeted), which is an enemy that
stands and fights on the peer and is drawn on nobody's screen of that player.

**Fix.** worldstate.ts: a fork drop (`forked` -> none) owes the restore to each online session of that character that
does not see the cell (`forkRestoreOwed`, per Player, a relog starts fresh); `payForkRestore` sends it after their next
WorldCellState of the cell, unless their world now holds a fact on the ref (a new fork, a death) or the shared world
hides it (dead or disabled in the doc). Log `phase.fork_restore_paid`. Test `server/test/phasereturn1453.test.ts`: the
restore reaches A only on return, once (fails on the old code: timeout); not over a `dead` fact; plus the phased-cell
stream after a leave and a return (alone, a friend inside). Server TS only: **peer (tier2) rebuild**, no engine rebake.

Not proven to be the reporter's case: no run has shown a disabled body after a fork. The extended s1481 (below) is the
check.

## s1481 extended (run after the gate)

- every frame is first person (`setupCamera`: PCForce1stPerson) facing the enemy: the third-person frames showed the
  player's own back;
- fork part: C's copy is checked strictly (it follows the variant's poses), D's ghost of C's fight is checked while it
  runs (`g<n>=obj/75`), its end when C takes the door, and nothing left over on C's return (or the ghost back when the
  fork outlived the door);
- 6c `forkparty`: C and E in a party fork together; C leaves and comes back (at once, after 10 s) into the fight E kept
  alive; C and E checked strictly.

`HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS=s1481` on images with the fix (peer rebuild); `S1481_ONLY=fork` for the
ghost parts alone. `HARNESS_RENDERER=both` on an `OMW_WEBGPU=1 TEST_HOOKS=1` engine for the frames.

## Fix (before OT3-1453)

None: no root cause was proven by the first hunt.

## Fix 2 (OT3-1453): relayed visible magic left on a copy across a load screen

Path D of `docs/graphics-overhaul/actors-invisible-after-cell-reload-ot3-1453.md`. The holder sent `ActorEffects` as
add/remove deltas only; a client applied them only while the body was an attached puppet; a remove sent while the
player was away (load screen, cell unloaded) was dropped; the copy's own timer does not run while its cell is inactive,
and the add gave it the record's full duration. On return the copy kept the Invisibility modifier and
`CharacterController::setVisibility` drew the enemy at alpha 0.05 while it fought.

- holder (actors.lua equipment beat): every send is the WHOLE visible set (`full = true`), each add with `elapsed`
  (effectfx `elapsedOf`: the time it has already run), re-sent every `FX_REFRESH_S` (2 s) while non-empty;
  `catchUpCell` (a player entering) forces one at once, empty too for an actor that ever had one;
- client (`MP_ActorEffects`): `effectfx.plan` drops every relayed id a full set no longer names and adds only what the
  copy lacks (no double add on a refresh); `activeSpells:add` gets `elapsed`, so the copy expires with the holder's;
- `actors.fxRelayed` remembers what was relayed onto each copy; `actors.dropRelayedFx` takes it all off when the puppet
  detaches (every MP_Detach site) and when it attaches again (a body that came back after an unload);
- probe (test hook): actor rows carry `inv` / `cham` (Invisibility / Chameleon magnitude). s1481's `whyHidden` fails a
  row with any Invisibility (or Chameleon outside a private fight), so the state is checked whatever the renderer draws.

Tests: Lua runner block "OT3-1453: a copy never keeps the holder's Invisibility..." (elapsedOf, plan, then a puppet
given a 20 s Invisibility, the remove lost while the body is unloaded, and the return: the copy is clean). 9 of its 10
checks fail on the old code. Not done: s1481 has no leg that gives the enemy an effect on the peer (no peer-side spell
hook exists for scenarios); the new probe check covers every existing leg. Client Lua only: **engine rebake**, no peer
change beyond the peer's own copy of the client Lua (the peer image bakes the same scripts: **peer rebuild** too).

## Side observation

In the chase part, after A's first flight and return, tanisie verethi stood 118-150 u from A and did not strike
again for 40 s (twice), while she struck B's avatar when B was in the room. Not the reported bug; noted for the
aggro work (OT3-1077).
