# Actors invisible after a cell reload (OT3-1453): the alpha paths, read in code

Pass 68 (2026-12-04), notes only. Question from the coordinator: can an actor be left at alpha 0, fully faded or
in a ghost state after its cell unloads and loads again? Pass 67 (`actors-translucency-invisibility-chameleon-ghosts.md`)
found that every see-through actor goes through `Animation::setAlpha`. This note follows each way into that call,
and the one way around it, across a load screen. The player report, s1481 and the renderer suspects (WebGPU kept
draws) are in `docs/sp-with-friends/070-invisible-aggro-reentry.md`. That work is not repeated here.

## What draws an actor see-through (the code)

- `CharacterController::setVisibility(v)` (mwmechanics/character.cpp, about line 2937) is the only caller of
  `Animation::setAlpha` for actors. It computes `alpha = min(v, inv * cham)`, where:
  - `inv` is **0.05 for any non-player actor with an Invisibility *modifier*** (0.25 for our own player). The base
    magnitude is ignored (bug #3555), so an `activeSpells:add` counts and a Lua `activeEffects:modify` base does not.
  - `cham` is `clamp(1 - Chameleon/100, .25, .75)` when Chameleon is non-zero. This counts base and modifier alike.
    The ghosts use it at 75, which gives 0.25.
  - `v` is the range-edge fade from `Actors::updateVisibility` (actors.cpp, about line 1502).
- `Animation::setAlpha` (animation.cpp, about line 1940) adds or removes the `TransparencyUpdater` cull callback on
  `mObjectRoot`.
- The one way around setAlpha is `setNodeMask(0)` on the base node, set by the out-of-range gates (actors.cpp,
  about lines 1522 and 2307).

## Candidate paths

| # | path | can it survive a load screen? | verdict |
|---|---|---|---|
| A | **A stale `TransparencyUpdater` StateSet.** `StateSetUpdater::applyCull` pushes its StateSet onto the cull visitor and pops it again. It never stores it on the node (statesetupdater.cpp, lines 41-58). A cell unload drops the actor's `Animation`. The reload builds a new one with `mAlpha = 1` and no updater. `setObjectRoot` (a model rebuild) removes the callback and adds it to the new root, and `mAlpha` stays consistent. | no | ruled out |
| B | **The range-edge fade or a node mask of 0.** Both are computed again **every frame** for every actor in `mActors`, from the player position and the sim anchors (`nearestSimDistanceSqr`). `addActor` skips the first computation on a teleport frame, which leaves the actor visible, and the next frame sets it. A client has no anchors, so the player alone decides. s1481's probe `far` flag agrees. | no (it corrects itself within one frame) | ruled out |
| C | **The ghost fade (ghosts.lua, CHAMELEON 75).** This applies only to the client-local ghost copy (`world.createObject`, in `byObj`) and to other players' bodies (`players`). It never touches our solid copy of the NPC. When the LINGER (1.5 s, ghosts.ts) ends during our load screen, `MP_GhostActorEnd` sets `ending`. `stepAlpha` does nothing on an invalid object, and `tick` calls `removeGhost` when `not valid(g.obj)`. The worst outcome is that a remove the engine refused leaves a **copy** in the cell store with its Chameleon 75 base kept in its CreatureStats. It would come back with the cell, drawn at 0.25 and no longer tracked by Lua. That is an extra translucent body, not a missing enemy. | only as a leftover translucent copy | not the report; a minor side finding (below) |
| D | **Relayed visible magic (`MP_ActorEffects`, #296).** This is **the only path that can leave our solid copy at alpha 0.05.** The holder diffs the visible effects (invisibility, chameleon, ...) every equipment beat and sends only **add** and **remove** (actors.lua, about lines 802-821). The server relays them to whoever is in the cell (worldstate.ts `ACTOR_RELAY_EVENTS`). There is **no snapshot for someone who arrives late.** The client applies them only while the body is an attached puppet (`puppetActors[refKey]`, actors.lua about line 1501). Leaving the cell runs `detachActorPuppetsInCell`, which clears `puppetActors`, but **the spell added through `activeSpells:add` stays on the NPC's stats** in our cell store. A **remove** sent while we are away is then dropped. While the cell is inactive the copy's own timer does not run, because ActiveSpells only update for processed actors. So we come back to an Invisibility modifier still applied, and `setVisibility` draws the enemy at **alpha 0.05**, which looks exactly like "invisible" while it still fights. The copy was also added with the spell record's **full** duration, not the time left, so it can outlast the holder's effect even without a load screen. | **yes**, until the copy's own timer runs out after we return | **the most likely engine-side cause** of an enemy that is invisible but still attacks |
| E | **A ghost Chameleon on a recycled object.** `byObj` and `ghostObj` are keyed by `obj.id`, and `retired` keeps the `byObj` row until retry.lua removes the object. A new actor cannot take a ghost's id while the ghost is still alive, and `players` reads Chameleon only from bodies `playerObjOf` returns. | no | ruled out |

### What limits D

The vanilla AI never casts Invisibility or Chameleon, and never drinks them either: `spellpriority.cpp`, about
line 242, rates both at 0. The holder's NPC gets one only from a script (`AddSpell`/`Cast` in an MWScript), an
on-touch or on-target spell a player cast on it, or a Lua mod on the peer. Constant-effect items and abilities are
left out of the relay (`temporary and not fromEquipment`). So D explains an enemy that **had** one of these effects
(a scripted ambush NPC, or a player's own custom touch spell). It does not explain a plain bandit. For a plain enemy
the WebGPU kept-draws suspect in finding 070 stays first. The two are separate, and both need a bake to prove.

### Side finding from C

A ghost copy whose `remove()` keeps failing would come back with the cell, drawn at 0.25 and untracked. The
fix belongs with retry.lua: remove it when the cell loads again, or zero its Chameleon base before the remove.
This note does not file a ticket for it, because nothing has shown it happening.

## Repro recipe for D (an outline the coordinator can turn into a scenario, for example s1481 part `fx`)

1. Retail world, managed peer, phase tables on. Use one client, A, and the cave variant from s1481 (Addamasartus,
   `tanisie verethi`).
2. A pulls her with a single `hitn:` blow, so the peer holds her in combat.
3. **On the peer**, give her a temporary visible effect with a known duration. Either use a peer test hook, the same
   way the s990 hook proposed in pass 67 would, applying
   `types.Actor.activeSpells(npc):add({id='<custom invisibility 20 s spell>', effects={0}})`, or cast a 20 s
   on-touch Invisibility spell from A. Wait one equipment beat, then check that A's engine shows the modifier:
   a probe for `activeEffects:getEffect('invisibility').magnitude > 0` on A's copy (actors.lua path).
4. While it lasts, A goes out through the door. On the peer, **dispel** it (`activeSpells:remove`) and wait for
   the relay. The server log shows the `ActorEffects` remove going to nobody in the cell.
5. A comes back within 5 s.
6. **Check:** A's copy has an Invisibility magnitude of 0 and a draw alpha of 1. This needs a probe that reads
   `Animation::getAlpha` or the effect magnitude, because s1481's current checks (row present, enabled, not far,
   pose fresh) **all pass** with an actor drawn at 0.05. Then save the frame facing her.
7. The expected result on today's code: magnitude > 0 and alpha 0.05 until the copy's own timer runs out (about
   the full duration measured from the add, plus the time A was away).

A variant without the dispel: an effect of 5 s on the holder, with A away for 10 s, shows the full-duration and
frozen-timer half of D.

## The fix direction (for the ticket that comes from this, not done here)

- When a puppet attaches, the holder sends the **full** set of visible effects (the add list against an empty
  set), and the client **drops** every relayed `activeSpells` entry the holder did not name. The simplest way to
  do that is to clear relayed spells (caster == obj, the marker the relay uses) on `MP_Detach`.
- Send the time left (`sp.durationLeft`) with an add, so the copy expires with the holder.
- s1481 gains an alpha or magnitude check (step 6), so "visible" means drawn opaque and not just present.

Cost: client Lua only (engine rebake for `openmw.data`), with no frame cost. The risk is low: a missed re-add
only shows an invisible enemy as solid.

## Priority

P1 as a correctness item if the coordinator confirms D with the recipe (an invisible enemy that still hits is
severe), otherwise P3. Not a graphics overhaul item: it belongs with OT3-1453 and OT3-1063.
